import { chromium, type Browser, type BrowserContext, type Dialog, type Page } from 'playwright';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  ACTION_RETRY_MAX, ACTION_TIMEOUT_DEFAULT_MS, CONTROL_FLOW_ACTIONS, CONTROL_FLOW_MARKERS, MAX_LOOP_ITERATIONS, RETRYABLE_ACTIONS, TIMED_ACTIONS, createId,
  evaluateExpression, formatExpressionValue, interpolateTemplate
} from '@bas/workflow-core';
import type { ExpressionValue, RuntimeLog, WorkflowExecutionSettings, WorkflowFunctionDefinition, WorkflowNodeDefinition, WorkflowVariableDefinition } from '@bas/workflow-core';
import type { LogEmitter, ProxyLaunchOptions, RuntimeAdapter } from './types';
import { ExecutionCancelledError, ExecutionTimeoutError } from './execution-control';
import type { ExecutionControl } from './execution-control';

type RuntimeLoopFrame = {
  kind: 'loop';
  loopType: 'for' | 'forEach' | 'while';
  parentActive: boolean;
  active: boolean;
  startIndex: number;
  endIndex: number;
  iterations: number;
  variableName: string;
  currentValue?: number;
  endValue?: number;
  step?: number;
  items?: ExpressionValue[];
  itemIndex?: number;
  conditionExpression?: string;
};
type RuntimeTryFrame = {
  kind: 'try';
  parentActive: boolean;
  active: boolean;
  startIndex: number;
  catchIndex?: number;
  finallyIndex?: number;
  endIndex: number;
  phase: 'try' | 'catch' | 'catchSkipped' | 'finally';
  errorVariableName?: string;
  pendingError?: unknown;
  hasPendingError: boolean;
  pendingControl?: { action: 'break' | 'continue'; loopStartIndex: number };
};
type RuntimeControlFrame =
  | { kind: 'if'; parentActive: boolean; condition: boolean; active: boolean; elseSeen: boolean }
  | { kind: 'switch'; parentActive: boolean; switchValue: ExpressionValue; matched: boolean; defaultSeen: boolean; active: boolean }
  | RuntimeLoopFrame
  | RuntimeTryFrame;

function getLoopEndIndices(nodes: WorkflowNodeDefinition[]): Map<number, number> {
  const starts: number[] = [];
  const ends = new Map<number, number>();
  nodes.forEach((node, index) => {
    if (node.action === 'for' || node.action === 'forEach' || node.action === 'while') starts.push(index);
    if (node.action === 'endLoop') {
      const start = starts.pop();
      if (start !== undefined) ends.set(start, index);
    }
  });
  return ends;
}

function getTryBlockIndices(nodes: WorkflowNodeDefinition[]): Map<number, { catchIndex?: number; finallyIndex?: number; endIndex: number }> {
  const stack: Array<{ startIndex: number; catchIndex?: number; finallyIndex?: number }> = [];
  const blocks = new Map<number, { catchIndex?: number; finallyIndex?: number; endIndex: number }>();
  nodes.forEach((node, index) => {
    if (node.action === 'try') stack.push({ startIndex: index });
    else if (node.action === 'catch') {
      const frame = stack[stack.length - 1];
      if (frame) frame.catchIndex = index;
    } else if (node.action === 'finally') {
      const frame = stack[stack.length - 1];
      if (frame) frame.finallyIndex = index;
    } else if (node.action === 'endTry') {
      const frame = stack.pop();
      if (frame) blocks.set(frame.startIndex, { catchIndex: frame.catchIndex, finallyIndex: frame.finallyIndex, endIndex: index });
    }
  });
  return blocks;
}

function emitLog(emit: LogEmitter, level: RuntimeLog['level'], message: string, nodeId?: string): void {
  emit({ id: createId('log'), timestamp: new Date().toISOString(), level, message, nodeId });
}

function emitVariableSnapshot(emit: LogEmitter, variables: Record<string, ExpressionValue>, nodeId?: string): void {
  emit({
    id: createId('variables'), timestamp: new Date().toISOString(), level: 'info', message: '',
    kind: 'variables', variables: { ...variables }, nodeId
  });
}
function text(node: WorkflowNodeDefinition, key: string, fallback = ''): string {
  const value = node.data.config[key];
  return typeof value === 'string' ? value : fallback;
}
function number(node: WorkflowNodeDefinition, key: string, fallback: number): number {
  const value = node.data.config[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function resolveNodeConfig(node: WorkflowNodeDefinition, scope: Record<string, ExpressionValue>, functions: readonly WorkflowFunctionDefinition[] = []): WorkflowNodeDefinition {
  const config = Object.fromEntries(Object.entries(node.data.config).map(([key, value]) => [
    key,
    typeof value === 'string' && !key.toLowerCase().endsWith('expression') ? interpolateTemplate(value, scope, functions) : value
  ])) as WorkflowNodeDefinition['data']['config'];
  return {
    ...node,
    data: { ...node.data, label: interpolateTemplate(node.data.label, scope, functions), config }
  };
}

function coerceVariableValue(value: ExpressionValue, variable: WorkflowVariableDefinition): ExpressionValue {
  if (variable.type === 'string') return formatExpressionValue(value);
  if (variable.type === 'number') {
    const numberValue = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : Number.NaN;
    if (!Number.isFinite(numberValue)) throw new Error('Value for number variable "' + variable.name + '" must be a finite number.');
    return numberValue;
  }
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string' && value.trim().toLowerCase() === 'true') return true;
  if (typeof value === 'string' && value.trim().toLowerCase() === 'false') return false;
  throw new Error('Value for boolean variable "' + variable.name + '" must be true or false.');
}

function elementLocator(page: Page, node: WorkflowNodeDefinition, selector: string) {
  const frameSelector = text(node, 'frameSelector').trim();
  if (!frameSelector) return page.locator(selector).first();

  const frameSelectors = frameSelector.split('||').map((item) => item.trim());
  if (frameSelectors.length > 8 || frameSelectors.some((item) => item.length === 0)) {
    throw new Error('Frame selector chain must contain 1 to 8 non-empty CSS selectors separated by ||.');
  }
  const [firstFrameSelector, ...nestedFrameSelectors] = frameSelectors;
  if (!firstFrameSelector) throw new Error('Frame selector chain is empty.');
  let frame = page.frameLocator(firstFrameSelector);
  for (const nestedFrameSelector of nestedFrameSelectors) {
    frame = frame.frameLocator(nestedFrameSelector);
  }
  return frame.locator(selector).first();
}

async function elementCenter(page: Page, node: WorkflowNodeDefinition, selector: string, timeoutMs: number): Promise<{ x: number; y: number }> {
  const locator = elementLocator(page, node, selector);
  await locator.scrollIntoViewIfNeeded({ timeout: timeoutMs });
  const box = await locator.boundingBox();
  if (!box || box.width <= 0 || box.height <= 0) {
    throw new Error('Could not determine a visible mouse target for selector: ' + selector);
  }
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function performWithNavigationWait(
  page: Page,
  node: WorkflowNodeDefinition,
  timeoutMs: number,
  emit: LogEmitter,
  operation: () => Promise<unknown>
): Promise<void> {
  if (node.data.config.waitForNavigation !== true) {
    await operation();
    return;
  }
  const state = text(node, 'navigationWaitUntil', 'domcontentloaded');
  if (state !== 'domcontentloaded' && state !== 'load' && state !== 'networkidle') {
    throw new Error('Navigation wait condition must be domcontentloaded, load or networkidle.');
  }
  const navigation = page.waitForNavigation({
    waitUntil: state as 'domcontentloaded' | 'load' | 'networkidle',
    timeout: timeoutMs
  });
  try {
    const [response] = await Promise.all([navigation, operation()]);
    emitLog(emit, 'info', response
      ? 'Navigation response captured: HTTP ' + response.status() + ' ' + response.url()
      : 'Same-document navigation completed at ' + page.url(), node.id);
  } catch (error) {
    void navigation.catch(() => undefined);
    throw error;
  }
}

function isTransientError(error: unknown): boolean {
  if (error instanceof Error && error.name === 'TimeoutError') return true;
  const message = error instanceof Error ? error.message : String(error);
  return /Timeout \d+ms exceeded|net::ERR_(?:CONNECTION|TIMED_OUT|NETWORK_CHANGED|NAME_NOT_RESOLVED|INTERNET_DISCONNECTED)|ECONNRESET|ETIMEDOUT/i.test(message);
}

export class LocalPlaywrightRuntime implements RuntimeAdapter {
  constructor(
    private readonly screenshotDirectory: string,
    private readonly proxy?: ProxyLaunchOptions
  ) {}

  async run(
    nodes: WorkflowNodeDefinition[],
    emit: LogEmitter,
    control: ExecutionControl,
    settings: WorkflowExecutionSettings = {},
    variableDefinitions: WorkflowVariableDefinition[] = [],
    globalVariables?: Map<string, ExpressionValue>,
    workflowFunctions: WorkflowFunctionDefinition[] = []
  ): Promise<{ executedNodes: number; failedNodes: number; screenshotPaths: string[] }> {
    let browser: Browser | undefined;
    let context: BrowserContext | undefined;
    let page: Page;
    const screenshotPaths: string[] = [];
    const dialogListeners = new Map<Page, (browserDialog: Dialog) => void>();
    let executedNodes = 0;
    let failedNodes = 0;
    const globalVariableNames = new Set(variableDefinitions.filter((variable) => variable.scope === 'global').map((variable) => variable.name));
    const variableTarget = Object.create(null) as Record<string, ExpressionValue>;
    const variableValues: Record<string, ExpressionValue> = new Proxy(variableTarget, {
      set(target, property, value: unknown): boolean {
        if (typeof property !== 'string') return Reflect.set(target, property, value);
        target[property] = value as ExpressionValue;
        if (globalVariableNames.has(property)) globalVariables?.set(property, value as ExpressionValue);
        return true;
      }
    });
    const variablesByName = new Map(variableDefinitions.map((variable) => [variable.name, variable]));
    for (const variable of variableDefinitions) {
      const initialValue = variable.scope === 'global' && globalVariables?.has(variable.name)
        ? globalVariables.get(variable.name) as ExpressionValue
        : variable.initialValue;
      variableValues[variable.name] = initialValue;
    }
    emitVariableSnapshot(emit, variableValues);
    const controlFrames: RuntimeControlFrame[] = [];
    const loopEndIndices = getLoopEndIndices(nodes);
    const tryBlockIndices = getTryBlockIndices(nodes);
    const branchIsActive = (): boolean => controlFrames.every((frame) => frame.active);
    const applyLoopControl = (action: 'break' | 'continue', loopStartIndex: number): number => {
      const loopIndex = controlFrames.findIndex((frame) => frame.kind === 'loop' && frame.startIndex === loopStartIndex);
      if (loopIndex < 0) throw new Error('The target loop is no longer active.');
      for (let index = controlFrames.length - 1; index > loopIndex; index -= 1) {
        const frame = controlFrames[index];
        if (!frame || frame.kind !== 'try') continue;
        if (frame.phase === 'finally') {
          controlFrames.splice(index + 1);
          frame.pendingControl = { action, loopStartIndex };
          frame.hasPendingError = false;
          frame.pendingError = undefined;
          return frame.endIndex;
        }
        if ((frame.phase === 'try' || frame.phase === 'catch') && frame.finallyIndex !== undefined) {
          controlFrames.splice(index + 1);
          frame.phase = 'finally';
          frame.active = frame.parentActive;
          frame.pendingControl = { action, loopStartIndex };
          frame.hasPendingError = false;
          frame.pendingError = undefined;
          return frame.finallyIndex + 1;
        }
        controlFrames.splice(index);
      }
      const loopFrame = controlFrames[loopIndex];
      if (!loopFrame || loopFrame.kind !== 'loop') throw new Error('The target loop is no longer active.');
      controlFrames.splice(loopIndex + 1);
      if (action === 'break') {
        controlFrames.splice(loopIndex);
        return loopFrame.endIndex + 1;
      }
      return loopFrame.endIndex;
    };
    const routeErrorToTry = (error: unknown, failedNodeIndex: number): number | undefined => {
      for (let index = controlFrames.length - 1; index >= 0; index -= 1) {
        const frame = controlFrames[index];
        if (!frame || frame.kind !== 'try') continue;
        if (frame.startIndex === failedNodeIndex || frame.catchIndex === failedNodeIndex
          || frame.finallyIndex === failedNodeIndex || frame.endIndex === failedNodeIndex) continue;
        controlFrames.splice(index + 1);
        if (frame.phase === 'try') {
          if (frame.catchIndex !== undefined) {
            frame.phase = 'catch';
            frame.active = frame.parentActive;
            frame.hasPendingError = false;
            if (frame.errorVariableName) {
              variableValues[frame.errorVariableName] = error instanceof Error ? error.message : String(error);
              emitVariableSnapshot(emit, variableValues);
            }
            return frame.catchIndex + 1;
          }
          if (frame.finallyIndex !== undefined) {
            frame.phase = 'finally';
            frame.active = frame.parentActive;
            frame.pendingError = error;
            frame.hasPendingError = true;
            return frame.finallyIndex + 1;
          }
          controlFrames.splice(index);
          continue;
        }
        if (frame.phase === 'catch' && frame.finallyIndex !== undefined) {
          frame.phase = 'finally';
          frame.active = frame.parentActive;
          frame.pendingError = error;
          frame.hasPendingError = true;
          return frame.finallyIndex + 1;
        }
        controlFrames.splice(index);
      }
      return undefined;
    };
    const unsubscribeTimeout = control.onTimeout(() => {
      if (context) void context.close().catch(() => undefined);
    });

    try {
      emitLog(emit, 'info', 'Launching an isolated local Chromium execution session.');
      browser = await chromium.launch({
        headless: false,
        ...(this.proxy ? { proxy: this.proxy } : {})
      });
      await control.checkpoint();
      context = await browser.newContext({ acceptDownloads: true });
      await control.checkpoint();
      const initialPages = context.pages();
      if (initialPages.length === 0) initialPages.push(await context.newPage());
      const firstPage = initialPages[0];
      if (!firstPage) throw new Error('Browser context did not create an initial page.');
      page = firstPage;
      const tabs = new Map<string, Page>();
      const pageAliases = new Map<Page, string>();
      const pendingPopups: { opener: Page; popup: Page }[] = [];
      const pageCloseListeners = new WeakSet<Page>();
      const registerTab = (tabName: string, tabPage: Page): void => {
        const previousName = pageAliases.get(tabPage);
        if (previousName && previousName !== tabName) tabs.delete(previousName);
        const existingPage = tabs.get(tabName);
        if (existingPage && existingPage !== tabPage && !existingPage.isClosed()) {
          throw new Error('A browser tab named "' + tabName + '" already exists.');
        }
        tabs.set(tabName, tabPage);
        pageAliases.set(tabPage, tabName);
        if (pageCloseListeners.has(tabPage)) return;
        pageCloseListeners.add(tabPage);
        tabPage.on('popup', (popup) => {
          pendingPopups.push({ opener: tabPage, popup });
          if (pendingPopups.length > 32) pendingPopups.shift();
        });
        tabPage.on('close', () => {
          const dialogListener = dialogListeners.get(tabPage);
          if (dialogListener) {
            tabPage.off('dialog', dialogListener);
            dialogListeners.delete(tabPage);
          }
          const currentName = pageAliases.get(tabPage);
          if (currentName) tabs.delete(currentName);
          pageAliases.delete(tabPage);
          if (page === tabPage) {
            const nextPage = [...tabs.values()].find((candidate) => !candidate.isClosed());
            if (nextPage) {
              page = nextPage;
              void nextPage.bringToFront();
            }
          }
        });
      };
      initialPages.forEach((tabPage, index) => registerTab(index === 0 ? 'main' : 'tab' + (index + 1), tabPage));
      let nextTabNumber = initialPages.length + 1;
      context.on('page', (tabPage) => {
        if (pageAliases.has(tabPage)) return;
        registerTab('tab' + nextTabNumber++, tabPage);
      });

      let nodeIndex = 0;
      while (nodeIndex < nodes.length) {
        const workflowNode = nodes[nodeIndex];
        if (!workflowNode) break;
        let node = workflowNode;
        let nextNodeIndex = nodeIndex + 1;
        await control.checkpoint();
        if (node.data.config.enabled === false) {
          emitLog(emit, 'info', 'Skipped disabled action: ' + node.data.label, node.id);
          executedNodes += 1;
          control.markStepCompleted();
          await control.checkpoint();
          nodeIndex = nextNodeIndex;
          continue;
        }
        if (!CONTROL_FLOW_MARKERS.includes(node.action) && !branchIsActive()) {
          emitLog(emit, 'info', 'Skipped inactive branch action: ' + node.data.label, node.id);
          executedNodes += 1;
          control.markStepCompleted();
          await control.checkpoint();
          nodeIndex = nextNodeIndex;
          continue;
        }
        const timeoutMs = number(node, 'timeoutMs', ACTION_TIMEOUT_DEFAULT_MS);
        const retrySafe = RETRYABLE_ACTIONS.includes(node.action)
          && !(node.action === 'typeText' && text(node, 'inputMode', 'fill') !== 'fill');
        const retryCount = retrySafe
          ? Math.min(ACTION_RETRY_MAX, Math.max(0, number(node, 'retryCount', 0)))
          : 0;
        if (TIMED_ACTIONS.includes(node.action)) {
          context.setDefaultTimeout(timeoutMs);
          context.setDefaultNavigationTimeout(timeoutMs);
        }

        let attempt = 0;
        while (true) {
          await control.checkpoint();
          if (attempt === 0) {
            emitLog(emit, 'info', 'Running: ' + node.data.label, node.id);
          } else {
            emitLog(emit, 'info', 'Retrying: ' + node.data.label + ' (' + attempt + '/' + retryCount + ')', node.id);
          }
          try {
            node = resolveNodeConfig(workflowNode, variableValues, workflowFunctions);
        switch (node.action) {
          case 'if': {
            const parentActive = branchIsActive();
            const condition = parentActive ? Boolean(evaluateExpression(text(node, 'expression'), variableValues, workflowFunctions)) : false;
            controlFrames.push({ kind: 'if', parentActive, condition, active: parentActive && condition, elseSeen: false });
            emitLog(emit, 'info', parentActive ? 'If condition evaluated to ' + condition + '.' : 'Nested If skipped because its parent branch is inactive.', node.id);
            break;
          }
          case 'else': {
            const frame = controlFrames[controlFrames.length - 1];
            if (!frame || frame.kind !== 'if' || frame.elseSeen) throw new Error('Else marker does not match an open If block.');
            frame.elseSeen = true;
            frame.active = frame.parentActive && !frame.condition;
            emitLog(emit, 'info', frame.active ? 'Entering Else branch.' : 'Skipping Else branch.', node.id);
            break;
          }
          case 'endIf': {
            const frame = controlFrames[controlFrames.length - 1];
            if (!frame || frame.kind !== 'if') throw new Error('End If marker does not match an open If block.');
            controlFrames.pop();
            emitLog(emit, 'info', 'If block completed.', node.id);
            break;
          }
          case 'switch': {
            const parentActive = branchIsActive();
            const switchValue = parentActive ? evaluateExpression(text(node, 'expression'), variableValues, workflowFunctions) : null;
            controlFrames.push({ kind: 'switch', parentActive, switchValue, matched: false, defaultSeen: false, active: false });
            emitLog(emit, 'info', parentActive ? 'Switch expression evaluated to ' + formatExpressionValue(switchValue) + '.' : 'Nested Switch skipped because its parent branch is inactive.', node.id);
            break;
          }
          case 'case': {
            const frame = controlFrames[controlFrames.length - 1];
            if (!frame || frame.kind !== 'switch' || frame.defaultSeen) throw new Error('Case marker does not match an open Switch block.');
            const caseValue = frame.parentActive && !frame.matched ? evaluateExpression(text(node, 'expression'), variableValues, workflowFunctions) : null;
            const matched = frame.parentActive && !frame.matched && frame.switchValue === caseValue;
            if (matched) frame.matched = true;
            frame.active = matched;
            emitLog(emit, 'info', matched ? 'Switch Case matched: ' + formatExpressionValue(caseValue) + '.' : 'Switch Case did not match.', node.id);
            break;
          }
          case 'defaultCase': {
            const frame = controlFrames[controlFrames.length - 1];
            if (!frame || frame.kind !== 'switch' || frame.defaultSeen) throw new Error('Default Case marker does not match an open Switch block.');
            frame.defaultSeen = true;
            frame.active = frame.parentActive && !frame.matched;
            if (frame.active) frame.matched = true;
            emitLog(emit, 'info', frame.active ? 'Entering Default Case branch.' : 'Skipping Default Case branch.', node.id);
            break;
          }
          case 'endSwitch': {
            const frame = controlFrames[controlFrames.length - 1];
            if (!frame || frame.kind !== 'switch') throw new Error('End Switch marker does not match an open Switch block.');
            controlFrames.pop();
            emitLog(emit, 'info', 'Switch block completed.', node.id);
            break;
          }
          case 'try': {
            const parentActive = branchIsActive();
            const block = tryBlockIndices.get(nodeIndex);
            if (!block) throw new Error('Try block is missing its Catch, Finally or End Try markers.');
            const errorVariableName = text(node, 'errorVariableName').trim();
            if (errorVariableName) {
              variableValues[errorVariableName] = '';
              emitVariableSnapshot(emit, variableValues, node.id);
            }
            const frame: RuntimeTryFrame = {
              kind: 'try', parentActive, active: parentActive, startIndex: nodeIndex,
              ...block, phase: 'try', errorVariableName: errorVariableName || undefined,
              hasPendingError: false
            };
            controlFrames.push(frame);
            emitLog(emit, 'info', parentActive ? 'Entering Try block.' : 'Skipping Try block because its parent branch is inactive.', node.id);
            break;
          }
          case 'catch': {
            const frame = controlFrames[controlFrames.length - 1];
            if (!frame || frame.kind !== 'try' || frame.phase !== 'try') throw new Error('Catch marker does not match an active Try block.');
            frame.phase = 'catchSkipped';
            frame.active = false;
            emitLog(emit, 'info', 'No error was caught; skipping Catch block.', node.id);
            break;
          }
          case 'finally': {
            const frame = controlFrames[controlFrames.length - 1];
            if (!frame || frame.kind !== 'try' || frame.phase === 'finally') throw new Error('Finally marker does not match an active Try block.');
            frame.phase = 'finally';
            frame.active = frame.parentActive;
            emitLog(emit, 'info', 'Entering Finally block.', node.id);
            break;
          }
          case 'endTry': {
            const frame = controlFrames[controlFrames.length - 1];
            if (!frame || frame.kind !== 'try') throw new Error('End Try marker does not match an open Try block.');
            controlFrames.pop();
            if (frame.pendingControl) {
              nextNodeIndex = applyLoopControl(frame.pendingControl.action, frame.pendingControl.loopStartIndex);
            } else if (frame.hasPendingError) {
              throw frame.pendingError;
            } else {
              emitLog(emit, 'info', 'Try block completed.', node.id);
            }
            break;
          }
          case 'for': {
            const parentActive = branchIsActive();
            const variableName = text(node, 'variableName').trim();
            const variable = variablesByName.get(variableName);
            const endIndex = loopEndIndices.get(nodeIndex);
            if (endIndex === undefined) throw new Error('For Loop is missing its End Loop marker.');
            if (!variable || variable.type !== 'number') throw new Error('For Loop requires a declared Number variable.');
            const startValue = parentActive ? evaluateExpression(text(node, 'startExpression'), variableValues, workflowFunctions) : 0;
            const endValue = parentActive ? evaluateExpression(text(node, 'endExpression'), variableValues, workflowFunctions) : 0;
            const stepValue = parentActive ? evaluateExpression(text(node, 'stepExpression', '1'), variableValues, workflowFunctions) : 1;
            if (typeof startValue !== 'number' || !Number.isFinite(startValue)
              || typeof endValue !== 'number' || !Number.isFinite(endValue)
              || typeof stepValue !== 'number' || !Number.isFinite(stepValue) || stepValue === 0) {
              throw new Error('For Loop start, end and step expressions must produce finite numbers; step cannot be zero.');
            }
            const hasFirstIteration = parentActive && (stepValue > 0 ? startValue <= endValue : startValue >= endValue);
            const frame: RuntimeLoopFrame = {
              kind: 'loop', loopType: 'for', parentActive, active: hasFirstIteration,
              startIndex: nodeIndex, endIndex, iterations: hasFirstIteration ? 1 : 0,
              variableName, currentValue: startValue, endValue, step: stepValue
            };
            controlFrames.push(frame);
            if (hasFirstIteration) {
              variableValues[variableName] = startValue;
              emitVariableSnapshot(emit, variableValues, node.id);
            }
            emitLog(emit, 'info', hasFirstIteration ? 'Entering For Loop at ' + startValue + '.' : 'For Loop has no iterations.', node.id);
            break;
          }
          case 'forEach': {
            const parentActive = branchIsActive();
            const variableName = text(node, 'variableName').trim();
            const variable = variablesByName.get(variableName);
            const endIndex = loopEndIndices.get(nodeIndex);
            if (endIndex === undefined) throw new Error('For Each Loop is missing its End Loop marker.');
            if (!variable) throw new Error('For Each Loop requires a declared workflow variable.');
            let items: ExpressionValue[] = [];
            if (parentActive) {
              const rawItems = evaluateExpression(text(node, 'itemsExpression'), variableValues, workflowFunctions);
              if (typeof rawItems !== 'string') throw new Error('For Each items expression must return JSON array text.');
              let parsed: unknown;
              try { parsed = JSON.parse(rawItems); } catch { throw new Error('For Each items expression must return valid JSON array text.'); }
              if (!Array.isArray(parsed) || parsed.length > MAX_LOOP_ITERATIONS
                || parsed.some((item) => item !== null && !['string', 'number', 'boolean'].includes(typeof item))) {
                throw new Error('For Each accepts a JSON array of up to ' + MAX_LOOP_ITERATIONS + ' primitive values.');
              }
              items = parsed as ExpressionValue[];
              for (const item of items) coerceVariableValue(item, variable);
            }
            const hasFirstIteration = parentActive && items.length > 0;
            const frame: RuntimeLoopFrame = {
              kind: 'loop', loopType: 'forEach', parentActive, active: hasFirstIteration,
              startIndex: nodeIndex, endIndex, iterations: hasFirstIteration ? 1 : 0,
              variableName, items, itemIndex: 0
            };
            controlFrames.push(frame);
            if (hasFirstIteration) {
              variableValues[variableName] = coerceVariableValue(items[0] ?? null, variable);
              emitVariableSnapshot(emit, variableValues, node.id);
            }
            emitLog(emit, 'info', hasFirstIteration ? 'Entering For Each Loop with ' + items.length + ' item(s).' : 'For Each Loop has no items.', node.id);
            break;
          }
          case 'while': {
            const parentActive = branchIsActive();
            const endIndex = loopEndIndices.get(nodeIndex);
            if (endIndex === undefined) throw new Error('While Loop is missing its End Loop marker.');
            const conditionExpression = text(node, 'conditionExpression');
            const condition = parentActive ? Boolean(evaluateExpression(conditionExpression, variableValues, workflowFunctions)) : false;
            const frame: RuntimeLoopFrame = {
              kind: 'loop', loopType: 'while', parentActive, active: condition,
              startIndex: nodeIndex, endIndex, iterations: condition ? 1 : 0,
              variableName: '', conditionExpression
            };
            controlFrames.push(frame);
            emitLog(emit, 'info', condition ? 'Entering While Loop.' : 'While Loop condition is false; skipping its body.', node.id);
            break;
          }
          case 'endLoop': {
            const frame = controlFrames[controlFrames.length - 1];
            if (!frame || frame.kind !== 'loop') throw new Error('End Loop marker does not match an open loop.');
            if (!frame.parentActive || !frame.active) {
              controlFrames.pop();
              emitLog(emit, 'info', 'Loop completed without an active iteration.', node.id);
              break;
            }
            if (frame.loopType === 'for') {
              const currentValue = variableValues[frame.variableName];
              if (typeof currentValue !== 'number' || frame.endValue === undefined || frame.step === undefined) {
                throw new Error('For Loop counter variable must remain numeric.');
              }
              const nextValue = currentValue + frame.step;
              const hasNext = frame.step > 0 ? nextValue <= frame.endValue : nextValue >= frame.endValue;
              if (hasNext) {
                if (frame.iterations >= MAX_LOOP_ITERATIONS) throw new Error('Loop exceeded the safety limit of ' + MAX_LOOP_ITERATIONS + ' iterations.');
                frame.iterations += 1;
                frame.currentValue = nextValue;
                variableValues[frame.variableName] = nextValue;
                emitVariableSnapshot(emit, variableValues, node.id);
                nextNodeIndex = frame.startIndex + 1;
              } else {
                controlFrames.pop();
                emitLog(emit, 'info', 'For Loop completed after ' + frame.iterations + ' iteration(s).', node.id);
              }
            } else if (frame.loopType === 'forEach') {
              const nextItemIndex = (frame.itemIndex ?? 0) + 1;
              if (frame.items && nextItemIndex < frame.items.length) {
                if (frame.iterations >= MAX_LOOP_ITERATIONS) throw new Error('Loop exceeded the safety limit of ' + MAX_LOOP_ITERATIONS + ' iterations.');
                frame.itemIndex = nextItemIndex;
                frame.iterations += 1;
                const variable = variablesByName.get(frame.variableName);
                if (!variable) throw new Error('For Each target variable no longer exists.');
                variableValues[frame.variableName] = coerceVariableValue(frame.items[nextItemIndex] ?? null, variable);
                emitVariableSnapshot(emit, variableValues, node.id);
                nextNodeIndex = frame.startIndex + 1;
              } else {
                controlFrames.pop();
                emitLog(emit, 'info', 'For Each Loop completed after ' + frame.iterations + ' iteration(s).', node.id);
              }
            } else {
              const condition = Boolean(evaluateExpression(frame.conditionExpression ?? 'false', variableValues, workflowFunctions));
              if (condition) {
                if (frame.iterations >= MAX_LOOP_ITERATIONS) throw new Error('Loop exceeded the safety limit of ' + MAX_LOOP_ITERATIONS + ' iterations.');
                frame.iterations += 1;
                nextNodeIndex = frame.startIndex + 1;
              } else {
                controlFrames.pop();
                emitLog(emit, 'info', 'While Loop completed after ' + frame.iterations + ' iteration(s).', node.id);
              }
            }
            break;
          }
          case 'break':
          case 'continue': {
            let loopFrame: RuntimeLoopFrame | undefined;
            for (let index = controlFrames.length - 1; index >= 0; index -= 1) {
              const candidate = controlFrames[index];
              if (candidate?.kind === 'loop') { loopFrame = candidate; break; }
            }
            if (!loopFrame) throw new Error(node.action === 'break' ? 'Break must run inside a loop.' : 'Continue must run inside a loop.');
            nextNodeIndex = applyLoopControl(node.action, loopFrame.startIndex);
            emitLog(emit, 'info', node.action === 'break' ? 'Breaking out of the current loop.' : 'Continuing with the next loop iteration.', node.id);
            break;
          }
          case 'start':
            emitLog(emit, 'success', 'Workflow started.', node.id);
            break;
          case 'setVariable': {
            const variableName = text(node, 'variableName').trim();
            const variable = variablesByName.get(variableName);
            if (!variable) throw new Error('Workflow variable "' + variableName + '" is not declared.');
            const valueMode = text(node, 'valueMode', 'literal');
            const rawValue: ExpressionValue = valueMode === 'expression'
              ? evaluateExpression(text(node, 'expression'), variableValues, workflowFunctions)
              : node.data.config.value ?? '';
            const nextValue = coerceVariableValue(rawValue, variable);
            variableValues[variableName] = nextValue;
            emitVariableSnapshot(emit, variableValues, node.id);
            emitLog(emit, 'success', 'Set variable "' + variableName + '" = ' + formatExpressionValue(nextValue) + '.', node.id);
            break;
          }
          case 'reload': {
            await page.reload({ waitUntil: 'domcontentloaded', timeout: timeoutMs });
            emitLog(emit, 'success', 'Reloaded the current page.', node.id);
            break;
          }
          case 'goBack': {
            const response = await page.goBack({ waitUntil: 'domcontentloaded', timeout: timeoutMs });
            if (!response) throw new Error('No previous page exists in this tab history.');
            emitLog(emit, 'success', 'Navigated back to the previous page.', node.id);
            break;
          }
          case 'goForward': {
            const response = await page.goForward({ waitUntil: 'domcontentloaded', timeout: timeoutMs });
            if (!response) throw new Error('No next page exists in this tab history.');
            emitLog(emit, 'success', 'Navigated forward in this tab history.', node.id);
            break;
          }
          case 'waitForLoadState': {
            const state = text(node, 'state', 'load');
            if (state !== 'domcontentloaded' && state !== 'load' && state !== 'networkidle') {
              throw new Error('Wait for Load State must be domcontentloaded, load or networkidle.');
            }
            await page.waitForLoadState(state as 'domcontentloaded' | 'load' | 'networkidle', { timeout: timeoutMs });
            emitLog(emit, 'success', 'Page reached the "' + state + '" load state.', node.id);
            break;
          }
          case 'waitForElement': {
            const selector = text(node, 'selector').trim();
            const state = text(node, 'state', 'visible');
            if (!selector) throw new Error('Wait for Element requires a CSS selector.');
            if (state !== 'visible' && state !== 'hidden' && state !== 'attached' && state !== 'detached') {
              throw new Error('Wait for Element state must be visible, hidden, attached or detached.');
            }
            await elementLocator(page, node, selector).waitFor({ state, timeout: timeoutMs });
            emitLog(emit, 'success', 'Element ' + selector + ' reached state ' + state + '.', node.id);
            break;
          }
          case 'waitForUrl': {
            const pattern = text(node, 'urlPattern').trim();
            if (!pattern) throw new Error('Wait for URL requires a URL glob pattern.');
            await page.waitForURL(pattern, { waitUntil: 'domcontentloaded', timeout: timeoutMs });
            emitLog(emit, 'success', 'URL matched pattern ' + pattern + ': ' + page.url(), node.id);
            break;
          }
          case 'waitForNavigation': {
            const activePage = page;
            if (!activePage || activePage.isClosed()) throw new Error('No active browser tab is available.');
            const state = text(node, 'state', 'domcontentloaded');
            if (state !== 'domcontentloaded' && state !== 'load' && state !== 'networkidle') {
              throw new Error('Wait for Navigation state must be domcontentloaded, load or networkidle.');
            }
            const response = await activePage.waitForNavigation({
              waitUntil: state as 'domcontentloaded' | 'load' | 'networkidle',
              timeout: timeoutMs
            });
            emitLog(emit, 'success', response
              ? 'Navigation completed: HTTP ' + response.status() + ' ' + response.url()
              : 'Same-document navigation completed at ' + activePage.url(), node.id);
            break;
          }
          case 'waitForPopup': {
            const activePage = page;
            if (!activePage || activePage.isClosed()) throw new Error('No active browser tab is available.');
            const tabName = text(node, 'tabName').trim();
            if (!/^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/.test(tabName)) {
              throw new Error('Wait for Popup requires a valid tab name (letters, numbers, _ or -).');
            }
            const pendingIndex = pendingPopups.findIndex((item) => item.opener === activePage && !item.popup.isClosed());
            const pendingPopup = pendingIndex >= 0 ? pendingPopups[pendingIndex]?.popup : undefined;
            const namedPage = tabs.get(tabName);
            if (namedPage && namedPage !== pendingPopup && !namedPage.isClosed()) {
              throw new Error('A browser tab named "' + tabName + '" already exists.');
            }
            const state = text(node, 'state', 'domcontentloaded');
            if (state !== 'domcontentloaded' && state !== 'load' && state !== 'networkidle') {
              throw new Error('Wait for Popup state must be domcontentloaded, load or networkidle.');
            }
            let popup: Page;
            if (pendingIndex >= 0) {
              const pending = pendingPopups.splice(pendingIndex, 1)[0];
              if (!pending) throw new Error('The pending popup could not be retrieved.');
              popup = pending.popup;
            } else {
              popup = await activePage.waitForEvent('popup', { timeout: timeoutMs });
            }
            const existingPage = tabs.get(tabName);
            if (existingPage && existingPage !== popup && !existingPage.isClosed()) {
              throw new Error('A browser tab named "' + tabName + '" already exists.');
            }
            registerTab(tabName, popup);
            page = popup;
            await popup.bringToFront();
            await popup.waitForLoadState(state as 'domcontentloaded' | 'load' | 'networkidle', { timeout: timeoutMs });
            emitLog(emit, 'success', 'Captured popup and registered it as tab "' + tabName + '": ' + popup.url(), node.id);
            break;
          }
          case 'openUrl': {
            const url = text(node, 'url').trim();
            let parsedUrl: URL;
            try { parsedUrl = new URL(url); } catch { throw new Error('Open URL requires a valid http:// or https:// address.'); }
            if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') throw new Error('Only http:// and https:// URLs are supported.');
            await page.goto(parsedUrl.toString(), { waitUntil: 'domcontentloaded', timeout: timeoutMs });
            emitLog(emit, 'success', 'Opened ' + parsedUrl.toString(), node.id);
            break;
          }
          case 'listenForDialog': {
            const activePage = page;
            if (!activePage || activePage.isClosed()) throw new Error('No active browser tab is available.');
            const dialogType = text(node, 'dialogType', 'any');
            const dialogAction = text(node, 'dialogAction', 'accept');
            const promptText = text(node, 'dialogPromptText');
            if (dialogType !== 'any' && dialogType !== 'alert' && dialogType !== 'confirm' && dialogType !== 'prompt' && dialogType !== 'beforeunload') {
              throw new Error('Dialog type must be any, alert, confirm, prompt or beforeunload.');
            }
            if (dialogAction !== 'accept' && dialogAction !== 'dismiss' && dialogAction !== 'prompt') {
              throw new Error('Dialog response must be accept, dismiss or prompt.');
            }
            if (dialogAction === 'prompt' && dialogType !== 'any' && dialogType !== 'prompt') {
              throw new Error('Prompt text response can only be used for prompt or any dialog type.');
            }
            const previousListener = dialogListeners.get(activePage);
            if (previousListener) activePage.off('dialog', previousListener);
            const handleDialog = (browserDialog: Dialog): void => {
              void (async () => {
                const actualType = browserDialog.type();
                const matches = dialogType === 'any' || dialogType === actualType;
                const response = matches ? dialogAction : 'dismiss';
                try {
                  if (response === 'dismiss') {
                    await browserDialog.dismiss();
                  } else if (response === 'prompt') {
                    await browserDialog.accept(actualType === 'prompt' ? promptText : undefined);
                  } else {
                    await browserDialog.accept();
                  }
                  emitLog(
                    emit,
                    matches ? 'info' : 'warning',
                    matches
                      ? 'Handled JavaScript ' + actualType + ' dialog using ' + response + '.'
                      : 'Dismissed unmatched JavaScript ' + actualType + ' dialog; listener is configured for ' + dialogType + '.',
                    node.id
                  );
                } catch (error) {
                  emitLog(emit, 'error', 'Could not handle JavaScript ' + actualType + ' dialog: ' + (error instanceof Error ? error.message : String(error)), node.id);
                  try {
                    await browserDialog.dismiss();
                    emitLog(emit, 'warning', 'Dismissed the dialog as a safety fallback.', node.id);
                  } catch (fallbackError) {
                    emitLog(emit, 'error', 'Dialog safety fallback failed: ' + (fallbackError instanceof Error ? fallbackError.message : String(fallbackError)), node.id);
                  }
                }
              })();
            };
            dialogListeners.set(activePage, handleDialog);
            activePage.on('dialog', handleDialog);
            emitLog(emit, 'success', 'Listening for ' + dialogType + ' JavaScript dialogs on the active tab. The listener remains active until replaced or the workflow ends.', node.id);
            break;
          }
          case 'click': {
            const selector = text(node, 'selector').trim();
            if (!selector) throw new Error('Click Element requires a CSS selector.');
            const activePage = page;
            if (!activePage) throw new Error('No active browser tab is available.');
            const dialogAction = text(node, 'dialogAction', 'none');
            let dialogError: unknown;
            const handleDialog = (browserDialog: Dialog): void => {
              void (async () => {
                try {
                  if (dialogAction === 'accept' || dialogAction === 'prompt') {
                    await browserDialog.accept(dialogAction === 'prompt' ? text(node, 'dialogPromptText') : undefined);
                  } else if (dialogAction === 'dismiss') {
                    await browserDialog.dismiss();
                  }
                  emitLog(emit, 'info', 'Handled JavaScript ' + browserDialog.type() + ' dialog using ' + dialogAction + '.', node.id);
                } catch (error) {
                  dialogError = error;
                }
              })();
            };
            const persistentDialogListener = dialogListeners.get(activePage);
            if (dialogAction !== 'none') {
              if (persistentDialogListener) activePage.off('dialog', persistentDialogListener);
              activePage.on('dialog', handleDialog);
            }
            try {
              await performWithNavigationWait(activePage, node, timeoutMs, emit, async () => {
                if (text(node, 'inputMode', 'locator') === 'mouse') {
                  const point = await elementCenter(activePage, node, selector, timeoutMs);
                  await activePage.mouse.move(point.x, point.y);
                  await activePage.mouse.click(point.x, point.y);
                } else {
                  await elementLocator(activePage, node, selector).click({ timeout: timeoutMs });
                }
              });
            } finally {
              if (dialogAction !== 'none') {
                activePage.off('dialog', handleDialog);
                if (persistentDialogListener && !activePage.isClosed()) {
                  activePage.on('dialog', persistentDialogListener);
                }
              }
            }
            if (dialogError) throw dialogError;
            emitLog(emit, 'success', 'Clicked ' + selector, node.id);
            break;
          }
          case 'doubleClick': {
            const selector = text(node, 'selector').trim();
            if (!selector) throw new Error('Double Click Element requires a CSS selector.');
            if (text(node, 'inputMode', 'locator') === 'mouse') {
              const point = await elementCenter(page, node, selector, timeoutMs);
              await page.mouse.move(point.x, point.y);
              await page.mouse.dblclick(point.x, point.y);
            } else {
              await elementLocator(page, node, selector).dblclick({ timeout: timeoutMs });
            }
            emitLog(emit, 'success', 'Double-clicked ' + selector, node.id);
            break;
          }
          case 'rightClick': {
            const selector = text(node, 'selector').trim();
            if (!selector) throw new Error('Right Click Element requires a CSS selector.');
            if (text(node, 'inputMode', 'locator') === 'mouse') {
              const point = await elementCenter(page, node, selector, timeoutMs);
              await page.mouse.move(point.x, point.y);
              await page.mouse.click(point.x, point.y, { button: 'right' });
            } else {
              await elementLocator(page, node, selector).click({ button: 'right', timeout: timeoutMs });
            }
            emitLog(emit, 'success', 'Right-clicked ' + selector, node.id);
            break;
          }
          case 'hover': {
            const selector = text(node, 'selector').trim();
            if (!selector) throw new Error('Hover Element requires a CSS selector.');
            if (text(node, 'inputMode', 'locator') === 'mouse') {
              const point = await elementCenter(page, node, selector, timeoutMs);
              await page.mouse.move(point.x, point.y);
            } else {
              await elementLocator(page, node, selector).hover({ timeout: timeoutMs });
            }
            emitLog(emit, 'success', 'Hovered over ' + selector, node.id);
            break;
          }
          case 'clearField': {
            const selector = text(node, 'selector').trim();
            if (!selector) throw new Error('Clear Field requires a CSS selector.');
            await elementLocator(page, node, selector).fill('', { timeout: timeoutMs });
            emitLog(emit, 'success', 'Cleared field ' + selector, node.id);
            break;
          }
          case 'check': {
            const selector = text(node, 'selector').trim();
            if (!selector) throw new Error('Check Checkbox / Radio requires a CSS selector.');
            await elementLocator(page, node, selector).check({ timeout: timeoutMs });
            emitLog(emit, 'success', 'Checked checkbox/radio ' + selector, node.id);
            break;
          }
          case 'uploadFile': {
            const selector = text(node, 'selector').trim();
            const filePath = text(node, 'filePath').trim();
            if (!selector) throw new Error('Upload File requires a file-input CSS selector.');
            if (!filePath) throw new Error('Upload File requires a file path. Use Browse to select a local file.');
            const absolutePath = path.resolve(filePath);
            const fileInfo = await fs.stat(absolutePath).catch(() => null);
            if (!fileInfo?.isFile()) throw new Error('Upload file does not exist or is not a regular file: ' + absolutePath);
            const fileInput = elementLocator(page, node, selector);
            await fileInput.waitFor({ state: 'attached', timeout: timeoutMs });
            await fileInput.setInputFiles(absolutePath);
            emitLog(emit, 'success', 'Uploaded file ' + path.basename(absolutePath) + ' using ' + selector, node.id);
            break;
          }
          case 'downloadFile': {
            const selector = text(node, 'selector').trim();
            const savePath = text(node, 'savePath').trim();
            if (!selector) throw new Error('Download File requires a download-trigger CSS selector.');
            if (!savePath) throw new Error('Download File requires a destination path. Use Browse to choose where to save it.');
            const absolutePath = path.resolve(savePath);
            const [download] = await Promise.all([
              page.waitForEvent('download', { timeout: timeoutMs }),
              elementLocator(page, node, selector).click({ timeout: timeoutMs })
            ]);
            await fs.mkdir(path.dirname(absolutePath), { recursive: true });
            await download.saveAs(absolutePath);
            emitLog(emit, 'success', 'Download saved to ' + absolutePath, node.id);
            break;
          }
          case 'uncheck': {
            const selector = text(node, 'selector').trim();
            if (!selector) throw new Error('Uncheck Checkbox requires a CSS selector.');
            await elementLocator(page, node, selector).uncheck({ timeout: timeoutMs });
            emitLog(emit, 'success', 'Unchecked checkbox ' + selector, node.id);
            break;
          }
          case 'pressKey': {
            const key = text(node, 'key').trim();
            if (!key) throw new Error('Press Key requires a key name.');
            const activePage = page;
            if (!activePage) throw new Error('No active browser tab is available.');
            const keyboardMode = text(node, 'keyboardMode', 'page');
            if (keyboardMode === 'element') {
              const selector = text(node, 'selector').trim();
              if (!selector) throw new Error('Element keyboard mode requires a CSS selector.');
              await performWithNavigationWait(activePage, node, timeoutMs, emit,
                () => elementLocator(activePage, node, selector).press(key, { timeout: timeoutMs }));
            } else {
              await performWithNavigationWait(activePage, node, timeoutMs, emit, () => activePage.keyboard.press(key));
            }
            emitLog(emit, 'success', 'Pressed key ' + key + '.', node.id);
            break;
          }
          case 'dragDrop': {
            const sourceSelector = text(node, 'sourceSelector').trim();
            const targetSelector = text(node, 'targetSelector').trim();
            if (!sourceSelector || !targetSelector) throw new Error('Drag and Drop requires source and target CSS selectors.');
            if (text(node, 'inputMode', 'locator') === 'mouse') {
              const sourceLocator = elementLocator(page, node, sourceSelector);
              const targetLocator = elementLocator(page, node, targetSelector);
              await sourceLocator.scrollIntoViewIfNeeded({ timeout: timeoutMs });
              await targetLocator.scrollIntoViewIfNeeded({ timeout: timeoutMs });
              const sourceBox = await sourceLocator.boundingBox();
              const targetBox = await targetLocator.boundingBox();
              if (!sourceBox || !targetBox) throw new Error('Could not determine visible mouse coordinates for the drag source and target.');
              const source = { x: sourceBox.x + sourceBox.width / 2, y: sourceBox.y + sourceBox.height / 2 };
              const target = { x: targetBox.x + targetBox.width / 2, y: targetBox.y + targetBox.height / 2 };
              await page.mouse.move(source.x, source.y);
              await page.mouse.down();
              try {
                await page.mouse.move(target.x, target.y, { steps: 12 });
              } finally {
                await page.mouse.up().catch(() => undefined);
              }
            } else {
              await elementLocator(page, node, sourceSelector).dragTo(elementLocator(page, node, targetSelector), { timeout: timeoutMs });
            }
            emitLog(emit, 'success', 'Dragged ' + sourceSelector + ' to ' + targetSelector, node.id);
            break;
          }
          case 'scroll': {
            const direction = text(node, 'direction', 'down');
            const distance = Math.max(1, Math.min(5000, number(node, 'distancePx', 600)));
            const deltaX = direction === 'left' ? -distance : direction === 'right' ? distance : 0;
            const deltaY = direction === 'up' ? -distance : direction === 'down' ? distance : 0;
            await page.mouse.wheel(deltaX, deltaY);
            emitLog(emit, 'success', 'Scrolled ' + direction + ' by ' + distance + ' px.', node.id);
            break;
          }
          case 'typeText': {
            const selector = text(node, 'selector').trim();
            if (!selector) throw new Error('Type Text requires a CSS selector.');
            const inputMode = text(node, 'inputMode', 'fill');
            const locator = elementLocator(page, node, selector);
            const value = text(node, 'text');
            if (inputMode === 'type') {
              await locator.pressSequentially(value, { timeout: timeoutMs });
            } else if (inputMode === 'insertText') {
              await locator.focus({ timeout: timeoutMs });
              await page.keyboard.insertText(value);
            } else {
              await locator.fill(value, { timeout: timeoutMs });
            }
            emitLog(emit, 'success', (inputMode === 'fill' ? 'Filled ' : inputMode === 'type' ? 'Typed sequentially into ' : 'Inserted text into ') + selector, node.id);
            break;
          }
          case 'selectOption': {
            const selector = text(node, 'selector').trim();
            if (!selector) throw new Error('Select Option requires a CSS selector.');
            const value = text(node, 'value');
            const activePage = page;
            if (!activePage) throw new Error('No active browser tab is available.');
            await performWithNavigationWait(activePage, node, timeoutMs, emit,
              () => elementLocator(activePage, node, selector).selectOption(value, { timeout: timeoutMs }));
            emitLog(emit, 'success', 'Selected option in ' + selector, node.id);
            break;
          }
          case 'newTab': {
            const tabName = text(node, 'tabName').trim();
            if (!/^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/.test(tabName)) throw new Error('New Tab requires a valid tab name (letters, numbers, _ or -).');
            if (tabs.has(tabName)) throw new Error('A browser tab named "' + tabName + '" already exists.');
            const initialUrl = text(node, 'url').trim();
            let parsedUrl: URL | undefined;
            if (initialUrl) {
              try { parsedUrl = new URL(initialUrl); } catch { throw new Error('New Tab URL must be a valid http:// or https:// address.'); }
              if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') throw new Error('Only http:// and https:// URLs are supported for a new tab.');
            }
            const newPage = await context.newPage();
            const generatedName = pageAliases.get(newPage);
            if (generatedName) tabs.delete(generatedName);
            pageAliases.set(newPage, tabName);
            tabs.set(tabName, newPage);
            page = newPage;
            await page.bringToFront();
            if (parsedUrl) await page.goto(parsedUrl.toString(), { waitUntil: 'domcontentloaded', timeout: timeoutMs });
            emitLog(emit, 'success', 'Opened new tab "' + tabName + '".', node.id);
            break;
          }
          case 'switchTab': {
            const tabName = text(node, 'tabName').trim();
            const targetPage = tabs.get(tabName);
            if (!targetPage || targetPage.isClosed()) throw new Error('Browser tab "' + tabName + '" was not found.');
            page = targetPage;
            await page.bringToFront();
            emitLog(emit, 'success', 'Switched to tab "' + tabName + '".', node.id);
            break;
          }
          case 'closeTab': {
            const tabName = text(node, 'tabName').trim();
            const targetPage = tabs.get(tabName);
            if (!targetPage || targetPage.isClosed()) throw new Error('Browser tab "' + tabName + '" was not found.');
            if (tabs.size <= 1) throw new Error('The last open browser tab cannot be closed.');
            const wasActive = page === targetPage;
            await targetPage.close();
            const remaining = [...tabs.values()].find((candidate) => !candidate.isClosed());
            if (wasActive && remaining) {
              page = remaining;
              await page.bringToFront();
            }
            emitLog(emit, 'success', 'Closed tab "' + tabName + '".', node.id);
            break;
          }
          case 'wait': {
            const ms = Math.max(0, Math.min(60000, number(node, 'durationMs', 1000)));
            await control.delay(ms);
            emitLog(emit, 'success', 'Waited ' + ms + ' ms.', node.id);
            break;
          }
          case 'screenshot': {
            await fs.mkdir(this.screenshotDirectory, { recursive: true });
            const file = path.join(this.screenshotDirectory, 'bas-' + new Date().toISOString().replace(/[:.]/g, '-') + '.png');
            await page.screenshot({ path: file, fullPage: true, timeout: timeoutMs });
            screenshotPaths.push(file);
            emitLog(emit, 'success', 'Screenshot saved: ' + file, node.id);
            break;
          }
          case 'log':
            emitLog(emit, 'info', text(node, 'message', 'Workflow step completed.'), node.id);
            break;
          default:
            throw new Error('Unsupported action: ' + String(node.action));
        }
            break;
          } catch (error) {
            if (control.isTimedOut) {
              failedNodes += 1;
              control.markNodeFailed();
              throw new ExecutionTimeoutError(control.workflowTimeoutMs);
            }
            if (error instanceof ExecutionCancelledError || control.isStopRequested) throw error;
            if (attempt < retryCount && isTransientError(error)) {
              attempt += 1;
              const retryDelayMs = Math.min(500 * (2 ** (attempt - 1)), 5_000);
              emitLog(
                emit,
                'warning',
                'Transient timeout/network failure. Retry ' + attempt + '/' + retryCount + ' in ' + retryDelayMs + ' ms.',
                node.id
              );
              await control.delay(retryDelayMs);
              continue;
            }

            failedNodes += 1;
            control.markNodeFailed();
            const errorHandlerIndex = routeErrorToTry(error, nodeIndex);
            if (errorHandlerIndex !== undefined) {
              nextNodeIndex = errorHandlerIndex;
              emitLog(emit, 'warning', 'Caught error: ' + (error instanceof Error ? error.message : String(error)) + '. Routing to the matching error handler.', node.id);
              break;
            }
            if (CONTROL_FLOW_ACTIONS.includes(node.action)) throw error;
            const nodePolicy = node.data.config.onError;
            const failureMode = nodePolicy === 'stop' || nodePolicy === 'continue'
              ? nodePolicy
              : settings.failureMode ?? 'stop';
            if (failureMode === 'continue') {
              emitLog(
                emit,
                'warning',
                'Action failed: ' + (error instanceof Error ? error.message : String(error)) + '. Continuing to the next action.',
                node.id
              );
              break;
            }
            throw error;
          }
        }
        executedNodes += 1;
        control.markStepCompleted();
        await control.checkpoint();
        nodeIndex = nextNodeIndex;
      }
      emitLog(emit, 'success', 'Workflow completed. ' + executedNodes + ' node(s) executed.');
      return { executedNodes, failedNodes, screenshotPaths };
    } catch (error) {
      if (error instanceof ExecutionCancelledError) {
        emitLog(emit, 'info', 'Stop requested. The current browser session is closing.');
      } else {
        emitLog(emit, 'error', error instanceof Error ? error.message : String(error));
      }
      throw error;
    } finally {
      unsubscribeTimeout();
      for (const [dialogPage, dialogListener] of dialogListeners) {
        dialogPage.off('dialog', dialogListener);
      }
      dialogListeners.clear();
      if (context) await context.close().catch(() => undefined);
      if (browser) await browser.close().catch(() => undefined);
    }
  }
}

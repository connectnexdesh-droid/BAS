import type { ActionType, WorkflowDefinition, WorkflowFunctionDefinition, WorkflowNodeDefinition, WorkflowVariableDefinition } from './types';
import { EXPRESSION_FUNCTIONS } from './expression';
export * from './types';
export * from './expression';

export const ACTION_TIMEOUT_DEFAULT_MS = 30_000;
export const ACTION_TIMEOUT_MIN_MS = 100;
export const ACTION_TIMEOUT_MAX_MS = 120_000;
export const ACTION_RETRY_MAX = 3;
export const WORKFLOW_TIMEOUT_MAX_MS = 86_400_000;
export const CONTROL_FLOW_MARKERS: readonly ActionType[] = ['if', 'else', 'endIf', 'switch', 'case', 'defaultCase', 'endSwitch', 'for', 'forEach', 'while', 'endLoop', 'try', 'catch', 'finally', 'endTry'];
export const CONTROL_FLOW_ACTIONS: readonly ActionType[] = [...CONTROL_FLOW_MARKERS, 'break', 'continue'];
export const MAX_LOOP_ITERATIONS = 10_000;
export const TIMED_ACTIONS: readonly ActionType[] = [
  'openUrl', 'reload', 'goBack', 'goForward', 'waitForLoadState', 'waitForElement', 'waitForUrl', 'waitForNavigation', 'waitForPopup', 'uploadFile', 'downloadFile', 'click', 'doubleClick', 'rightClick', 'hover', 'clearField', 'check', 'uncheck', 'pressKey', 'dragDrop', 'typeText', 'selectOption', 'newTab', 'screenshot'
];
export const RETRYABLE_ACTIONS: readonly ActionType[] = ['openUrl', 'waitForLoadState', 'typeText', 'selectOption', 'screenshot'];

const defaults: Record<ActionType, { label: string; config: Record<string, string | number | boolean> }> = {
  start: { label: 'Start', config: {} },
  openUrl: { label: 'Open URL', config: { url: 'https://example.com' } },
  reload: { label: 'Reload Page', config: {} },
  goBack: { label: 'Go Back', config: {} },
  goForward: { label: 'Go Forward', config: {} },
  waitForLoadState: { label: 'Wait for Load State', config: { state: 'load' } },
  waitForElement: { label: 'Wait for Element', config: { selector: 'body', state: 'visible' } },
  waitForUrl: { label: 'Wait for URL', config: { urlPattern: 'https://example.com/**' } },
  waitForNavigation: { label: 'Wait for Navigation', config: { state: 'domcontentloaded' } },
  waitForPopup: { label: 'Wait for Popup', config: { tabName: 'popup', state: 'domcontentloaded' } },
  listenForDialog: { label: 'Listen for Dialog', config: { dialogType: 'any', dialogAction: 'accept', dialogPromptText: '' } },
  click: { label: 'Click Element', config: { selector: 'button', inputMode: 'locator', waitForNavigation: false, navigationWaitUntil: 'domcontentloaded', dialogAction: 'none', dialogPromptText: '' } },
  doubleClick: { label: 'Double Click Element', config: { selector: 'button', inputMode: 'locator' } },
  rightClick: { label: 'Right Click Element', config: { selector: 'button', inputMode: 'locator' } },
  hover: { label: 'Hover Element', config: { selector: 'button', inputMode: 'locator' } },
  clearField: { label: 'Clear Field', config: { selector: 'input' } },
  check: { label: 'Check Checkbox / Radio', config: { selector: 'input[type="checkbox"]' } },
  uncheck: { label: 'Uncheck Checkbox', config: { selector: 'input[type="checkbox"]' } },
  uploadFile: { label: 'Upload File', config: { selector: 'input[type="file"]', filePath: '' } },
  downloadFile: { label: 'Download File', config: { selector: 'a[download]', savePath: '' } },
  pressKey: { label: 'Press Key', config: { key: 'Enter', keyboardMode: 'page', selector: '', waitForNavigation: false, navigationWaitUntil: 'domcontentloaded' } },
  dragDrop: { label: 'Drag and Drop', config: { sourceSelector: '[draggable="true"]', targetSelector: '.drop-target', inputMode: 'locator' } },
  scroll: { label: 'Scroll Page', config: { direction: 'down', distancePx: 600 } },
  typeText: { label: 'Type Text', config: { selector: 'input', text: 'Hello world', inputMode: 'fill' } },
  selectOption: { label: 'Select Option', config: { selector: 'select', value: 'option-value', waitForNavigation: false, navigationWaitUntil: 'domcontentloaded' } },
  newTab: { label: 'New Tab', config: { tabName: 'tab2', url: '' } },
  switchTab: { label: 'Switch Tab', config: { tabName: 'main' } },
  closeTab: { label: 'Close Tab', config: { tabName: 'tab2' } },
  wait: { label: 'Wait', config: { durationMs: 1000 } },
  screenshot: { label: 'Screenshot', config: {} },
  setVariable: { label: 'Set Variable', config: { variableName: '', valueMode: 'literal', value: '', expression: '1 + 1' } },
  if: { label: 'If Condition', config: { expression: 'true' } },
  else: { label: 'Else', config: {} },
  endIf: { label: 'End If', config: {} },
  switch: { label: 'Switch', config: { expression: 'status' } },
  case: { label: 'Case', config: { expression: "'success'" } },
  defaultCase: { label: 'Default Case', config: {} },
  endSwitch: { label: 'End Switch', config: {} },
  for: { label: 'For Loop', config: { variableName: '', startExpression: '0', endExpression: '4', stepExpression: '1' } },
  forEach: { label: 'For Each Loop', config: { variableName: '', itemsExpression: "'[\\\"one\\\", \\\"two\\\"]'" } },
  while: { label: 'While Loop', config: { conditionExpression: 'false' } },
  endLoop: { label: 'End Loop', config: {} },
  break: { label: 'Break Loop', config: {} },
  continue: { label: 'Continue Loop', config: {} },
  try: { label: 'Try', config: { errorVariableName: '' } },
  catch: { label: 'Catch', config: {} },
  finally: { label: 'Finally', config: {} },
  endTry: { label: 'End Try', config: {} },
  log: { label: 'Log', config: { message: 'Workflow step completed.' } }
};

export function createId(prefix = 'id'): string {
  const uuid = globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36) + Math.random().toString(36).slice(2);
  return prefix + '-' + uuid;
}

export function createWorkflowNode(action: ActionType, position: { x: number; y: number }): WorkflowNodeDefinition {
  const item = defaults[action];
  return { id: createId('node'), action, position, data: { label: item.label, config: { ...item.config } } };
}

export function createDefaultWorkflow(): WorkflowDefinition {
  const start = createWorkflowNode('start', { x: 100, y: 160 });
  const log = createWorkflowNode('log', { x: 410, y: 160 });
  return {
    id: createId('workflow'), name: 'My First Workflow', schemaVersion: 1,
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    execution: { timeoutMs: 0, failureMode: 'stop' },
    variables: [],
    nodes: [start, log],
    edges: [{ id: createId('edge'), source: start.id, target: log.id }]
  };
}

export function validateWorkflow(input: unknown): asserts input is WorkflowDefinition {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Workflow JSON must be an object.');
  const workflow = input as Partial<WorkflowDefinition>;
  if (workflow.schemaVersion !== 1) throw new Error('Unsupported workflow schema version.');
  if (typeof workflow.name !== 'string' || !workflow.name.trim()) throw new Error('Workflow name is required.');
  if (!Array.isArray(workflow.nodes) || workflow.nodes.length === 0) throw new Error('Workflow needs at least one node.');
  if (!Array.isArray(workflow.edges)) throw new Error('Workflow edges must be an array.');

  if (workflow.execution !== undefined) {
    if (!workflow.execution || typeof workflow.execution !== 'object' || Array.isArray(workflow.execution)) {
      throw new Error('Workflow execution settings must be an object.');
    }
    const timeoutMs = workflow.execution.timeoutMs;
    if (timeoutMs !== undefined && (typeof timeoutMs !== 'number' || !Number.isInteger(timeoutMs)
      || timeoutMs < 0 || timeoutMs > WORKFLOW_TIMEOUT_MAX_MS)) {
      throw new Error('Workflow timeout must be 0 (disabled) or an integer between 1 and ' + WORKFLOW_TIMEOUT_MAX_MS + ' ms.');
    }
    const failureMode = workflow.execution.failureMode;
    if (failureMode !== undefined && failureMode !== 'stop' && failureMode !== 'continue') {
      throw new Error('Workflow failure mode must be stop or continue.');
    }
  }

  if (workflow.variables !== undefined && !Array.isArray(workflow.variables)) {
    throw new Error('Workflow variables must be an array.');
  }
  const variables = workflow.variables ?? [];
  const variableIds = new Set<string>();
  const variableNames = new Set<string>();
  for (const candidate of variables as unknown[]) {
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
      throw new Error('Each workflow variable must be an object.');
    }
    const variable = candidate as Partial<WorkflowVariableDefinition>;
    if (typeof variable.id !== 'string' || !variable.id.trim() || variableIds.has(variable.id)) {
      throw new Error('Workflow variable IDs must be present and unique.');
    }
    variableIds.add(variable.id);
    if (typeof variable.name !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(variable.name)
      || ['true', 'false', 'null'].includes(variable.name)) {
      throw new Error('Variable names must be valid identifiers (1–64 letters, numbers or underscores) and cannot be reserved literals.');
    }
    if (variableNames.has(variable.name)) throw new Error('Workflow variable names must be unique: ' + variable.name);
    variableNames.add(variable.name);
    if (variable.type !== 'string' && variable.type !== 'number' && variable.type !== 'boolean') {
      throw new Error('Workflow variable type must be string, number or boolean: ' + variable.name);
    }
    if (variable.scope !== undefined && variable.scope !== 'workflow' && variable.scope !== 'global') {
      throw new Error('Workflow variable scope must be workflow or global: ' + variable.name);
    }
    if (variable.group !== undefined && (typeof variable.group !== 'string' || variable.group.length > 64)) {
      throw new Error('Workflow variable group must be text up to 64 characters: ' + variable.name);
    }
    const initialValue = variable.initialValue;
    if (variable.type === 'string' && (typeof initialValue !== 'string' || initialValue.length > 10_000)) {
      throw new Error('String variable initial values must be text up to 10,000 characters: ' + variable.name);
    }
    if (variable.type === 'number' && (typeof initialValue !== 'number' || !Number.isFinite(initialValue))) {
      throw new Error('Number variable initial values must be finite numbers: ' + variable.name);
    }
    if (variable.type === 'boolean' && typeof initialValue !== 'boolean') {
      throw new Error('Boolean variable initial values must be true or false: ' + variable.name);
    }
  }


  if (workflow.functions !== undefined && !Array.isArray(workflow.functions)) {
    throw new Error('Workflow functions must be an array.');
  }
  const functions = workflow.functions ?? [];
  if (functions.length > 100) throw new Error('A workflow cannot define more than 100 functions.');
  const functionIds = new Set<string>();
  const functionNames = new Set<string>();
  const builtInFunctionNames = new Set<string>(EXPRESSION_FUNCTIONS.map((helper) => helper.name));
  for (const candidate of functions as unknown[]) {
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
      throw new Error('Each workflow function must be an object.');
    }
    const definition = candidate as Partial<WorkflowFunctionDefinition>;
    if (typeof definition.id !== 'string' || !definition.id.trim() || functionIds.has(definition.id)) {
      throw new Error('Workflow function IDs must be present and unique.');
    }
    functionIds.add(definition.id);
    if (typeof definition.name !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]{0,47}$/.test(definition.name)
      || ['true', 'false', 'null'].includes(definition.name)) {
      throw new Error('Function names must be valid identifiers (1–48 letters, numbers or underscores).');
    }
    const normalizedFunctionName = definition.name.toLowerCase();
    if (functionNames.has(normalizedFunctionName) || builtInFunctionNames.has(definition.name)) {
      throw new Error('Workflow function names must be unique and cannot replace built-in helpers: ' + definition.name);
    }
    if (variableNames.has(definition.name)) {
      throw new Error('Workflow function names cannot match workflow variable names: ' + definition.name);
    }
    functionNames.add(normalizedFunctionName);
    if (!Array.isArray(definition.parameters) || definition.parameters.length > 20) {
      throw new Error('Workflow function parameters must be an array containing no more than 20 items: ' + definition.name);
    }
    const localVariables = definition.localVariables ?? [];
    if (!Array.isArray(localVariables) || localVariables.length > 20) {
      throw new Error('Workflow function local variables must be an array containing no more than 20 items: ' + definition.name);
    }
    if (definition.returnType !== 'string' && definition.returnType !== 'number' && definition.returnType !== 'boolean') {
      throw new Error('Workflow function return type must be string, number or boolean: ' + definition.name);
    }
    if (typeof definition.returnExpression !== 'string' || !definition.returnExpression.trim() || definition.returnExpression.length > 2048) {
      throw new Error('Workflow function return expression must contain 1–2,048 characters: ' + definition.name);
    }

    const localNames = new Set<string>();
    const localIds = new Set<string>();
    const validateLocalName = (id: unknown, name: unknown, type: unknown, label: string): void => {
      if (typeof id !== 'string' || !id.trim() || localIds.has(id)) {
        throw new Error('Function parameter/local IDs must be present and unique: ' + definition.name);
      }
      localIds.add(id);
      if (typeof name !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(name)
        || ['true', 'false', 'null'].includes(name) || localNames.has(name)) {
        throw new Error('Function parameter/local names must be unique valid identifiers: ' + definition.name);
      }
      localNames.add(name);
      if (type !== 'string' && type !== 'number' && type !== 'boolean') {
        throw new Error('Function ' + label + ' type must be string, number or boolean: ' + definition.name);
      }
    };
    for (const parameter of definition.parameters) {
      if (!parameter || typeof parameter !== 'object' || Array.isArray(parameter)) {
        throw new Error('Workflow function parameters must be objects: ' + definition.name);
      }
      validateLocalName(parameter.id, parameter.name, parameter.type, 'parameter');
    }
    for (const local of localVariables) {
      if (!local || typeof local !== 'object' || Array.isArray(local)) {
        throw new Error('Workflow function local variables must be objects: ' + definition.name);
      }
      validateLocalName(local.id, local.name, local.type, 'local variable');
      if (typeof local.expression !== 'string' || !local.expression.trim() || local.expression.length > 2048) {
        throw new Error('Function local variable expressions must contain 1–2,048 characters: ' + definition.name + '.' + local.name);
      }
    }
  }

  const ids = new Set<string>();
  let starts = 0;
  const actions: ActionType[] = ['start', 'openUrl', 'reload', 'goBack', 'goForward', 'waitForLoadState', 'waitForElement', 'waitForUrl', 'waitForNavigation', 'waitForPopup', 'listenForDialog', 'click', 'doubleClick', 'rightClick', 'hover', 'clearField', 'check', 'uncheck', 'uploadFile', 'downloadFile', 'pressKey', 'dragDrop', 'scroll', 'typeText', 'selectOption', 'newTab', 'switchTab', 'closeTab', 'wait', 'screenshot', 'setVariable', 'if', 'else', 'endIf', 'switch', 'case', 'defaultCase', 'endSwitch', 'for', 'forEach', 'while', 'endLoop', 'break', 'continue', 'try', 'catch', 'finally', 'endTry', 'log'];
  for (const node of workflow.nodes) {
    if (!node || typeof node.id !== 'string' || !node.id.trim() || ids.has(node.id)) throw new Error('Node IDs must be present and unique.');
    ids.add(node.id);
    if (!actions.includes(node.action)) throw new Error('Unsupported node action: ' + node.action);
    if (node.action === 'start') starts += 1;
    if (!node.position || !Number.isFinite(node.position.x) || !Number.isFinite(node.position.y)) {
      throw new Error('Node position must contain finite x and y coordinates: ' + node.id);
    }
    if (!node.data || typeof node.data.label !== 'string' || !node.data.config || typeof node.data.config !== 'object' || Array.isArray(node.data.config)) {
      throw new Error('Invalid node data: ' + node.id);
    }
    for (const [key, value] of Object.entries(node.data.config)) {
      if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') {
        throw new Error('Invalid config value "' + key + '" on node ' + node.id + '.');
      }
      if (typeof value === 'number' && !Number.isFinite(value)) {
        throw new Error('Config value "' + key + '" must be a finite number.');
      }
    }
    if (node.action === 'if' || node.action === 'switch' || node.action === 'case') {
      const expression = node.data.config.expression;
      if (typeof expression !== 'string' || !expression.trim() || expression.length > 2048) {
        throw new Error('Control-flow expression must contain 1–2,048 characters on node ' + node.id + '.');
      }
    }
    if (CONTROL_FLOW_MARKERS.includes(node.action) && node.data.config.enabled === false) {
      throw new Error('Control-flow markers cannot be disabled because they define workflow structure: ' + node.id + '.');
    }
    if (node.action === 'for' || node.action === 'forEach') {
      const variableName = node.data.config.variableName;
      const variable = typeof variableName === 'string' ? variables.find((item) => item.name === variableName) : undefined;
      if (!variable) throw new Error('Loop must target a variable declared in Workflow Variables: ' + node.id + '.');
      if (node.action === 'for' && variable.type !== 'number') {
        throw new Error('For Loop requires a Number variable: ' + variable.name + '.');
      }
      const expressionKeys = node.action === 'for' ? ['startExpression', 'endExpression', 'stepExpression'] : ['itemsExpression'];
      for (const key of expressionKeys) {
        const expression = node.data.config[key];
        if (typeof expression !== 'string' || !expression.trim() || expression.length > 2048) {
          throw new Error('Loop ' + key + ' must contain 1–2,048 characters on node ' + node.id + '.');
        }
      }
    }
    if (node.action === 'while') {
      const expression = node.data.config.conditionExpression;
      if (typeof expression !== 'string' || !expression.trim() || expression.length > 2048) {
        throw new Error('While condition must contain 1–2,048 characters on node ' + node.id + '.');
      }
    }
    if (node.action === 'try') {
      const errorVariableName = node.data.config.errorVariableName;
      if (errorVariableName !== undefined && typeof errorVariableName !== 'string') {
        throw new Error('Try error variable name must be text on node ' + node.id + '.');
      }
      if (typeof errorVariableName === 'string' && errorVariableName.trim()) {
        const errorVariable = variables.find((variable) => variable.name === errorVariableName.trim());
        if (!errorVariable || errorVariable.type !== 'string') {
          throw new Error('Try error variable must reference a declared String workflow variable on node ' + node.id + '.');
        }
      }
    }
    if (node.action === 'setVariable') {
      const variableName = node.data.config.variableName;
      const variable = typeof variableName === 'string' ? variables.find((item) => item.name === variableName) : undefined;
      if (!variable) throw new Error('Set Variable must target a variable declared in Workflow Variables: ' + node.id + '.');
      const valueMode = node.data.config.valueMode ?? 'literal';
      if (valueMode !== 'literal' && valueMode !== 'expression') {
        throw new Error('Set Variable value mode must be literal or expression on node ' + node.id + '.');
      }
      if (valueMode === 'expression') {
        const expression = node.data.config.expression;
        if (typeof expression !== 'string' || !expression.trim() || expression.length > 2048) {
          throw new Error('Set Variable expression must contain 1–2,048 characters on node ' + node.id + '.');
        }
      } else {
        const value = node.data.config.value;
        const matchesType = variable.type === 'string' ? typeof value === 'string'
          : variable.type === 'number' ? typeof value === 'number' && Number.isFinite(value)
            : typeof value === 'boolean';
        if (!matchesType) throw new Error('Set Variable literal value must match the declared ' + variable.type + ' type for "' + variable.name + '".');
      }
    }
    if (node.action === 'waitForLoadState' || node.action === 'waitForNavigation' || node.action === 'waitForPopup') {
      const state = node.data.config.state;
      if (state !== undefined && state !== 'domcontentloaded' && state !== 'load' && state !== 'networkidle') {
        throw new Error('Wait state must be domcontentloaded, load or networkidle on node ' + node.id + '.');
      }
    }
    if (node.action === 'waitForPopup') {
      const tabName = node.data.config.tabName;
      if (typeof tabName !== 'string' || !/^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/.test(tabName)) {
        throw new Error('Wait for Popup requires a valid tab name on node ' + node.id + '.');
      }
    }
    if (node.data.config.dialogAction !== undefined || node.data.config.dialogPromptText !== undefined || node.data.config.dialogType !== undefined) {
      if (node.action !== 'click' && node.action !== 'listenForDialog') {
        throw new Error('JavaScript dialog settings are only supported on Click Element and Listen for Dialog nodes.');
      }
      const dialogAction = node.data.config.dialogAction;
      const allowedDialogActions = node.action === 'click' ? ['none', 'accept', 'dismiss', 'prompt'] : ['accept', 'dismiss', 'prompt'];
      if (dialogAction !== undefined && !allowedDialogActions.includes(String(dialogAction))) {
        throw new Error('JavaScript dialog response is invalid on node ' + node.id + '.');
      }
      const promptText = node.data.config.dialogPromptText;
      if (promptText !== undefined && typeof promptText !== 'string') {
        throw new Error('JavaScript prompt response must be text on node ' + node.id + '.');
      }
      if (node.action === 'listenForDialog') {
        const dialogType = node.data.config.dialogType ?? 'any';
        if (dialogType !== 'any' && dialogType !== 'alert' && dialogType !== 'confirm' && dialogType !== 'prompt' && dialogType !== 'beforeunload') {
          throw new Error('Dialog type must be any, alert, confirm, prompt or beforeunload on node ' + node.id + '.');
        }
        if (dialogAction === 'prompt' && dialogType !== 'any' && dialogType !== 'prompt') {
          throw new Error('Prompt text response can only be used for prompt or any dialog type on node ' + node.id + '.');
        }
      } else if (node.data.config.dialogType !== undefined) {
        throw new Error('Dialog type filtering is only supported on Listen for Dialog nodes.');
      }
    }
    if (node.action === 'click' || node.action === 'pressKey' || node.action === 'selectOption') {
      const waitForNavigation = node.data.config.waitForNavigation;
      if (waitForNavigation !== undefined && typeof waitForNavigation !== 'boolean') {
        throw new Error('Wait for Navigation must be a boolean on node ' + node.id + '.');
      }
      const navigationWaitUntil = node.data.config.navigationWaitUntil;
      if (navigationWaitUntil !== undefined && navigationWaitUntil !== 'domcontentloaded' && navigationWaitUntil !== 'load' && navigationWaitUntil !== 'networkidle') {
        throw new Error('Navigation wait condition must be domcontentloaded, load or networkidle on node ' + node.id + '.');
      }
    }

    const pointerInputActions: ActionType[] = ['click', 'doubleClick', 'rightClick', 'hover', 'dragDrop'];
    if (pointerInputActions.includes(node.action)) {
      const inputMode = node.data.config.inputMode ?? 'locator';
      if (inputMode !== 'locator' && inputMode !== 'mouse') {
        throw new Error('Pointer input mode must be locator or mouse on node ' + node.id + '.');
      }
    }
    if (node.action === 'typeText') {
      const inputMode = node.data.config.inputMode ?? 'fill';
      if (inputMode !== 'fill' && inputMode !== 'type' && inputMode !== 'insertText') {
        throw new Error('Text input mode must be fill, type or insertText on node ' + node.id + '.');
      }
      if (typeof node.data.config.retryCount === 'number' && node.data.config.retryCount > 0 && inputMode !== 'fill') {
        throw new Error('Automatic retries are only safe for Fill Field text input mode on node ' + node.id + '.');
      }
    }
    if (node.action === 'pressKey') {
      const keyboardMode = node.data.config.keyboardMode ?? 'page';
      if (keyboardMode !== 'page' && keyboardMode !== 'element') {
        throw new Error('Keyboard target must be page or element on node ' + node.id + '.');
      }
      if (keyboardMode === 'element' && (typeof node.data.config.selector !== 'string' || !node.data.config.selector.trim())) {
        throw new Error('Element keyboard mode requires a CSS selector on node ' + node.id + '.');
      }
    }

    const frameAwareActions: ActionType[] = ['click', 'doubleClick', 'rightClick', 'hover', 'clearField', 'check', 'uncheck', 'uploadFile', 'downloadFile', 'dragDrop', 'typeText', 'selectOption', 'waitForElement', 'pressKey'];
    if (node.data.config.frameSelector !== undefined) {
      const frameSelector = node.data.config.frameSelector;
      if (node.action === 'pressKey' && node.data.config.keyboardMode !== 'element') {
        throw new Error('Frame targeting for Press Key requires Element keyboard mode on node ' + node.id + '.');
      }
      if (!frameAwareActions.includes(node.action) || typeof frameSelector !== 'string' || frameSelector.length > 512) {
        throw new Error('Frame selector chain must be text up to 512 characters and is only supported by element actions on node ' + node.id + '.');
      }
      if (frameSelector.trim()) {
        const frameSelectors = frameSelector.split('||').map((item) => item.trim());
        if (frameSelectors.length > 8 || frameSelectors.some((item) => item.length === 0)) {
          throw new Error('Frame selector chain must contain 1 to 8 non-empty CSS selectors separated by || on node ' + node.id + '.');
        }
      }
    }

    if (node.action === 'waitForElement') {
      const state = node.data.config.state;
      if (state !== 'visible' && state !== 'hidden' && state !== 'attached' && state !== 'detached') {
        throw new Error('Wait for Element state must be visible, hidden, attached or detached on node ' + node.id + '.');
      }
    }
    if (node.action === 'waitForUrl') {
      const pattern = node.data.config.urlPattern;
      if (typeof pattern !== 'string' || !pattern.trim() || pattern.length > 2048) {
        throw new Error('Wait for URL requires a non-empty URL glob pattern up to 2048 characters on node ' + node.id + '.');
      }
    }

    if (node.action === 'pressKey') {
      const key = node.data.config.key;
      if (typeof key !== 'string' || !key.trim()) throw new Error('Press Key requires a non-empty key value on node ' + node.id + '.');
    }
    if (node.action === 'scroll') {
      const direction = node.data.config.direction;
      const distance = node.data.config.distancePx;
      if (direction !== 'up' && direction !== 'down' && direction !== 'left' && direction !== 'right') {
        throw new Error('Scroll direction must be up, down, left or right on node ' + node.id + '.');
      }
      if (typeof distance !== 'number' || !Number.isInteger(distance) || distance < 1 || distance > 5000) {
        throw new Error('Scroll distance must be an integer between 1 and 5000 pixels on node ' + node.id + '.');
      }
    }

    const comment = node.data.config.comment;
    if (comment !== undefined && typeof comment !== 'string') {
      throw new Error('Action comment must be text on node ' + node.id + '.');
    }
    const groupName = node.data.config.groupName;
    if (groupName !== undefined && (typeof groupName !== 'string' || groupName.length > 64)) {
      throw new Error('Action group name must be text with a maximum of 64 characters on node ' + node.id + '.');
    }
    const bookmarked = node.data.config.bookmarked;
    if (bookmarked !== undefined && typeof bookmarked !== 'boolean') {
      throw new Error('Action bookmark must be true or false on node ' + node.id + '.');
    }

    const enabled = node.data.config.enabled;
    if (enabled !== undefined && typeof enabled !== 'boolean') {
      throw new Error('Action enabled must be true or false on node ' + node.id + '.');
    }

    const onError = node.data.config.onError;
    if (onError !== undefined && onError !== 'stop' && onError !== 'continue') {
      throw new Error('Node failure mode must be stop or continue on node ' + node.id + '.');
    }

    const timeoutMs = node.data.config.timeoutMs;
    if (timeoutMs !== undefined) {
      if (!TIMED_ACTIONS.includes(node.action)) {
        throw new Error('Action timeout is not supported for ' + node.action + ' nodes.');
      }
      if (typeof timeoutMs !== 'number' || !Number.isInteger(timeoutMs)
        || timeoutMs < ACTION_TIMEOUT_MIN_MS || timeoutMs > ACTION_TIMEOUT_MAX_MS) {
        throw new Error('Action timeout must be an integer between ' + ACTION_TIMEOUT_MIN_MS + ' and ' + ACTION_TIMEOUT_MAX_MS + ' ms on node ' + node.id + '.');
      }
    }

    const retryCount = node.data.config.retryCount;
    if (retryCount !== undefined) {
      if (typeof retryCount !== 'number' || !Number.isInteger(retryCount)
        || retryCount < 0 || retryCount > ACTION_RETRY_MAX) {
        throw new Error('Retry count must be an integer between 0 and ' + ACTION_RETRY_MAX + ' on node ' + node.id + '.');
      }
      if (retryCount > 0 && !RETRYABLE_ACTIONS.includes(node.action)) {
        throw new Error('Automatic retry is disabled for ' + node.action + ' because repeating it may duplicate side effects.');
      }
    }
  }
  if (starts !== 1) throw new Error('A workflow must have exactly one Start node.');

  const edgeIds = new Set<string>();
  const edgePairs = new Set<string>();
  for (const edge of workflow.edges) {
    if (!edge || typeof edge.id !== 'string' || !edge.id.trim() || edgeIds.has(edge.id)) {
      throw new Error('Connection IDs must be present and unique.');
    }
    edgeIds.add(edge.id);
    if (typeof edge.source !== 'string' || typeof edge.target !== 'string' || !ids.has(edge.source) || !ids.has(edge.target)) {
      throw new Error('Connection references a missing node.');
    }
    if (edge.source === edge.target) throw new Error('A node cannot connect to itself.');
    const pair = edge.source + '->' + edge.target;
    if (edgePairs.has(pair)) throw new Error('Duplicate connection: ' + pair);
    edgePairs.add(pair);
  }
}

export function deserializeWorkflow(json: string): WorkflowDefinition {
  let value: unknown;
  try { value = JSON.parse(json); } catch { throw new Error('Selected file is not valid JSON.'); }
  validateWorkflow(value);
  return value;
}

export function getExecutionOrder(workflow: WorkflowDefinition): WorkflowNodeDefinition[] {
  validateWorkflow(workflow);
  const byId = new Map(workflow.nodes.map((node) => [node.id, node]));
  const outgoing = new Map<string, string[]>();
  const incoming = new Map<string, number>();
  for (const node of workflow.nodes) incoming.set(node.id, 0);

  for (const edge of workflow.edges) {
    outgoing.set(edge.source, [...(outgoing.get(edge.source) ?? []), edge.target]);
    incoming.set(edge.target, (incoming.get(edge.target) ?? 0) + 1);
  }

  for (const node of workflow.nodes) {
    if ((outgoing.get(node.id)?.length ?? 0) > 1) {
      throw new Error('Branching is not supported yet. Connect actions in a single sequence.');
    }
    if ((incoming.get(node.id) ?? 0) > 1) {
      throw new Error('Multiple incoming connections are not supported yet.');
    }
  }

  const start = workflow.nodes.find((node) => node.action === 'start');
  if (!start) throw new Error('Workflow Start node is missing.');
  if ((incoming.get(start.id) ?? 0) !== 0) throw new Error('The Start node cannot have an incoming connection.');

  const ordered: WorkflowNodeDefinition[] = [];
  const visited = new Set<string>();
  let current: WorkflowNodeDefinition | undefined = start;
  while (current) {
    if (visited.has(current.id)) throw new Error('Workflow contains a cycle.');
    visited.add(current.id);
    ordered.push(current);
    const nextId: string | undefined = outgoing.get(current.id)?.[0];
    current = nextId ? byId.get(nextId) : undefined;
  }

  if (ordered.length !== workflow.nodes.length) {
    throw new Error('Every action must be connected to Start in one continuous sequence. Disconnected nodes and cycles are not supported yet.');
  }
  validateControlFlowStructure(ordered);
  return ordered;
}

/** Validates balanced, properly nested condition, switch, loop and error-handling blocks. */
export function validateControlFlowStructure(nodes: WorkflowNodeDefinition[]): void {
  type Frame =
    | { type: 'if'; elseSeen: boolean }
    | { type: 'switch'; defaultSeen: boolean }
    | { type: 'loop' }
    | { type: 'try'; catchSeen: boolean; finallySeen: boolean };
  const stack: Frame[] = [];
  for (const node of nodes) {
    const current = stack[stack.length - 1];
    switch (node.action) {
      case 'if':
        stack.push({ type: 'if', elseSeen: false });
        break;
      case 'else':
        if (!current || current.type !== 'if' || current.elseSeen) {
          throw new Error('Else must appear once inside its matching If block: ' + node.id + '.');
        }
        current.elseSeen = true;
        break;
      case 'endIf':
        if (!current || current.type !== 'if') throw new Error('End If has no matching If block: ' + node.id + '.');
        stack.pop();
        break;
      case 'switch':
        stack.push({ type: 'switch', defaultSeen: false });
        break;
      case 'case':
        if (!current || current.type !== 'switch' || current.defaultSeen) {
          throw new Error('Case must appear inside a Switch and before Default Case: ' + node.id + '.');
        }
        break;
      case 'defaultCase':
        if (!current || current.type !== 'switch' || current.defaultSeen) {
          throw new Error('Default Case must appear at most once inside its matching Switch: ' + node.id + '.');
        }
        current.defaultSeen = true;
        break;
      case 'endSwitch':
        if (!current || current.type !== 'switch') throw new Error('End Switch has no matching Switch block: ' + node.id + '.');
        stack.pop();
        break;
      case 'for':
      case 'forEach':
      case 'while':
        stack.push({ type: 'loop' });
        break;
      case 'endLoop':
        if (!current || current.type !== 'loop') throw new Error('End Loop has no matching For, For Each or While block: ' + node.id + '.');
        stack.pop();
        break;
      case 'try':
        stack.push({ type: 'try', catchSeen: false, finallySeen: false });
        break;
      case 'catch':
        if (!current || current.type !== 'try' || current.catchSeen || current.finallySeen) {
          throw new Error('Catch must appear once inside its Try block and before Finally: ' + node.id + '.');
        }
        current.catchSeen = true;
        break;
      case 'finally':
        if (!current || current.type !== 'try' || current.finallySeen) {
          throw new Error('Finally must appear at most once inside its matching Try block: ' + node.id + '.');
        }
        current.finallySeen = true;
        break;
      case 'endTry':
        if (!current || current.type !== 'try') throw new Error('End Try has no matching Try block: ' + node.id + '.');
        if (!current.catchSeen && !current.finallySeen) {
          throw new Error('Try must contain at least one Catch or Finally block: ' + node.id + '.');
        }
        stack.pop();
        break;
      case 'break':
      case 'continue':
        if (!stack.some((frame) => frame.type === 'loop')) {
          throw new Error((node.action === 'break' ? 'Break' : 'Continue') + ' must appear inside a loop: ' + node.id + '.');
        }
        break;
      default:
        break;
    }
  }
  if (stack.length > 0) {
    const openBlock = stack[stack.length - 1];
    const label = openBlock?.type === 'if' ? 'If' : openBlock?.type === 'switch' ? 'Switch' : openBlock?.type === 'loop' ? 'Loop' : 'Try';
    throw new Error('Workflow contains an unclosed ' + label + ' block. Add its matching End marker.');
  }
}

import { getExecutionOrder, validateControlFlowStructure, validateWorkflow } from '@bas/workflow-core';
import type { ExecutionResult, ExecutionTarget, ExpressionValue, WorkflowDefinition, WorkflowFunctionDefinition, WorkflowVariableDefinition } from '@bas/workflow-core';
import { CloudRuntimeAdapter } from './cloud-runtime';
import { LocalPlaywrightRuntime } from './local-runtime';
import type { LogEmitter, ProxyLaunchOptions, RuntimeAdapter } from './types';
import { ExecutionCancelledError, ExecutionControl, ExecutionTimeoutError } from './execution-control';
export type { ProxyLaunchOptions } from './types';
export { ExecutionCancelledError, ExecutionControl, ExecutionTimeoutError } from './execution-control';

// Session globals are shared across WorkflowRunner instances in the Electron main process.
const sessionGlobalVariables = new Map<string, ExpressionValue>();
const sessionGlobalVariableTypes = new Map<string, WorkflowVariableDefinition['type']>();
const sessionGlobalVariableLocks = new Map<string, string>();

export class WorkflowRunner {
  private readonly adapters: Record<ExecutionTarget, RuntimeAdapter>;

  constructor(screenshotDirectory: string, proxy?: ProxyLaunchOptions) {
    this.adapters = {
      local: new LocalPlaywrightRuntime(screenshotDirectory, proxy),
      cloud: new CloudRuntimeAdapter()
    };
  }

  async run(
    workflow: WorkflowDefinition,
    target: ExecutionTarget,
    emit: LogEmitter,
    control: ExecutionControl = new ExecutionControl(),
    startAtNodeId?: string,
    endAtNodeId?: string
  ): Promise<ExecutionResult> {
    const startedAt = new Date().toISOString();
    const runId = control.runId;
    let lockedGlobalNames: string[] = [];
    try {
      validateWorkflow(workflow);
      const orderedNodes = getExecutionOrder(workflow);
      const startIndex = startAtNodeId ? orderedNodes.findIndex((node) => node.id === startAtNodeId) : 0;
      const endIndex = endAtNodeId ? orderedNodes.findIndex((node) => node.id === endAtNodeId) : orderedNodes.length - 1;
      if (startIndex < 0) throw new Error('The selected start action is not part of this workflow.');
      if (endIndex < 0) throw new Error('The selected end action is not part of this workflow.');
      if (endIndex < startIndex) throw new Error('The selected end action must not come before the selected start action.');
      const runNodes = orderedNodes.slice(startIndex, endIndex + 1);
      validateControlFlowStructure(runNodes);
      const globalDefinitions = (workflow.variables ?? []).filter((variable) => variable.scope === 'global');
      if (target === 'cloud' && globalDefinitions.length > 0) {
        throw new Error('Session-global variables are currently supported only by the local desktop runtime.');
      }
      for (const variable of globalDefinitions) {
        const registeredType = sessionGlobalVariableTypes.get(variable.name);
        if (registeredType && registeredType !== variable.type) {
          throw new Error('Global variable "' + variable.name + '" is already registered as ' + registeredType + '. Restart BAS Studio to clear session globals or use a different name.');
        }
        const lockOwner = sessionGlobalVariableLocks.get(variable.name);
        if (lockOwner && lockOwner !== runId) {
          throw new Error('Global variable "' + variable.name + '" is currently in use by another workflow. Wait for that run to finish before starting this workflow.');
        }
      }
      for (const variable of globalDefinitions) {
        sessionGlobalVariableTypes.set(variable.name, variable.type);
        sessionGlobalVariableLocks.set(variable.name, runId);
        lockedGlobalNames.push(variable.name);
      }
      control.start(workflow.execution?.timeoutMs ?? 0);
      if (globalDefinitions.length > 0) {
        emit({
          id: runId + '-global-variables', timestamp: new Date().toISOString(), level: 'info',
          message: globalDefinitions.length + ' session-global variable(s) are shared by name across workflows. Their values reset when BAS Studio closes; overlapping runs using the same global variable are blocked.'
        });
      }
      if (startIndex > 0 || endIndex < orderedNodes.length - 1) {
        const skippedBefore = startIndex;
        const skippedAfter = orderedNodes.length - endIndex - 1;
        emit({
          id: runId + '-partial-start',
          timestamp: new Date().toISOString(),
          level: 'info',
          message: 'Running ' + runNodes.length + ' selected action(s) from "' + runNodes[0].data.label + '" to "' + runNodes[runNodes.length - 1].data.label + '". Skipping ' + skippedBefore + ' before and ' + skippedAfter + ' after.'
        });
      }
      const result = await this.adapters[target].run(runNodes, emit, control, workflow.execution ?? {}, workflow.variables ?? [], sessionGlobalVariables, workflow.functions ?? []);
      await control.checkpoint();
      control.complete();
      return {
        runId, status: 'completed', startedAt, finishedAt: new Date().toISOString(),
        executedNodes: result.executedNodes, failedNodes: result.failedNodes, screenshotPaths: result.screenshotPaths
      };
    } catch (error) {
      if (control.isTimedOut || error instanceof ExecutionTimeoutError) {
        control.fail();
        return {
          runId, status: 'timed_out', startedAt, finishedAt: new Date().toISOString(),
          executedNodes: control.executedNodes, failedNodes: control.failedNodes, screenshotPaths: [],
          error: 'Workflow timed out after ' + control.workflowTimeoutMs + ' ms.'
        };
      }
      if (error instanceof ExecutionCancelledError || control.state === 'stopping') {
        control.cancel();
        return {
          runId, status: 'cancelled', startedAt, finishedAt: new Date().toISOString(),
          executedNodes: control.executedNodes, failedNodes: control.failedNodes, screenshotPaths: []
        };
      }
      control.fail();
      return {
        runId, status: 'failed', startedAt, finishedAt: new Date().toISOString(),
        executedNodes: control.executedNodes, failedNodes: control.failedNodes, screenshotPaths: [],
        error: error instanceof Error ? error.message : String(error)
      };
    } finally {
      for (const name of lockedGlobalNames) {
        if (sessionGlobalVariableLocks.get(name) === runId) sessionGlobalVariableLocks.delete(name);
      }
    }
  }
}

import { getExecutionOrder, validateWorkflow } from '@bas/workflow-core';
import type { ExecutionResult, ExecutionTarget, WorkflowDefinition } from '@bas/workflow-core';
import { CloudRuntimeAdapter } from './cloud-runtime';
import { LocalPlaywrightRuntime } from './local-runtime';
import type { LogEmitter, ProxyLaunchOptions, RuntimeAdapter } from './types';
import { ExecutionCancelledError, ExecutionControl, ExecutionTimeoutError } from './execution-control';
export type { ProxyLaunchOptions } from './types';
export { ExecutionCancelledError, ExecutionControl, ExecutionTimeoutError } from './execution-control';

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
    startAtNodeId?: string
  ): Promise<ExecutionResult> {
    const startedAt = new Date().toISOString();
    const runId = control.runId;
    try {
      validateWorkflow(workflow);
      const orderedNodes = getExecutionOrder(workflow);
      const startIndex = startAtNodeId ? orderedNodes.findIndex((node) => node.id === startAtNodeId) : 0;
      if (startIndex < 0) throw new Error('The selected start action is not part of this workflow.');
      const runNodes = orderedNodes.slice(startIndex);
      control.start(workflow.execution?.timeoutMs ?? 0);
      if (startIndex > 0) {
        emit({
          id: runId + '-partial-start',
          timestamp: new Date().toISOString(),
          level: 'info',
          message: 'Starting from "' + runNodes[0].data.label + '". Skipping ' + startIndex + ' earlier action(s).'
        });
      }
      const result = await this.adapters[target].run(runNodes, emit, control, workflow.execution ?? {});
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
    }
  }
}

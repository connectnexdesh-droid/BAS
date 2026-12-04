import { getExecutionOrder, validateWorkflow } from '@bas/workflow-core';
import type { ExecutionResult, ExecutionTarget, WorkflowDefinition } from '@bas/workflow-core';
import { CloudRuntimeAdapter } from './cloud-runtime';
import { LocalPlaywrightRuntime } from './local-runtime';
import type { LogEmitter, ProxyLaunchOptions, RuntimeAdapter } from './types';
import { ExecutionCancelledError, ExecutionControl } from './execution-control';
export type { ProxyLaunchOptions } from './types';
export { ExecutionCancelledError, ExecutionControl } from './execution-control';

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
    control: ExecutionControl = new ExecutionControl()
  ): Promise<ExecutionResult> {
    const startedAt = new Date().toISOString();
    const runId = control.runId;
    try {
      validateWorkflow(workflow);
      const orderedNodes = getExecutionOrder(workflow);
      control.start();
      const result = await this.adapters[target].run(orderedNodes, emit, control);
      await control.checkpoint();
      control.complete();
      return {
        runId, status: 'completed', startedAt, finishedAt: new Date().toISOString(),
        executedNodes: result.executedNodes, screenshotPaths: result.screenshotPaths
      };
    } catch (error) {
      if (error instanceof ExecutionCancelledError || control.state === 'stopping') {
        control.cancel();
        return {
          runId, status: 'cancelled', startedAt, finishedAt: new Date().toISOString(),
          executedNodes: control.executedNodes, screenshotPaths: []
        };
      }
      control.fail();
      return {
        runId, status: 'failed', startedAt, finishedAt: new Date().toISOString(),
        executedNodes: control.executedNodes, screenshotPaths: [],
        error: error instanceof Error ? error.message : String(error)
      };
    }
  }
}

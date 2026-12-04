import { createId, getExecutionOrder, validateWorkflow } from '@bas/workflow-core';
import type { ExecutionResult, ExecutionTarget, WorkflowDefinition } from '@bas/workflow-core';
import { CloudRuntimeAdapter } from './cloud-runtime';
import { LocalPlaywrightRuntime } from './local-runtime';
import type { LogEmitter, ProxyLaunchOptions, RuntimeAdapter } from './types';
export type { ProxyLaunchOptions } from './types';

export class WorkflowRunner {
  private readonly adapters: Record<ExecutionTarget, RuntimeAdapter>;

  constructor(screenshotDirectory: string, profileDirectory: string, proxy?: ProxyLaunchOptions) {
    this.adapters = {
      local: new LocalPlaywrightRuntime(screenshotDirectory, profileDirectory, proxy),
      cloud: new CloudRuntimeAdapter()
    };
  }

  async run(workflow: WorkflowDefinition, target: ExecutionTarget, emit: LogEmitter): Promise<ExecutionResult> {
    const startedAt = new Date().toISOString();
    const runId = createId('run');
    try {
      validateWorkflow(workflow);
      const result = await this.adapters[target].run(getExecutionOrder(workflow), emit);
      return {
        runId, status: 'completed', startedAt, finishedAt: new Date().toISOString(),
        executedNodes: result.executedNodes, screenshotPaths: result.screenshotPaths
      };
    } catch (error) {
      return {
        runId, status: 'failed', startedAt, finishedAt: new Date().toISOString(),
        executedNodes: 0, screenshotPaths: [],
        error: error instanceof Error ? error.message : String(error)
      };
    }
  }
}

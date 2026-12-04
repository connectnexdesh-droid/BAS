import type { WorkflowNodeDefinition } from '@bas/workflow-core';
import type { LogEmitter, RuntimeAdapter } from './types';

export class CloudRuntimeAdapter implements RuntimeAdapter {
  async run(_nodes: WorkflowNodeDefinition[], _emit: LogEmitter): Promise<{ executedNodes: number; screenshotPaths: string[] }> {
    throw new Error('Cloud execution is not configured yet. The cloud worker will be implemented in Phase 2.');
  }
}
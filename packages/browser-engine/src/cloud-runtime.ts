import type { WorkflowExecutionSettings, WorkflowFunctionDefinition, WorkflowNodeDefinition, WorkflowVariableDefinition } from '@bas/workflow-core';
import type { LogEmitter, RuntimeAdapter } from './types';
import type { ExecutionControl } from './execution-control';

export class CloudRuntimeAdapter implements RuntimeAdapter {
  async run(_nodes: WorkflowNodeDefinition[], _emit: LogEmitter, _control: ExecutionControl, _settings?: WorkflowExecutionSettings, _variables?: WorkflowVariableDefinition[], _globalVariables?: Map<string, import('@bas/workflow-core').ExpressionValue>, _functions?: WorkflowFunctionDefinition[]): Promise<{ executedNodes: number; failedNodes: number; screenshotPaths: string[] }> {
    throw new Error('Cloud execution is not configured yet. The cloud worker will be implemented in Phase 2.');
  }
}
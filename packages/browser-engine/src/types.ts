import type { ExecutionResult, ExpressionValue, RuntimeLog, WorkflowExecutionSettings, WorkflowNodeDefinition, WorkflowVariableDefinition } from '@bas/workflow-core';
import type { ExecutionControl } from './execution-control';

export type LogEmitter = (entry: RuntimeLog) => void;

export interface ProxyLaunchOptions {
  server: string;
  bypass?: string;
  username?: string;
  password?: string;
}

export interface RuntimeAdapter {
  run(nodes: WorkflowNodeDefinition[], emit: LogEmitter, control: ExecutionControl, settings?: WorkflowExecutionSettings, variables?: WorkflowVariableDefinition[], globalVariables?: Map<string, ExpressionValue>): Promise<Pick<ExecutionResult, 'executedNodes' | 'failedNodes' | 'screenshotPaths'>>;
}
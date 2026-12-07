import type { ExecutionResult, ExpressionValue, RuntimeLog, WorkflowExecutionSettings, WorkflowFunctionDefinition, WorkflowNodeDefinition, WorkflowVariableDefinition } from '@bas/workflow-core';
import type { ExecutionControl } from './execution-control';

export type LogEmitter = (entry: RuntimeLog) => void;

export interface ProxyLaunchOptions {
  server: string;
  bypass?: string;
  username?: string;
  password?: string;
}

export interface RuntimeAdapter {
  run(nodes: WorkflowNodeDefinition[], emit: LogEmitter, control: ExecutionControl, settings?: WorkflowExecutionSettings, variables?: WorkflowVariableDefinition[], globalVariables?: Map<string, ExpressionValue>, functions?: WorkflowFunctionDefinition[]): Promise<Pick<ExecutionResult, 'executedNodes' | 'failedNodes' | 'screenshotPaths'>>;
}
import type { ExecutionResult, RuntimeLog, WorkflowNodeDefinition } from '@bas/workflow-core';

export type LogEmitter = (entry: RuntimeLog) => void;

export interface ProxyLaunchOptions {
  server: string;
  bypass?: string;
  username?: string;
  password?: string;
}

export interface RuntimeAdapter {
  run(nodes: WorkflowNodeDefinition[], emit: LogEmitter): Promise<Pick<ExecutionResult, 'executedNodes' | 'screenshotPaths'>>;
}
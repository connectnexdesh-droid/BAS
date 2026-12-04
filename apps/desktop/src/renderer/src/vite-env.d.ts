/// <reference types="vite/client" />
import type { ExecutionResult, ExecutionTarget, RuntimeLog, WorkflowDefinition } from '@bas/workflow-core';

declare global {
  interface Window {
    bas: {
      workflows: {
        save(workflow: WorkflowDefinition): Promise<string | null>;
        load(): Promise<WorkflowDefinition | null>;
      };
      automation: {
        run(workflow: WorkflowDefinition, target?: ExecutionTarget): Promise<ExecutionResult>;
        onLog(callback: (entry: RuntimeLog) => void): () => void;
      };
    };
  }
}
export {};

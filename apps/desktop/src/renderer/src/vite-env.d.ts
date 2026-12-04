/// <reference types="vite/client" />
import type { BrowserProfile, ExecutionResult, ExecutionTarget, RecordedAction, RuntimeLog, WorkflowDefinition } from '@bas/workflow-core';

declare global {
  interface Window {
    bas: {
      workflows: {
        save(workflow: WorkflowDefinition): Promise<string | null>;
        load(): Promise<WorkflowDefinition | null>;
      };
      profiles: {
        list(): Promise<BrowserProfile[]>;
        create(name: string): Promise<BrowserProfile>;
        delete(profileId: string): Promise<BrowserProfile[]>;
      };
      recorder: {
        start(profileId: string): Promise<{ profileId: string }>;
        stop(): Promise<RecordedAction[]>;
        pickSelector(): Promise<void>;
        onSelector(callback: (selector: string) => void): () => void;
        onAction(callback: (action: RecordedAction) => void): () => void;
      };
      automation: {
        run(workflow: WorkflowDefinition, target?: ExecutionTarget, profileId?: string): Promise<ExecutionResult>;
        onLog(callback: (entry: RuntimeLog) => void): () => void;
      };
    };
  }
}
export {};

/// <reference types="vite/client" />
import type { ExecutionResult, ExecutionTarget, RecordedAction, RecorderTab, RuntimeLog, WorkflowDefinition } from '@bas/workflow-core';

declare global {
  interface Window {
    bas: {
      workflows: {
        save(workflow: WorkflowDefinition): Promise<string | null>;
        load(): Promise<WorkflowDefinition | null>;
      };
      recorder: {
        start(): Promise<{ started: boolean }>;
        stop(): Promise<RecordedAction[]>;
        pickSelector(): Promise<void>;
        tabs(): Promise<RecorderTab[]>;
        newTab(): Promise<RecorderTab[]>;
        activateTab(tabId: string): Promise<RecorderTab[]>;
        closeTab(tabId: string): Promise<RecorderTab[]>;
        onTabs(callback: (tabs: RecorderTab[]) => void): () => void;
        onSelector(callback: (selector: string) => void): () => void;
        onAction(callback: (action: RecordedAction) => void): () => void;
      };
      automation: {
        run(workflow: WorkflowDefinition, target?: ExecutionTarget): Promise<ExecutionResult>;
        onLog(callback: (entry: RuntimeLog) => void): () => void;
      };
    };
  }
}
export {};

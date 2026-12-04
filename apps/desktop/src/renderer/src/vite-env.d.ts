/// <reference types="vite/client" />
import type { ExecutionResult, ExecutionState, ExecutionStateEvent, ExecutionTarget, RecordedAction, RecorderTab, RuntimeLog, WorkflowDefinition } from '@bas/workflow-core';

declare global {
  interface Window {
    bas: {
      files: {
        pickUploadFile(): Promise<string | null>;
        pickDownloadPath(suggestedName: string): Promise<string | null>;
      };
      workflows: {
        save(workflow: WorkflowDefinition): Promise<string | null>;
        load(): Promise<WorkflowDefinition | null>;
      };
      recorder: {
        start(): Promise<{ started: boolean }>;
        stop(): Promise<RecordedAction[]>;
        pickSelector(frameSelectorChain?: string): Promise<void>;
        tabs(): Promise<RecorderTab[]>;
        newTab(): Promise<RecorderTab[]>;
        activateTab(tabId: string): Promise<RecorderTab[]>;
        closeTab(tabId: string): Promise<RecorderTab[]>;
        onTabs(callback: (tabs: RecorderTab[]) => void): () => void;
        onSelector(callback: (selection: { selector: string; frameSelector: string }) => void): () => void;
        onAction(callback: (action: RecordedAction) => void): () => void;
      };
      automation: {
        start(workflow: WorkflowDefinition, target?: ExecutionTarget, startAtNodeId?: string, endAtNodeId?: string): Promise<{ runId: string }>;
        pause(runId: string): Promise<ExecutionState>;
        resume(runId: string): Promise<ExecutionState>;
        step(runId: string): Promise<ExecutionState>;
        stop(runId: string): Promise<ExecutionState>;
        onState(callback: (event: ExecutionStateEvent) => void): () => void;
        onResult(callback: (result: ExecutionResult) => void): () => void;
        onLog(callback: (entry: RuntimeLog) => void): () => void;
      };
    };
  }
}
export {};

/// <reference types="vite/client" />
import type { BrowserProfile, ExecutionResult, ExecutionTarget, ProxyProfileSettings, ProxySettingsInput, ProxyTestResult, ProxyPoolInput, ProxyPoolSummary, ProxyPoolAssignmentInput, ProxyPoolAssignmentSummary, RecordedAction, RecorderTab, RuntimeLog, WorkflowDefinition } from '@bas/workflow-core';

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
        getProxy(profileId: string): Promise<ProxyProfileSettings>;
        saveProxy(profileId: string, settings: ProxySettingsInput): Promise<ProxyProfileSettings>;
        testProxy(profileId: string, settings: ProxySettingsInput): Promise<ProxyTestResult>;
      };
      proxyPools: {
        list(): Promise<ProxyPoolSummary[]>;
        save(input: ProxyPoolInput): Promise<ProxyPoolSummary>;
        delete(poolId: string): Promise<void>;
        getAssignment(profileId: string): Promise<ProxyPoolAssignmentSummary | null>;
        assign(profileId: string, input: ProxyPoolAssignmentInput | null): Promise<ProxyPoolAssignmentSummary | null>;
        rotate(profileId: string): Promise<ProxyPoolAssignmentSummary>;
        checkHealth(poolId: string): Promise<ProxyPoolSummary>;
      };
      recorder: {
        start(profileId: string): Promise<{ profileId: string }>;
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
        run(workflow: WorkflowDefinition, target?: ExecutionTarget, profileId?: string): Promise<ExecutionResult>;
        onLog(callback: (entry: RuntimeLog) => void): () => void;
      };
    };
  }
}
export {};

import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type { BrowserProfile, ExecutionResult, ExecutionTarget, ProxyProfileSettings, ProxySettingsInput, ProxyTestResult, ProxyPoolInput, ProxyPoolSummary, ProxyPoolAssignmentInput, ProxyPoolAssignmentSummary, RecordedAction, RecorderTab, RuntimeLog, WorkflowDefinition } from '@bas/workflow-core';

const api = {
  workflows: {
    save: (workflow: WorkflowDefinition): Promise<string | null> => ipcRenderer.invoke('workflow:save', workflow),
    load: (): Promise<WorkflowDefinition | null> => ipcRenderer.invoke('workflow:load')
  },
  profiles: {
    list: (): Promise<BrowserProfile[]> => ipcRenderer.invoke('profiles:list'),
    create: (name: string): Promise<BrowserProfile> => ipcRenderer.invoke('profiles:create', name),
    delete: (profileId: string): Promise<BrowserProfile[]> => ipcRenderer.invoke('profiles:delete', profileId),
    getProxy: (profileId: string): Promise<ProxyProfileSettings> => ipcRenderer.invoke('profiles:proxy:get', profileId),
    saveProxy: (profileId: string, settings: ProxySettingsInput): Promise<ProxyProfileSettings> => ipcRenderer.invoke('profiles:proxy:save', profileId, settings),
    testProxy: (profileId: string, settings: ProxySettingsInput): Promise<ProxyTestResult> => ipcRenderer.invoke('profiles:proxy:test', profileId, settings)
  },
  proxyPools: {
    list: (): Promise<ProxyPoolSummary[]> => ipcRenderer.invoke('proxy-pools:list'),
    save: (input: ProxyPoolInput): Promise<ProxyPoolSummary> => ipcRenderer.invoke('proxy-pools:save', input),
    delete: (poolId: string): Promise<void> => ipcRenderer.invoke('proxy-pools:delete', poolId),
    getAssignment: (profileId: string): Promise<ProxyPoolAssignmentSummary | null> => ipcRenderer.invoke('proxy-pools:assignment:get', profileId),
    assign: (profileId: string, input: ProxyPoolAssignmentInput | null): Promise<ProxyPoolAssignmentSummary | null> => ipcRenderer.invoke('proxy-pools:assignment:set', profileId, input),
    rotate: (profileId: string): Promise<ProxyPoolAssignmentSummary> => ipcRenderer.invoke('proxy-pools:rotate', profileId),
    checkHealth: (poolId: string): Promise<ProxyPoolSummary> => ipcRenderer.invoke('proxy-pools:health-check', poolId)
  },
  recorder: {
    start: (profileId: string): Promise<{ profileId: string }> => ipcRenderer.invoke('recorder:start', profileId),
    stop: (): Promise<RecordedAction[]> => ipcRenderer.invoke('recorder:stop'),
    pickSelector: (): Promise<void> => ipcRenderer.invoke('recorder:pick-selector'),
    tabs: (): Promise<RecorderTab[]> => ipcRenderer.invoke('recorder:tabs'),
    newTab: (): Promise<RecorderTab[]> => ipcRenderer.invoke('recorder:new-tab'),
    activateTab: (tabId: string): Promise<RecorderTab[]> => ipcRenderer.invoke('recorder:activate-tab', tabId),
    closeTab: (tabId: string): Promise<RecorderTab[]> => ipcRenderer.invoke('recorder:close-tab', tabId),
    onTabs: (callback: (tabs: RecorderTab[]) => void): (() => void) => {
      const listener = (_event: IpcRendererEvent, tabs: RecorderTab[]) => callback(tabs);
      ipcRenderer.on('recorder:tabs', listener);
      return () => ipcRenderer.removeListener('recorder:tabs', listener);
    },
    onSelector: (callback: (selector: string) => void): (() => void) => {
      const listener = (_event: IpcRendererEvent, selector: string) => callback(selector);
      ipcRenderer.on('recorder:selector', listener);
      return () => ipcRenderer.removeListener('recorder:selector', listener);
    },
    onAction: (callback: (action: RecordedAction) => void): (() => void) => {
      const listener = (_event: IpcRendererEvent, action: RecordedAction) => callback(action);
      ipcRenderer.on('recorder:action', listener);
      return () => ipcRenderer.removeListener('recorder:action', listener);
    }
  },
  automation: {
    run: (workflow: WorkflowDefinition, target: ExecutionTarget = 'local', profileId = 'default'): Promise<ExecutionResult> =>
      ipcRenderer.invoke('automation:run', workflow, target, profileId),
    onLog: (callback: (entry: RuntimeLog) => void): (() => void) => {
      const listener = (_event: IpcRendererEvent, entry: RuntimeLog) => callback(entry);
      ipcRenderer.on('automation:log', listener);
      return () => ipcRenderer.removeListener('automation:log', listener);
    }
  }
};
contextBridge.exposeInMainWorld('bas', api);

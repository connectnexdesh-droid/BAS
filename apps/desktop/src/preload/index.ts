import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type { ExecutionResult, ExecutionState, ExecutionStateEvent, ExecutionTarget, RecordedAction, RecorderTab, RuntimeLog, WorkflowDefinition } from '@bas/workflow-core';

const api = {
  files: {
    pickUploadFile: (): Promise<string | null> => ipcRenderer.invoke('files:pick-upload'),
    pickDownloadPath: (suggestedName: string): Promise<string | null> => ipcRenderer.invoke('files:pick-download', suggestedName)
  },
  workflows: {
    save: (workflow: WorkflowDefinition): Promise<string | null> => ipcRenderer.invoke('workflow:save', workflow),
    load: (): Promise<WorkflowDefinition | null> => ipcRenderer.invoke('workflow:load')
  },
  recorder: {
    start: (): Promise<{ started: boolean }> => ipcRenderer.invoke('recorder:start'),
    stop: (): Promise<RecordedAction[]> => ipcRenderer.invoke('recorder:stop'),
    pickSelector: (frameSelectorChain = ''): Promise<void> => ipcRenderer.invoke('recorder:pick-selector', frameSelectorChain),
    tabs: (): Promise<RecorderTab[]> => ipcRenderer.invoke('recorder:tabs'),
    newTab: (): Promise<RecorderTab[]> => ipcRenderer.invoke('recorder:new-tab'),
    activateTab: (tabId: string): Promise<RecorderTab[]> => ipcRenderer.invoke('recorder:activate-tab', tabId),
    closeTab: (tabId: string): Promise<RecorderTab[]> => ipcRenderer.invoke('recorder:close-tab', tabId),
    onTabs: (callback: (tabs: RecorderTab[]) => void): (() => void) => {
      const listener = (_event: IpcRendererEvent, tabs: RecorderTab[]) => callback(tabs);
      ipcRenderer.on('recorder:tabs', listener);
      return () => ipcRenderer.removeListener('recorder:tabs', listener);
    },
    onSelector: (callback: (selection: { selector: string; frameSelector: string }) => void): (() => void) => {
      const listener = (_event: IpcRendererEvent, selection: { selector: string; frameSelector: string }) => callback(selection);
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
    start: (workflow: WorkflowDefinition, target: ExecutionTarget = 'local', startAtNodeId?: string, endAtNodeId?: string): Promise<{ runId: string }> =>
      ipcRenderer.invoke('automation:start', workflow, target, startAtNodeId, endAtNodeId),
    pause: (runId: string): Promise<ExecutionState> => ipcRenderer.invoke('automation:pause', runId),
    resume: (runId: string): Promise<ExecutionState> => ipcRenderer.invoke('automation:resume', runId),
    step: (runId: string): Promise<ExecutionState> => ipcRenderer.invoke('automation:step', runId),
    stop: (runId: string): Promise<ExecutionState> => ipcRenderer.invoke('automation:stop', runId),
    onState: (callback: (event: ExecutionStateEvent) => void): (() => void) => {
      const listener = (_event: IpcRendererEvent, event: ExecutionStateEvent) => callback(event);
      ipcRenderer.on('automation:state', listener);
      return () => ipcRenderer.removeListener('automation:state', listener);
    },
    onResult: (callback: (result: ExecutionResult) => void): (() => void) => {
      const listener = (_event: IpcRendererEvent, result: ExecutionResult) => callback(result);
      ipcRenderer.on('automation:result', listener);
      return () => ipcRenderer.removeListener('automation:result', listener);
    },
    onLog: (callback: (entry: RuntimeLog) => void): (() => void) => {
      const listener = (_event: IpcRendererEvent, entry: RuntimeLog) => callback(entry);
      ipcRenderer.on('automation:log', listener);
      return () => ipcRenderer.removeListener('automation:log', listener);
    }
  }
};
contextBridge.exposeInMainWorld('bas', api);

import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type { BrowserProfile, ExecutionResult, ExecutionTarget, RuntimeLog, WorkflowDefinition } from '@bas/workflow-core';

const api = {
  workflows: {
    save: (workflow: WorkflowDefinition): Promise<string | null> => ipcRenderer.invoke('workflow:save', workflow),
    load: (): Promise<WorkflowDefinition | null> => ipcRenderer.invoke('workflow:load')
  },
  profiles: {
    list: (): Promise<BrowserProfile[]> => ipcRenderer.invoke('profiles:list'),
    create: (name: string): Promise<BrowserProfile> => ipcRenderer.invoke('profiles:create', name),
    delete: (profileId: string): Promise<BrowserProfile[]> => ipcRenderer.invoke('profiles:delete', profileId)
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

import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type { ExecutionResult, ExecutionTarget, RuntimeLog, WorkflowDefinition } from '@bas/workflow-core';

const api = {
  workflows: {
    save: (workflow: WorkflowDefinition): Promise<string | null> => ipcRenderer.invoke('workflow:save', workflow),
    load: (): Promise<WorkflowDefinition | null> => ipcRenderer.invoke('workflow:load')
  },
  automation: {
    run: (workflow: WorkflowDefinition, target: ExecutionTarget = 'local'): Promise<ExecutionResult> =>
      ipcRenderer.invoke('automation:run', workflow, target),
    onLog: (callback: (entry: RuntimeLog) => void): (() => void) => {
      const listener = (_event: IpcRendererEvent, entry: RuntimeLog) => callback(entry);
      ipcRenderer.on('automation:log', listener);
      return () => ipcRenderer.removeListener('automation:log', listener);
    }
  }
};
contextBridge.exposeInMainWorld('bas', api);

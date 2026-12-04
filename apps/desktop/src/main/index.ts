import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deserializeWorkflow, validateWorkflow } from '@bas/workflow-core';
import type { ExecutionTarget, WorkflowDefinition } from '@bas/workflow-core';
import { WorkflowRunner } from '@bas/browser-engine';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
let mainWindow: BrowserWindow | null = null;

function safeName(value: string): string {
  return Array.from(value).map((char) => '<>:"/\\|?*'.includes(char) || char.charCodeAt(0) < 32 ? '-' : char).join('').trim().slice(0, 80) || 'workflow';
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1100, minHeight: 700,
    backgroundColor: '#0b1020', title: 'BAS Studio',
    webPreferences: {
      preload: path.join(currentDir, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  if (process.env.ELECTRON_RENDERER_URL) {
    void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    void mainWindow.loadFile(path.join(currentDir, '../renderer/index.html'));
  }
  mainWindow.on('closed', () => { mainWindow = null; });
}

function registerIpc(): void {
  ipcMain.handle('workflow:save', async (_event, workflow: WorkflowDefinition) => {
    validateWorkflow(workflow);
    const choice = await dialog.showSaveDialog(mainWindow ?? undefined, {
      title: 'Save BAS workflow',
      defaultPath: safeName(workflow.name) + '.bas.json',
      filters: [{ name: 'BAS Workflow', extensions: ['json'] }]
    });
    if (choice.canceled || !choice.filePath) return null;
    await fs.writeFile(choice.filePath, JSON.stringify(workflow, null, 2), 'utf8');
    return choice.filePath;
  });

  ipcMain.handle('workflow:load', async () => {
    const choice = await dialog.showOpenDialog(mainWindow ?? undefined, {
      title: 'Open BAS workflow',
      properties: ['openFile'],
      filters: [{ name: 'BAS Workflow', extensions: ['json'] }]
    });
    if (choice.canceled || !choice.filePaths[0]) return null;
    return deserializeWorkflow(await fs.readFile(choice.filePaths[0], 'utf8'));
  });

  ipcMain.handle('automation:run', async (event, workflow: WorkflowDefinition, target: ExecutionTarget = 'local') => {
    validateWorkflow(workflow);
    const runner = new WorkflowRunner(path.join(app.getPath('pictures'), 'BAS Studio'));
    return runner.run(workflow, target, (entry) => {
      if (!event.sender.isDestroyed()) event.sender.send('automation:log', entry);
    });
  });
}

app.whenReady().then(() => {
  registerIpc();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

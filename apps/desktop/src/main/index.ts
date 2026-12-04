import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deserializeWorkflow, validateWorkflow } from '@bas/workflow-core';
import type { BrowserProfile, ExecutionTarget, WorkflowDefinition } from '@bas/workflow-core';
import { WorkflowRunner } from '@bas/browser-engine';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
let mainWindow: BrowserWindow | null = null;
const activeProfileRuns = new Set<string>();
let profileMutationQueue: Promise<void> = Promise.resolve();

function getProfileRoot(): string {
  return path.join(app.getPath('userData'), 'browser-profiles');
}
function getProfileDirectory(profileId: string): string {
  return path.join(getProfileRoot(), profileId);
}
function getProfileIndexPath(): string {
  return path.join(getProfileRoot(), 'profiles.json');
}
function isValidProfileId(value: string): boolean {
  return value === 'default' || /^profile-[0-9a-f-]{36}$/.test(value);
}
function isBrowserProfile(value: unknown): value is BrowserProfile {
  if (!value || typeof value !== 'object') return false;
  const profile = value as Partial<BrowserProfile>;
  return typeof profile.id === 'string' && isValidProfileId(profile.id)
    && typeof profile.name === 'string' && profile.name.trim().length > 0
    && typeof profile.createdAt === 'string'
    && (profile.lastUsedAt === undefined || typeof profile.lastUsedAt === 'string');
}
function withProfileMutation<T>(operation: () => Promise<T>): Promise<T> {
  const result = profileMutationQueue.then(operation, operation);
  profileMutationQueue = result.then(() => undefined, () => undefined);
  return result;
}
async function writeProfileRegistry(profiles: BrowserProfile[]): Promise<void> {
  const root = getProfileRoot();
  await fs.mkdir(root, { recursive: true });
  const temporaryPath = getProfileIndexPath() + '.' + randomUUID() + '.tmp';
  await fs.writeFile(temporaryPath, JSON.stringify(profiles, null, 2), { encoding: 'utf8', flag: 'wx' });
  await fs.rename(temporaryPath, getProfileIndexPath());
}
async function readProfileRegistry(): Promise<BrowserProfile[]> {
  const root = getProfileRoot();
  await fs.mkdir(root, { recursive: true });
  let profiles: BrowserProfile[];
  try {
    const parsed: unknown = JSON.parse(await fs.readFile(getProfileIndexPath(), 'utf8'));
    if (!Array.isArray(parsed) || !parsed.every(isBrowserProfile)) {
      throw new Error('The BAS browser profile registry is invalid. It was not overwritten.');
    }
    profiles = parsed;
    if (new Set(profiles.map((profile) => profile.id)).size !== profiles.length) {
      throw new Error('The BAS browser profile registry contains duplicate IDs.');
    }
    if (new Set(profiles.map((profile) => profile.name.trim().toLowerCase())).size !== profiles.length) {
      throw new Error('The BAS browser profile registry contains duplicate names.');
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    profiles = [{ id: 'default', name: 'Default', createdAt: new Date().toISOString() }];
    await writeProfileRegistry(profiles);
  }

  if (!profiles.some((profile) => profile.id === 'default')) {
    if (profiles.some((profile) => profile.name.toLowerCase() === 'default')) {
      throw new Error('A profile named Default exists but does not use the reserved default ID. Rename it before continuing.');
    }
    profiles = [{ id: 'default', name: 'Default', createdAt: new Date().toISOString() }, ...profiles];
    await writeProfileRegistry(profiles);
  }
  for (const profile of profiles) {
    await fs.mkdir(getProfileDirectory(profile.id), { recursive: true });
  }
  return profiles;
}
async function listBrowserProfiles(): Promise<BrowserProfile[]> {
  return readProfileRegistry();
}
async function createBrowserProfile(input: unknown): Promise<BrowserProfile> {
  const name = typeof input === 'string' ? input.trim() : '';
  if (!name) throw new Error('Enter a name for the browser profile.');
  if (name.length > 40) throw new Error('Profile names must be 40 characters or fewer.');
  if (/[\\/<>:"|?*\u0000-\u001f]/.test(name)) throw new Error('Profile names cannot contain file-system reserved characters.');

  return withProfileMutation(async () => {
    const profiles = await readProfileRegistry();
    if (profiles.some((profile) => profile.name.toLowerCase() === name.toLowerCase())) {
      throw new Error('A browser profile with this name already exists.');
    }
    const profile: BrowserProfile = {
      id: 'profile-' + randomUUID(),
      name,
      createdAt: new Date().toISOString()
    };
    await fs.mkdir(getProfileDirectory(profile.id), { recursive: true });
    try {
      await writeProfileRegistry([...profiles, profile]);
    } catch (error) {
      await fs.rm(getProfileDirectory(profile.id), { recursive: true, force: true }).catch(() => undefined);
      throw error;
    }
    return profile;
  });
}
async function deleteBrowserProfile(input: unknown): Promise<BrowserProfile[]> {
  const profileId = typeof input === 'string' ? input : '';
  if (!isValidProfileId(profileId)) throw new Error('Invalid browser profile ID.');
  if (profileId === 'default') throw new Error('The Default profile cannot be deleted.');

  return withProfileMutation(async () => {
    if (activeProfileRuns.has(profileId)) throw new Error('This profile is running a workflow. Stop the run before deleting it.');
    const profiles = await readProfileRegistry();
    if (!profiles.some((profile) => profile.id === profileId)) throw new Error('Browser profile not found.');
    const updated = profiles.filter((profile) => profile.id !== profileId);
    await writeProfileRegistry(updated);
    await fs.rm(getProfileDirectory(profileId), { recursive: true, force: true });
    return updated;
  });
}
async function reserveProfileForRun(profileId: string): Promise<string> {
  return withProfileMutation(async () => {
    const profiles = await readProfileRegistry();
    const profile = profiles.find((item) => item.id === profileId);
    if (!profile) throw new Error('Browser profile not found. Refresh the profile list and try again.');
    if (activeProfileRuns.has(profileId)) {
      throw new Error('This browser profile is already running another workflow. Choose another profile or wait for the current run to finish.');
    }
    activeProfileRuns.add(profileId);
    const updated = profiles.map((item) => item.id === profileId ? { ...item, lastUsedAt: new Date().toISOString() } : item);
    try {
      await writeProfileRegistry(updated);
    } catch (error) {
      activeProfileRuns.delete(profileId);
      throw error;
    }
    return getProfileDirectory(profile.id);
  });
}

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
    const choice = await dialog.showSaveDialog({
      title: 'Save BAS workflow',
      defaultPath: safeName(workflow.name) + '.bas.json',
      filters: [{ name: 'BAS Workflow', extensions: ['json'] }]
    });
    if (choice.canceled || !choice.filePath) return null;
    await fs.writeFile(choice.filePath, JSON.stringify(workflow, null, 2), 'utf8');
    return choice.filePath;
  });

  ipcMain.handle('workflow:load', async () => {
    const choice = await dialog.showOpenDialog({
      title: 'Open BAS workflow',
      properties: ['openFile'],
      filters: [{ name: 'BAS Workflow', extensions: ['json'] }]
    });
    if (choice.canceled || !choice.filePaths[0]) return null;
    return deserializeWorkflow(await fs.readFile(choice.filePaths[0], 'utf8'));
  });

  ipcMain.handle('profiles:list', async () => listBrowserProfiles());
  ipcMain.handle('profiles:create', async (_event, name: unknown) => createBrowserProfile(name));
  ipcMain.handle('profiles:delete', async (_event, profileId: unknown) => deleteBrowserProfile(profileId));

  ipcMain.handle('automation:run', async (event, workflow: WorkflowDefinition, target: ExecutionTarget = 'local', profileId: string = 'default') => {
    validateWorkflow(workflow);
    if (target !== 'local' && target !== 'cloud') throw new Error('Unsupported execution target.');

    let selectedProfileId: string | undefined;
    let profileDirectory = getProfileDirectory('default');
    if (target === 'local') {
      const requestedId = typeof profileId === 'string' ? profileId : 'default';
      profileDirectory = await reserveProfileForRun(requestedId);
      selectedProfileId = requestedId;
    }

    try {
      const runner = new WorkflowRunner(path.join(app.getPath('pictures'), 'BAS Studio'), profileDirectory);
      return await runner.run(workflow, target, (entry) => {
        if (!event.sender.isDestroyed()) event.sender.send('automation:log', entry);
      });
    } finally {
      if (selectedProfileId) activeProfileRuns.delete(selectedProfileId);
    }
  });
}

app.whenReady().then(async () => {
  registerIpc();
  await readProfileRegistry();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import { chromium, type BrowserContext, type Page } from 'playwright';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deserializeWorkflow, validateWorkflow } from '@bas/workflow-core';
import type { BrowserProfile, ExecutionTarget, RecordedAction, WorkflowDefinition } from '@bas/workflow-core';
import { WorkflowRunner } from '@bas/browser-engine';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
let mainWindow: BrowserWindow | null = null;
const activeProfileRuns = new Set<string>();
let profileMutationQueue: Promise<void> = Promise.resolve();

interface RecorderSession {
  profileId: string;
  context: BrowserContext;
  actions: RecordedAction[];
  send: (action: RecordedAction) => void;
  attachedPages: WeakSet<Page>;
  lastInteractionAt: number;
  sendSelector: (selector: string) => void;
}
let activeRecorder: RecorderSession | null = null;

const recorderInitScript = String.raw`
(() => {
  if (window.top !== window) return;
  const send = (action, config) => {
    try {
      if (typeof window.__basRecord === 'function') void window.__basRecord({ action, config });
    } catch {}
  };
  const selectorFor = (element) => {
    if (element.id) {
      const idSelector = '#' + CSS.escape(element.id);
      try {
        if (document.querySelectorAll(idSelector).length === 1) return idSelector;
      } catch {}
    }
    const tag = element.tagName.toLowerCase();
    for (const attribute of ['data-testid', 'name', 'aria-label']) {
      const value = element.getAttribute(attribute);
      if (!value) continue;
      const escaped = value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
      const candidate = tag + '[' + attribute + '="' + escaped + '"]';
      try {
        if (document.querySelectorAll(candidate).length === 1) return candidate;
      } catch {}
    }
    const parts = [];
    let current = element;
    while (current && current.nodeType === 1 && parts.length < 8) {
      let part = current.tagName.toLowerCase();
      const parent = current.parentElement;
      if (parent) {
        const siblings = Array.from(parent.children).filter((child) => child.tagName === current.tagName);
        if (siblings.length > 1) part += ':nth-of-type(' + (siblings.indexOf(current) + 1) + ')';
      }
      parts.unshift(part);
      const candidate = parts.join(' > ');
      try {
        if (document.querySelectorAll(candidate).length === 1) return candidate;
      } catch {}
      current = parent;
    }
    return parts.join(' > ');
  };
  window.__basGetSelector = selectorFor;
  document.addEventListener('click', (event) => {
    if (window.__basPickingSelector) return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    const element = target.closest('button, a, label, [role="button"], input[type="button"], input[type="submit"], input[type="checkbox"], input[type="radio"]');
    if (!element) return;
    if (element instanceof HTMLInputElement && ['password', 'hidden', 'file'].includes(element.type)) return;
    send('click', { selector: selectorFor(element) });
  }, true);
  document.addEventListener('change', (event) => {
    if (window.__basPickingSelector) return;
    const target = event.target;
    if (target instanceof HTMLSelectElement) {
      if (target.multiple) return;
      send('selectOption', { selector: selectorFor(target), value: target.value });
      return;
    }
    if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) return;
    if (target instanceof HTMLInputElement) {
      if (['password', 'hidden', 'file', 'checkbox', 'radio', 'button', 'submit', 'reset'].includes(target.type)) return;
      const autocomplete = (target.autocomplete || '').toLowerCase();
      if (autocomplete.includes('password') || autocomplete === 'one-time-code') return;
    }
    send('typeText', { selector: selectorFor(target), text: target.value });
  }, true);
})();
`;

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
      throw new Error('This browser profile is already in use by another workflow or recorder. Choose another profile or wait for it to finish.');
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

function normalizeRecordedAction(input: unknown): RecordedAction | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const candidate = input as Record<string, unknown>;
  if (!candidate.config || typeof candidate.config !== 'object' || Array.isArray(candidate.config)) return null;
  const config = candidate.config as Record<string, unknown>;

  if (candidate.action === 'openUrl') {
    if (typeof config.url !== 'string' || config.url.length > 2048) return null;
    try {
      const url = new URL(config.url);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
      return { action: 'openUrl', label: 'Open URL', config: { url: url.toString() } };
    } catch {
      return null;
    }
  }

  const selector = typeof config.selector === 'string' ? config.selector.trim() : '';
  if (!selector || selector.length > 500) return null;
  if (candidate.action === 'click') {
    return { action: 'click', label: 'Click Element', config: { selector } };
  }
  if (candidate.action === 'typeText') {
    if (typeof config.text !== 'string' || config.text.length > 10000) return null;
    return { action: 'typeText', label: 'Type Text', config: { selector, text: config.text } };
  }
  if (candidate.action === 'selectOption') {
    if (typeof config.value !== 'string' || config.value.length > 500) return null;
    return { action: 'selectOption', label: 'Select Option', config: { selector, value: config.value } };
  }
  return null;
}

function emitRecordedAction(session: RecorderSession, action: RecordedAction): void {
  session.actions.push(action);
  session.send(action);
}

function attachRecorderPage(session: RecorderSession, page: Page): void {
  if (session.attachedPages.has(page)) return;
  session.attachedPages.add(page);
  page.on('framenavigated', (frame) => {
    if (frame !== page.mainFrame()) return;
    const url = frame.url();
    if (!url.startsWith('http://') && !url.startsWith('https://')) return;
    if (Date.now() - session.lastInteractionAt < 1600) {
      session.lastInteractionAt = 0;
      return;
    }
    const action = normalizeRecordedAction({ action: 'openUrl', config: { url } });
    if (action) emitRecordedAction(session, action);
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

  ipcMain.handle('recorder:start', async (event, profileId: unknown) => {
    if (activeRecorder) throw new Error('Stop the current browser recording before starting another.');
    const requestedProfileId = typeof profileId === 'string' ? profileId : 'default';
    const profileDirectory = await reserveProfileForRun(requestedProfileId);
    let context: BrowserContext | undefined;
    try {
      context = await chromium.launchPersistentContext(profileDirectory, {
        headless: false,
        acceptDownloads: true
      });
      const session: RecorderSession = {
        profileId: requestedProfileId,
        context,
        actions: [],
        send: (action) => {
          if (!event.sender.isDestroyed()) event.sender.send('recorder:action', action);
        },
        sendSelector: (selector) => {
          if (!event.sender.isDestroyed()) event.sender.send('recorder:selector', selector);
        },
        attachedPages: new WeakSet<Page>(),
        lastInteractionAt: 0
      };
      activeRecorder = session;
      await context.exposeBinding('__basRecord', (_source, input: unknown) => {
        if (activeRecorder !== session) return;
        const action = normalizeRecordedAction(input);
        if (!action) return;
        session.lastInteractionAt = Date.now();
        emitRecordedAction(session, action);
      });
      await context.exposeBinding('__basPickSelector', (_source, selector: unknown) => {
        if (activeRecorder !== session || typeof selector !== 'string' || selector.length > 500) return;
        session.sendSelector(selector);
      });
      await context.addInitScript(recorderInitScript);
      context.on('page', (page) => attachRecorderPage(session, page));
      const pages = context.pages();
      if (pages.length === 0) {
        attachRecorderPage(session, await context.newPage());
      } else {
        pages.forEach((page) => attachRecorderPage(session, page));
      }
      return { profileId: requestedProfileId };
    } catch (error) {
      activeRecorder = null;
      if (context) await context.close().catch(() => undefined);
      activeProfileRuns.delete(requestedProfileId);
      throw error;
    }
  });

  ipcMain.handle('recorder:stop', async () => {
    const session = activeRecorder;
    if (!session) return [];
    activeRecorder = null;
    try {
      await session.context.close().catch(() => undefined);
      return [...session.actions];
    } finally {
      activeProfileRuns.delete(session.profileId);
    }
  });

  ipcMain.handle('recorder:pick-selector', async () => {
    const session = activeRecorder;
    if (!session) throw new Error('Start browser recording before using the selector picker.');
    const page = session.context.pages()[0];
    if (!page) throw new Error('The recording browser has no active page.');
    await page.bringToFront();
    await page.evaluate(() => {
      const pickerWindow = window as Window & {
        __basGetSelector?: (element: Element) => string;
        __basPickSelector?: (selector: string) => void;
        __basPickingSelector?: boolean;
        __basPickerCleanup?: () => void;
      };
      pickerWindow.__basPickerCleanup?.();
      pickerWindow.__basPickingSelector = true;

      const overlay = document.createElement('div');
      overlay.style.cssText = 'position:fixed;z-index:2147483646;pointer-events:none;border:2px solid #4388ff;background:rgba(67,136,255,.13);border-radius:3px;left:0;top:0;width:0;height:0;';
      const hint = document.createElement('div');
      hint.textContent = 'Click to select · Esc to cancel';
      hint.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;padding:6px 9px;border-radius:5px;background:#14233a;color:#fff;border:1px solid #6b9df0;font:12px Segoe UI,Arial,sans-serif;box-shadow:0 3px 12px #0005;';
      document.documentElement.append(overlay, hint);

      const cleanup = () => {
        document.removeEventListener('mousemove', onMove, true);
        document.removeEventListener('click', onClick, true);
        document.removeEventListener('keydown', onKeyDown, true);
        overlay.remove();
        hint.remove();
        pickerWindow.__basPickingSelector = false;
        delete pickerWindow.__basPickerCleanup;
      };
      const onMove = (event: MouseEvent) => {
        const target = event.target;
        if (!(target instanceof Element)) return;
        const rect = target.getBoundingClientRect();
        overlay.style.left = rect.left + 'px';
        overlay.style.top = rect.top + 'px';
        overlay.style.width = rect.width + 'px';
        overlay.style.height = rect.height + 'px';
        hint.style.left = Math.max(8, Math.min(window.innerWidth - 230, rect.left)) + 'px';
        hint.style.top = Math.max(8, rect.top - 32) + 'px';
      };
      const onClick = (event: MouseEvent) => {
        const target = event.target;
        if (!(target instanceof Element)) return;
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        const selector = pickerWindow.__basGetSelector?.(target);
        cleanup();
        if (selector) pickerWindow.__basPickSelector?.(selector);
      };
      const onKeyDown = (event: KeyboardEvent) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        cleanup();
      };

      pickerWindow.__basPickerCleanup = cleanup;
      document.addEventListener('mousemove', onMove, true);
      document.addEventListener('click', onClick, true);
      document.addEventListener('keydown', onKeyDown, true);
    });
  });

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
app.on('before-quit', () => {
  const session = activeRecorder;
  activeRecorder = null;
  if (session) {
    void session.context.close().finally(() => activeProfileRuns.delete(session.profileId));
  }
});
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

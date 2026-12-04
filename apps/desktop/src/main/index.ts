import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deserializeWorkflow, validateWorkflow } from '@bas/workflow-core';
import type { ExecutionResult, ExecutionStateEvent, ExecutionTarget, RecordedAction, RecorderTab, WorkflowDefinition } from '@bas/workflow-core';
import { ExecutionControl, WorkflowRunner } from '@bas/browser-engine';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
let mainWindow: BrowserWindow | null = null;

interface RecorderSession {
  browser: Browser;
  context: BrowserContext;
  actions: RecordedAction[];
  send: (action: RecordedAction) => void;
  attachedPages: WeakSet<Page>;
  lastInteractionAt: number;
  sendSelector: (selection: { selector: string; frameSelector: string }) => void;
  sendTabs: (tabs: RecorderTab[]) => void;
  tabIds: Map<Page, string>;
  tabNames: Map<Page, string>;
  activeTabId: string | null;
  nextTabNumber: number;
}
let activeRecorder: RecorderSession | null = null;
const activeExecutions = new Map<string, { control: ExecutionControl; senderId: number }>();

function parseFrameSelectorChain(input: unknown): string[] {
  if (input === undefined || input === null || (typeof input === 'string' && input.trim() === '')) return [];
  if (typeof input !== 'string' || input.length > 512) {
    throw new Error('Frame selector chain must be text up to 512 characters.');
  }
  const selectors = input.split('||').map((item) => item.trim());
  if (selectors.length > 8 || selectors.some((item) => item.length === 0)) {
    throw new Error('Frame selector chain must contain 1 to 8 non-empty CSS selectors separated by ||.');
  }
  return selectors;
}

function startSelectorPicker(frameSelectorChain: string): void {
  const pickerWindow = window as Window & {
    __basPickSelector?: (selector: string, frameSelector: string) => void;
    __basPickingSelector?: boolean;
    __basPickerCleanup?: () => void;
  };
  pickerWindow.__basPickerCleanup?.();
  pickerWindow.__basPickingSelector = true;

  const selectorFor = (element: Element): string => {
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
    const parts: string[] = [];
    let currentElement: Element | null = element;
    while (currentElement && parts.length < 8) {
      const elementAtLevel: Element = currentElement;
      let part = elementAtLevel.tagName.toLowerCase();
      const parentElement: Element | null = elementAtLevel.parentElement;
      if (parentElement) {
        const children: Element[] = Array.from(parentElement.children) as Element[];
        const sameTagSiblings: Element[] = children.filter(
          (child: Element) => child.tagName === elementAtLevel.tagName
        );
        if (sameTagSiblings.length > 1) {
          part += ':nth-of-type(' + (sameTagSiblings.indexOf(elementAtLevel) + 1) + ')';
        }
      }
      parts.unshift(part);
      const candidate = parts.join(' > ');
      try {
        if (document.querySelectorAll(candidate).length === 1) return candidate;
      } catch {}
      currentElement = parentElement;
    }
    return parts.join(' > ');
  };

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
    const selector = selectorFor(target);
    cleanup();
    if (selector) pickerWindow.__basPickSelector?.(selector, frameSelectorChain);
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
}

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
  const reportTabFocus = () => {
    if (document.visibilityState !== 'visible') return;
    try {
      if (typeof window.__basTabFocused === 'function') void window.__basTabFocused();
    } catch {}
  };
  window.addEventListener('focus', reportTabFocus);
  document.addEventListener('visibilitychange', reportTabFocus);
  reportTabFocus();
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

function normalizeRecordedAction(input: unknown): RecordedAction | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const candidate = input as Record<string, unknown>;
  if (!candidate.config || typeof candidate.config !== 'object' || Array.isArray(candidate.config)) return null;
  const config = candidate.config as Record<string, unknown>;

  if (candidate.action === 'newTab') {
    const tabName = typeof config.tabName === 'string' ? config.tabName.trim() : '';
    if (!/^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/.test(tabName)) return null;
    const urlValue = typeof config.url === 'string' ? config.url.trim() : '';
    if (urlValue.length > 2048) return null;
    if (urlValue) {
      try {
        const url = new URL(urlValue);
        if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
        return { action: 'newTab', label: 'New Tab', config: { tabName, url: url.toString() } };
      } catch {
        return null;
      }
    }
    return { action: 'newTab', label: 'New Tab', config: { tabName } };
  }
  if (candidate.action === 'switchTab' || candidate.action === 'closeTab') {
    const tabName = typeof config.tabName === 'string' ? config.tabName.trim() : '';
    if (!/^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/.test(tabName)) return null;
    return candidate.action === 'switchTab'
      ? { action: 'switchTab', label: 'Switch Tab', config: { tabName } }
      : { action: 'closeTab', label: 'Close Tab', config: { tabName } };
  }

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

async function publishRecorderTabs(session: RecorderSession): Promise<RecorderTab[]> {
  const pages = session.context.pages();
  if (!pages.some((page) => session.tabIds.get(page) === session.activeTabId)) {
    session.activeTabId = pages.length ? session.tabIds.get(pages[0]) ?? null : null;
  }
  const tabs = await Promise.all(pages.map(async (page) => ({
    id: session.tabIds.get(page) ?? '',
    name: session.tabNames.get(page) ?? 'tab',
    title: await page.title().catch(() => ''),
    url: page.url(),
    active: session.tabIds.get(page) === session.activeTabId
  })));
  session.sendTabs(tabs.filter((tab) => Boolean(tab.id)));
  return tabs.filter((tab) => Boolean(tab.id));
}

function attachRecorderPage(session: RecorderSession, page: Page, recordCreation = true): void {
  if (session.attachedPages.has(page)) return;
  session.attachedPages.add(page);
  const tabId = randomUUID();
  const tabName = session.tabIds.size === 0 ? 'main' : 'tab' + session.nextTabNumber++;
  session.tabIds.set(page, tabId);
  session.tabNames.set(page, tabName);
  if (!session.activeTabId) session.activeTabId = tabId;

  if (recordCreation && activeRecorder === session && Date.now() - session.lastInteractionAt >= 1600) {
    const action = normalizeRecordedAction({ action: 'newTab', config: { tabName } });
    if (action) emitRecordedAction(session, action);
  }

  const publish = () => { void publishRecorderTabs(session); };
  page.on('domcontentloaded', publish);
  page.on('load', publish);
  page.on('framenavigated', (frame) => {
    if (frame !== page.mainFrame()) return;
    publish();
    const url = frame.url();
    if (!url.startsWith('http://') && !url.startsWith('https://')) return;
    if (Date.now() - session.lastInteractionAt < 1600) {
      session.lastInteractionAt = 0;
      return;
    }
    const action = normalizeRecordedAction({ action: 'openUrl', config: { url } });
    if (action) emitRecordedAction(session, action);
  });
  page.on('close', () => {
    if (activeRecorder === session) {
      const action = normalizeRecordedAction({ action: 'closeTab', config: { tabName } });
      if (action) emitRecordedAction(session, action);
    }
    session.tabIds.delete(page);
    session.tabNames.delete(page);
    if (session.activeTabId === tabId) {
      const nextPage = session.context.pages()[0];
      session.activeTabId = nextPage ? session.tabIds.get(nextPage) ?? null : null;
    }
    publish();
  });
  publish();
}
function safeName(value: string): string {
  return Array.from(value).map((char) => '<>:"/\\|?*'.includes(char) || char.charCodeAt(0) < 32 ? '-' : char).join('').trim().slice(0, 80) || 'workflow';
}

function requireOwnedExecution(senderId: number, runIdInput: unknown): ExecutionControl {
  const runId = typeof runIdInput === 'string' ? runIdInput : '';
  const active = activeExecutions.get(runId);
  if (!active || active.senderId !== senderId) {
    throw new Error('The requested execution was not found for this application window.');
  }
  return active.control;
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

  ipcMain.handle('files:pick-upload', async (event) => {
    const owner = BrowserWindow.fromWebContents(event.sender);
    if (!owner || owner.isDestroyed()) throw new Error('The file picker must be opened from BAS Studio.');
    const choice = await dialog.showOpenDialog(owner, {
      title: 'Choose a file to upload',
      properties: ['openFile']
    });
    return choice.canceled || !choice.filePaths[0] ? null : choice.filePaths[0];
  });

  ipcMain.handle('files:pick-download', async (event, suggestedName: unknown) => {
    const owner = BrowserWindow.fromWebContents(event.sender);
    if (!owner || owner.isDestroyed()) throw new Error('The save dialog must be opened from BAS Studio.');
    const defaultName = typeof suggestedName === 'string' && suggestedName.trim()
      ? safeName(suggestedName.trim()).slice(0, 120)
      : 'download.bin';
    const choice = await dialog.showSaveDialog(owner, {
      title: 'Save browser download',
      defaultPath: defaultName
    });
    return choice.canceled || !choice.filePath ? null : choice.filePath;
  });

  ipcMain.handle('recorder:start', async (event) => {
    if (activeRecorder) throw new Error('Stop the current browser recording before starting another.');
    let browser: Browser | undefined;
    let context: BrowserContext | undefined;
    try {
      browser = await chromium.launch({ headless: false });
      context = await browser.newContext({ acceptDownloads: true });
      const session: RecorderSession = {
        browser,
        context,
        actions: [],
        send: (action) => {
          if (!event.sender.isDestroyed()) event.sender.send('recorder:action', action);
        },
        sendSelector: (selector) => {
          if (!event.sender.isDestroyed()) event.sender.send('recorder:selector', selector);
        },
        sendTabs: (tabs) => {
          if (!event.sender.isDestroyed()) event.sender.send('recorder:tabs', tabs);
        },
        attachedPages: new WeakSet<Page>(),
        lastInteractionAt: 0,
        tabIds: new Map<Page, string>(),
        tabNames: new Map<Page, string>(),
        activeTabId: null,
        nextTabNumber: 2
      };
      activeRecorder = session;
      await context.exposeBinding('__basRecord', (_source, input: unknown) => {
        if (activeRecorder !== session) return;
        const action = normalizeRecordedAction(input);
        if (!action) return;
        session.lastInteractionAt = Date.now();
        emitRecordedAction(session, action);
      });
      await context.exposeBinding('__basPickSelector', (_source, selector: unknown, frameSelector: unknown) => {
        if (activeRecorder !== session || typeof selector !== 'string' || selector.length > 500) return;
        if (typeof frameSelector !== 'string' || frameSelector.length > 512) return;
        try {
          parseFrameSelectorChain(frameSelector);
        } catch {
          return;
        }
        session.sendSelector({ selector, frameSelector });
      });
      await context.exposeBinding('__basTabFocused', (source) => {
        if (activeRecorder !== session || !source.page) return;
        const tabId = session.tabIds.get(source.page);
        const tabName = session.tabNames.get(source.page);
        if (!tabId || !tabName) return;
        if (session.activeTabId !== tabId) {
          session.activeTabId = tabId;
          const action = normalizeRecordedAction({ action: 'switchTab', config: { tabName } });
          if (action) emitRecordedAction(session, action);
        }
        void publishRecorderTabs(session);
      });
      await context.addInitScript(recorderInitScript);
      const pages = context.pages();
      if (pages.length === 0) pages.push(await context.newPage());
      pages.forEach((page) => attachRecorderPage(session, page, false));
      await Promise.all(pages.map((page) => page.evaluate(recorderInitScript).catch(() => undefined)));
      context.on('page', (page) => attachRecorderPage(session, page, true));
      await publishRecorderTabs(session);
      return { started: true };
    } catch (error) {
      activeRecorder = null;
      if (context) await context.close().catch(() => undefined);
      if (browser) await browser.close().catch(() => undefined);
      throw error;
    }
  });

  ipcMain.handle('recorder:stop', async () => {
    const session = activeRecorder;
    if (!session) return [];
    activeRecorder = null;
    session.sendTabs([]);
    await session.context.close().catch(() => undefined);
    await session.browser.close().catch(() => undefined);
    return [...session.actions];
  });

  ipcMain.handle('recorder:tabs', async () => {
    const session = activeRecorder;
    if (!session) return [];
    return publishRecorderTabs(session);
  });

  ipcMain.handle('recorder:new-tab', async () => {
    const session = activeRecorder;
    if (!session) throw new Error('Start browser recording before opening a new tab.');
    session.lastInteractionAt = 0;
    const page = await session.context.newPage();
    const tabId = session.tabIds.get(page);
    if (!tabId) attachRecorderPage(session, page, false);
    session.activeTabId = session.tabIds.get(page) ?? null;
    await page.bringToFront();
    return publishRecorderTabs(session);
  });

  ipcMain.handle('recorder:activate-tab', async (_event, tabId: unknown) => {
    const session = activeRecorder;
    if (!session || typeof tabId !== 'string') throw new Error('A valid recording tab is required.');
    const page = session.context.pages().find((item) => session.tabIds.get(item) === tabId);
    if (!page) throw new Error('The selected browser tab is no longer open.');
    const tabName = session.tabNames.get(page);
    if (!tabName) throw new Error('The selected browser tab is not registered.');
    if (session.activeTabId !== tabId) {
      session.activeTabId = tabId;
      const action = normalizeRecordedAction({ action: 'switchTab', config: { tabName } });
      if (action) emitRecordedAction(session, action);
    }
    await page.bringToFront();
    return publishRecorderTabs(session);
  });

  ipcMain.handle('recorder:close-tab', async (_event, tabId: unknown) => {
    const session = activeRecorder;
    if (!session || typeof tabId !== 'string') throw new Error('A valid recording tab is required.');
    const pages = session.context.pages();
    if (pages.length <= 1) throw new Error('Keep at least one browser tab open while recording.');
    const page = pages.find((item) => session.tabIds.get(item) === tabId);
    if (!page) throw new Error('The selected browser tab is no longer open.');
    await page.close();
    const remaining = session.context.pages();
    if (remaining.length && !remaining.some((item) => session.tabIds.get(item) === session.activeTabId)) {
      session.activeTabId = session.tabIds.get(remaining[0]) ?? null;
      await remaining[0].bringToFront();
    }
    return publishRecorderTabs(session);
  });

  ipcMain.handle('recorder:pick-selector', async (_event, frameSelectorInput?: unknown) => {
    const session = activeRecorder;
    if (!session) throw new Error('Start browser recording before using the selector picker.');
    const page = session.context.pages().find((item) => session.tabIds.get(item) === session.activeTabId) ?? session.context.pages()[0];
    if (!page) throw new Error('The recording browser has no active page.');
    const frameSelectors = parseFrameSelectorChain(frameSelectorInput);
    await page.bringToFront();
    let targetFrame = page.mainFrame();
    for (const frameSelector of frameSelectors) {
      const frameElement = await targetFrame.locator(frameSelector).first().elementHandle({ timeout: 5_000 });
      if (!frameElement) throw new Error('Could not find iframe matching: ' + frameSelector);
      const childFrame = await frameElement.contentFrame();
      if (!childFrame) throw new Error('The selected element is not an attached iframe: ' + frameSelector);
      targetFrame = childFrame;
    }
    await targetFrame.evaluate(startSelectorPicker, frameSelectors.join(' || '));
  });

  ipcMain.handle('automation:start', async (event, workflow: WorkflowDefinition, target: ExecutionTarget = 'local', startAtNodeId?: unknown, endAtNodeId?: unknown) => {
    validateWorkflow(workflow);
    if (target !== 'local' && target !== 'cloud') throw new Error('Unsupported execution target.');
    if (startAtNodeId !== undefined && (typeof startAtNodeId !== 'string' || !workflow.nodes.some((node) => node.id === startAtNodeId))) {
      throw new Error('The selected start action does not exist in this workflow.');
    }
    if (endAtNodeId !== undefined && (typeof endAtNodeId !== 'string' || !workflow.nodes.some((node) => node.id === endAtNodeId))) {
      throw new Error('The selected end action does not exist in this workflow.');
    }

    const control = new ExecutionControl();
    const sender = event.sender;
    activeExecutions.set(control.runId, { control, senderId: sender.id });
    control.onState((state) => {
      const update: ExecutionStateEvent = { runId: control.runId, state };
      try {
        if (!sender.isDestroyed()) sender.send('automation:state', update);
      } catch {
        control.stop();
      }
    });

    const onSenderDestroyed = () => {
      control.stop();
      activeExecutions.delete(control.runId);
    };
    sender.once('destroyed', onSenderDestroyed);

    const runner = new WorkflowRunner(path.join(app.getPath('pictures'), 'BAS Studio'));
    const startedAt = new Date().toISOString();
    void runner.run(workflow, target, (entry) => {
      try {
        if (!sender.isDestroyed()) sender.send('automation:log', entry);
      } catch {
        control.stop();
      }
    }, control, typeof startAtNodeId === 'string' ? startAtNodeId : undefined, typeof endAtNodeId === 'string' ? endAtNodeId : undefined).then((result) => {
      const active = activeExecutions.get(control.runId);
      if (active?.control === control) activeExecutions.delete(control.runId);
      sender.removeListener('destroyed', onSenderDestroyed);
      try {
        if (!sender.isDestroyed()) sender.send('automation:result', result);
      } catch {
        // The renderer may have closed while the run was finishing.
      }
    }).catch((error) => {
      control.fail();
      activeExecutions.delete(control.runId);
      sender.removeListener('destroyed', onSenderDestroyed);
      const result: ExecutionResult = {
        runId: control.runId,
        status: control.state === 'cancelled' ? 'cancelled' : 'failed',
        startedAt,
        finishedAt: new Date().toISOString(),
        executedNodes: control.executedNodes,
        failedNodes: control.failedNodes,
        screenshotPaths: [],
        ...(control.state === 'cancelled' ? {} : { error: error instanceof Error ? error.message : String(error) })
      };
      try {
        if (!sender.isDestroyed()) sender.send('automation:result', result);
      } catch {
        // The renderer may have closed while the run was finishing.
      }
    });

    return { runId: control.runId };
  });

  ipcMain.handle('automation:pause', async (event, runId: unknown) => {
    const control = requireOwnedExecution(event.sender.id, runId);
    control.pause();
    return control.state;
  });

  ipcMain.handle('automation:resume', async (event, runId: unknown) => {
    const control = requireOwnedExecution(event.sender.id, runId);
    control.resume();
    return control.state;
  });

  ipcMain.handle('automation:step', async (event, runId: unknown) => {
    const control = requireOwnedExecution(event.sender.id, runId);
    control.step();
    return control.state;
  });

  ipcMain.handle('automation:stop', async (event, runId: unknown) => {
    const control = requireOwnedExecution(event.sender.id, runId);
    control.stop();
    return control.state;
  });
}

app.whenReady().then(() => {
  registerIpc();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});
app.on('before-quit', () => {
  for (const { control } of activeExecutions.values()) control.stop();
  activeExecutions.clear();
  const session = activeRecorder;
  activeRecorder = null;
  if (session) {
    void session.context.close().finally(() => session.browser.close().catch(() => undefined));
  }
});
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

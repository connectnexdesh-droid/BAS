import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  ACTION_RETRY_MAX, ACTION_TIMEOUT_DEFAULT_MS, RETRYABLE_ACTIONS, TIMED_ACTIONS, createId
} from '@bas/workflow-core';
import type { RuntimeLog, WorkflowNodeDefinition } from '@bas/workflow-core';
import type { LogEmitter, ProxyLaunchOptions, RuntimeAdapter } from './types';
import { ExecutionCancelledError } from './execution-control';
import type { ExecutionControl } from './execution-control';

function emitLog(emit: LogEmitter, level: RuntimeLog['level'], message: string, nodeId?: string): void {
  emit({ id: createId('log'), timestamp: new Date().toISOString(), level, message, nodeId });
}
function text(node: WorkflowNodeDefinition, key: string, fallback = ''): string {
  const value = node.data.config[key];
  return typeof value === 'string' ? value : fallback;
}
function number(node: WorkflowNodeDefinition, key: string, fallback: number): number {
  const value = node.data.config[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function isTransientError(error: unknown): boolean {
  if (error instanceof Error && error.name === 'TimeoutError') return true;
  const message = error instanceof Error ? error.message : String(error);
  return /Timeout \d+ms exceeded|net::ERR_(?:CONNECTION|TIMED_OUT|NETWORK_CHANGED|NAME_NOT_RESOLVED|INTERNET_DISCONNECTED)|ECONNRESET|ETIMEDOUT/i.test(message);
}

export class LocalPlaywrightRuntime implements RuntimeAdapter {
  constructor(
    private readonly screenshotDirectory: string,
    private readonly proxy?: ProxyLaunchOptions
  ) {}

  async run(nodes: WorkflowNodeDefinition[], emit: LogEmitter, control: ExecutionControl): Promise<{ executedNodes: number; screenshotPaths: string[] }> {
    let browser: Browser | undefined;
    let context: BrowserContext | undefined;
    let page: Page | undefined;
    const screenshotPaths: string[] = [];
    let executedNodes = 0;

    try {
      emitLog(emit, 'info', 'Launching an isolated local Chromium execution session.');
      browser = await chromium.launch({
        headless: false,
        ...(this.proxy ? { proxy: this.proxy } : {})
      });
      context = await browser.newContext({ acceptDownloads: true });
      const initialPages = context.pages();
      if (initialPages.length === 0) initialPages.push(await context.newPage());
      page = initialPages[0];
      const tabs = new Map<string, Page>();
      const pageAliases = new Map<Page, string>();
      const registerTab = (tabName: string, tabPage: Page): void => {
        if (pageAliases.has(tabPage)) return;
        tabs.set(tabName, tabPage);
        pageAliases.set(tabPage, tabName);
        tabPage.on('close', () => {
          const currentName = pageAliases.get(tabPage);
          if (currentName) tabs.delete(currentName);
          pageAliases.delete(tabPage);
          if (page === tabPage) {
            const nextPage = [...tabs.values()].find((candidate) => !candidate.isClosed());
            if (nextPage) {
              page = nextPage;
              void nextPage.bringToFront();
            }
          }
        });
      };
      initialPages.forEach((tabPage, index) => registerTab(index === 0 ? 'main' : 'tab' + (index + 1), tabPage));
      let nextTabNumber = initialPages.length + 1;
      context.on('page', (tabPage) => {
        if (pageAliases.has(tabPage)) return;
        registerTab('tab' + nextTabNumber++, tabPage);
      });

      for (const node of nodes) {
        const timeoutMs = number(node, 'timeoutMs', ACTION_TIMEOUT_DEFAULT_MS);
        const retryCount = RETRYABLE_ACTIONS.includes(node.action)
          ? Math.min(ACTION_RETRY_MAX, Math.max(0, number(node, 'retryCount', 0)))
          : 0;
        if (TIMED_ACTIONS.includes(node.action)) {
          context.setDefaultTimeout(timeoutMs);
          context.setDefaultNavigationTimeout(timeoutMs);
        }

        let attempt = 0;
        while (true) {
          await control.checkpoint();
          if (attempt === 0) {
            emitLog(emit, 'info', 'Running: ' + node.data.label, node.id);
          } else {
            emitLog(emit, 'info', 'Retrying: ' + node.data.label + ' (' + attempt + '/' + retryCount + ')', node.id);
          }
          try {
        switch (node.action) {
          case 'start':
            emitLog(emit, 'success', 'Workflow started.', node.id);
            break;
          case 'openUrl': {
            const url = text(node, 'url').trim();
            let parsedUrl: URL;
            try { parsedUrl = new URL(url); } catch { throw new Error('Open URL requires a valid http:// or https:// address.'); }
            if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') throw new Error('Only http:// and https:// URLs are supported.');
            await page.goto(parsedUrl.toString(), { waitUntil: 'domcontentloaded', timeout: timeoutMs });
            emitLog(emit, 'success', 'Opened ' + parsedUrl.toString(), node.id);
            break;
          }
          case 'click': {
            const selector = text(node, 'selector').trim();
            if (!selector) throw new Error('Click Element requires a CSS selector.');
            await page.locator(selector).first().click({ timeout: timeoutMs });
            emitLog(emit, 'success', 'Clicked ' + selector, node.id);
            break;
          }
          case 'typeText': {
            const selector = text(node, 'selector').trim();
            if (!selector) throw new Error('Type Text requires a CSS selector.');
            await page.locator(selector).first().fill(text(node, 'text'), { timeout: timeoutMs });
            emitLog(emit, 'success', 'Filled ' + selector, node.id);
            break;
          }
          case 'selectOption': {
            const selector = text(node, 'selector').trim();
            if (!selector) throw new Error('Select Option requires a CSS selector.');
            const value = text(node, 'value');
            await page.locator(selector).first().selectOption(value, { timeout: timeoutMs });
            emitLog(emit, 'success', 'Selected option in ' + selector, node.id);
            break;
          }
          case 'newTab': {
            const tabName = text(node, 'tabName').trim();
            if (!/^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/.test(tabName)) throw new Error('New Tab requires a valid tab name (letters, numbers, _ or -).');
            if (tabs.has(tabName)) throw new Error('A browser tab named "' + tabName + '" already exists.');
            const initialUrl = text(node, 'url').trim();
            let parsedUrl: URL | undefined;
            if (initialUrl) {
              try { parsedUrl = new URL(initialUrl); } catch { throw new Error('New Tab URL must be a valid http:// or https:// address.'); }
              if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') throw new Error('Only http:// and https:// URLs are supported for a new tab.');
            }
            const newPage = await context.newPage();
            const generatedName = pageAliases.get(newPage);
            if (generatedName) tabs.delete(generatedName);
            pageAliases.set(newPage, tabName);
            tabs.set(tabName, newPage);
            page = newPage;
            await page.bringToFront();
            if (parsedUrl) await page.goto(parsedUrl.toString(), { waitUntil: 'domcontentloaded', timeout: timeoutMs });
            emitLog(emit, 'success', 'Opened new tab "' + tabName + '".', node.id);
            break;
          }
          case 'switchTab': {
            const tabName = text(node, 'tabName').trim();
            const targetPage = tabs.get(tabName);
            if (!targetPage || targetPage.isClosed()) throw new Error('Browser tab "' + tabName + '" was not found.');
            page = targetPage;
            await page.bringToFront();
            emitLog(emit, 'success', 'Switched to tab "' + tabName + '".', node.id);
            break;
          }
          case 'closeTab': {
            const tabName = text(node, 'tabName').trim();
            const targetPage = tabs.get(tabName);
            if (!targetPage || targetPage.isClosed()) throw new Error('Browser tab "' + tabName + '" was not found.');
            if (tabs.size <= 1) throw new Error('The last open browser tab cannot be closed.');
            const wasActive = page === targetPage;
            await targetPage.close();
            const remaining = [...tabs.values()].find((candidate) => !candidate.isClosed());
            if (wasActive && remaining) {
              page = remaining;
              await page.bringToFront();
            }
            emitLog(emit, 'success', 'Closed tab "' + tabName + '".', node.id);
            break;
          }
          case 'wait': {
            const ms = Math.max(0, Math.min(60000, number(node, 'durationMs', 1000)));
            await control.delay(ms);
            emitLog(emit, 'success', 'Waited ' + ms + ' ms.', node.id);
            break;
          }
          case 'screenshot': {
            await fs.mkdir(this.screenshotDirectory, { recursive: true });
            const file = path.join(this.screenshotDirectory, 'bas-' + new Date().toISOString().replace(/[:.]/g, '-') + '.png');
            await page.screenshot({ path: file, fullPage: true, timeout: timeoutMs });
            screenshotPaths.push(file);
            emitLog(emit, 'success', 'Screenshot saved: ' + file, node.id);
            break;
          }
          case 'log':
            emitLog(emit, 'info', text(node, 'message', 'Workflow step completed.'), node.id);
            break;
          default:
            throw new Error('Unsupported action: ' + String(node.action));
        }
            break;
          } catch (error) {
            if (error instanceof ExecutionCancelledError) throw error;
            if (attempt >= retryCount || !isTransientError(error)) throw error;

            attempt += 1;
            const retryDelayMs = Math.min(500 * (2 ** (attempt - 1)), 5_000);
            emitLog(
              emit,
              'warning',
              'Transient timeout/network failure. Retry ' + attempt + '/' + retryCount + ' in ' + retryDelayMs + ' ms.',
              node.id
            );
            await control.delay(retryDelayMs);
          }
        }
        executedNodes += 1;
        control.markStepCompleted();
        await control.checkpoint();
      }
      emitLog(emit, 'success', 'Workflow completed. ' + executedNodes + ' node(s) executed.');
      return { executedNodes, screenshotPaths };
    } catch (error) {
      if (error instanceof ExecutionCancelledError) {
        emitLog(emit, 'info', 'Stop requested. The current browser session is closing.');
      } else {
        emitLog(emit, 'error', error instanceof Error ? error.message : String(error));
      }
      throw error;
    } finally {
      if (context) await context.close().catch(() => undefined);
      if (browser) await browser.close().catch(() => undefined);
    }
  }
}

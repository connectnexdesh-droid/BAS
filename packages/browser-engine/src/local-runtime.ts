import { chromium, type BrowserContext, type Page } from 'playwright';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createId } from '@bas/workflow-core';
import type { RuntimeLog, WorkflowNodeDefinition } from '@bas/workflow-core';
import type { LogEmitter, RuntimeAdapter } from './types';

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

export class LocalPlaywrightRuntime implements RuntimeAdapter {
  constructor(
    private readonly screenshotDirectory: string,
    private readonly profileDirectory: string
  ) {}

  async run(nodes: WorkflowNodeDefinition[], emit: LogEmitter): Promise<{ executedNodes: number; screenshotPaths: string[] }> {
    let context: BrowserContext | undefined;
    let page: Page | undefined;
    const screenshotPaths: string[] = [];
    let executedNodes = 0;

    try {
      await fs.mkdir(this.profileDirectory, { recursive: true });
      emitLog(emit, 'info', 'Launching local Chromium with a persistent browser profile.');
      context = await chromium.launchPersistentContext(this.profileDirectory, {
        headless: false,
        acceptDownloads: true
      });
      page = context.pages()[0] ?? await context.newPage();

      for (const node of nodes) {
        emitLog(emit, 'info', 'Running: ' + node.data.label, node.id);
        switch (node.action) {
          case 'start':
            emitLog(emit, 'success', 'Workflow started.', node.id);
            break;
          case 'openUrl': {
            const url = text(node, 'url').trim();
            let parsedUrl: URL;
            try { parsedUrl = new URL(url); } catch { throw new Error('Open URL requires a valid http:// or https:// address.'); }
            if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') throw new Error('Only http:// and https:// URLs are supported.');
            await page.goto(parsedUrl.toString(), { waitUntil: 'domcontentloaded', timeout: 30000 });
            emitLog(emit, 'success', 'Opened ' + parsedUrl.toString(), node.id);
            break;
          }
          case 'click': {
            const selector = text(node, 'selector').trim();
            if (!selector) throw new Error('Click Element requires a CSS selector.');
            await page.locator(selector).first().click({ timeout: 15000 });
            emitLog(emit, 'success', 'Clicked ' + selector, node.id);
            break;
          }
          case 'typeText': {
            const selector = text(node, 'selector').trim();
            if (!selector) throw new Error('Type Text requires a CSS selector.');
            await page.locator(selector).first().fill(text(node, 'text'), { timeout: 15000 });
            emitLog(emit, 'success', 'Filled ' + selector, node.id);
            break;
          }
          case 'selectOption': {
            const selector = text(node, 'selector').trim();
            if (!selector) throw new Error('Select Option requires a CSS selector.');
            const value = text(node, 'value');
            await page.locator(selector).first().selectOption(value, { timeout: 15000 });
            emitLog(emit, 'success', 'Selected option in ' + selector, node.id);
            break;
          }
          case 'wait': {
            const ms = Math.max(0, Math.min(60000, number(node, 'durationMs', 1000)));
            await page.waitForTimeout(ms);
            emitLog(emit, 'success', 'Waited ' + ms + ' ms.', node.id);
            break;
          }
          case 'screenshot': {
            await fs.mkdir(this.screenshotDirectory, { recursive: true });
            const file = path.join(this.screenshotDirectory, 'bas-' + new Date().toISOString().replace(/[:.]/g, '-') + '.png');
            await page.screenshot({ path: file, fullPage: true });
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
        executedNodes += 1;
      }
      emitLog(emit, 'success', 'Workflow completed. ' + executedNodes + ' node(s) executed.');
      return { executedNodes, screenshotPaths };
    } catch (error) {
      emitLog(emit, 'error', error instanceof Error ? error.message : String(error));
      throw error;
    } finally {
      if (context) await context.close().catch(() => undefined);
    }
  }
}

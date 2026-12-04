import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import { chromium, type BrowserContext, type Page } from 'playwright';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deserializeWorkflow, validateWorkflow } from '@bas/workflow-core';
import type { BrowserProfile, ExecutionTarget, RecordedAction, RecorderTab, WorkflowDefinition } from '@bas/workflow-core';
import { WorkflowRunner, type ProxyLaunchOptions } from '@bas/browser-engine';
import type { ProxyProfileSettings, ProxyProtocol, ProxySettingsInput, ProxyTestResult, ProxyPoolInput, ProxyPoolSummary, ProxyPoolProxySummary, ProxyPoolAssignmentInput, ProxyPoolAssignmentSummary, ProxyRotationStrategy, ProxyHealthStatus } from '@bas/workflow-core';
import { readProxyStore, writeProxyStore, removeProfileProxySettings, type StoredProxySettings } from './proxy-store';
import { readProxyPoolStore, writeProxyPoolStore, removeProxyPoolProfileAssignment, type StoredPoolProxy, type StoredProxyPool, type StoredProxyPoolAssignment } from './proxy-pool-store';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
let mainWindow: BrowserWindow | null = null;
const activeProfileRuns = new Set<string>();
const activePoolHealthChecks = new Set<string>();
let profileMutationQueue: Promise<void> = Promise.resolve();

interface RecorderSession {
  profileId: string;
  context: BrowserContext;
  actions: RecordedAction[];
  send: (action: RecordedAction) => void;
  attachedPages: WeakSet<Page>;
  lastInteractionAt: number;
  sendSelector: (selector: string) => void;
  sendTabs: (tabs: RecorderTab[]) => void;
  tabIds: Map<Page, string>;
  tabNames: Map<Page, string>;
  activeTabId: string | null;
  nextTabNumber: number;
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

function getProfileRoot(): string {
  return path.join(app.getPath('userData'), 'browser-profiles');
}
function getProfileDirectory(profileId: string): string {
  return path.join(getProfileRoot(), profileId);
}
function getProfileIndexPath(): string {
  return path.join(getProfileRoot(), 'profiles.json');
}

function getProxyStorePath(): string {
  return app.getPath('userData');
}
function isProxyProtocol(value: unknown): value is ProxyProtocol {
  return value === 'http' || value === 'https' || value === 'socks5';
}
function hasControlCharacters(value: string): boolean {
  return Array.from(value).some((character) => {
    const code = character.charCodeAt(0);
    return code < 32 || code === 127;
  });
}
function validateProxyInput(input: unknown): ProxySettingsInput {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Proxy settings must be an object.');
  const value = input as Record<string, unknown>;
  if (typeof value.enabled !== 'boolean') throw new Error('Choose whether the proxy is enabled.');
  if (!isProxyProtocol(value.protocol)) throw new Error('Choose HTTP, HTTPS or SOCKS5.');
  if (value.host !== undefined && typeof value.host !== 'string') throw new Error('Proxy host must be text.');
  if (value.bypass !== undefined && typeof value.bypass !== 'string') throw new Error('Proxy bypass rules must be text.');
  if (value.username !== undefined && typeof value.username !== 'string') throw new Error('Proxy username must be text.');
  if (value.password !== undefined && typeof value.password !== 'string') throw new Error('Proxy password must be text.');
  const host = typeof value.host === 'string' ? value.host.trim() : '';
  const invalidHostCharacter = ['/', '@', '?', '#', String.fromCharCode(92)];
  if (host.length > 255 || hasControlCharacters(host)
    || Array.from(host).some((character) => character.trim() === '')
    || invalidHostCharacter.some((character) => host.includes(character))) {
    throw new Error('Enter a valid proxy host without a URL scheme or path.');
  }
  const port = typeof value.port === 'number' ? value.port : Number(value.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Proxy port must be a whole number between 1 and 65535.');
  if (value.enabled && !host) throw new Error('Enter a proxy host before enabling the proxy.');
  if (host) {
    const urlHost = host.includes(':') && !(host.startsWith('[') && host.endsWith(']')) ? '[' + host + ']' : host;
    try {
      const parsed = new URL(value.protocol + '://' + urlHost + ':' + port);
      if (!parsed.hostname || parsed.username || parsed.password || parsed.pathname !== '/') throw new Error();
    } catch {
      throw new Error('Enter a valid proxy host and port.');
    }
  }
  const bypass = typeof value.bypass === 'string' ? value.bypass.trim() : '';
  if (bypass.length > 1000 || hasControlCharacters(bypass)) throw new Error('Proxy bypass rules are too long or contain invalid characters.');
  const username = typeof value.username === 'string' ? value.username.trim() : '';
  const password = typeof value.password === 'string' ? value.password : '';
  if (username.length > 512 || password.length > 512 || hasControlCharacters(username) || hasControlCharacters(password)) {
    throw new Error('Proxy credentials must be 512 characters or fewer and cannot contain control characters.');
  }
  if (Boolean(username) !== Boolean(password)) throw new Error('Enter both a proxy username and password, or leave both blank.');
  if (value.clearCredentials !== undefined && typeof value.clearCredentials !== 'boolean') {
    throw new Error('Invalid clear-credentials setting.');
  }
  return {
    enabled: value.enabled,
    protocol: value.protocol,
    host,
    port,
    bypass,
    username,
    password,
    clearCredentials: value.clearCredentials === true
  };
}
function proxyServer(settings: Pick<StoredProxySettings, 'protocol' | 'host' | 'port'>): string {
  if (!settings.host) throw new Error('This profile does not have a proxy host configured.');
  const host = settings.host.includes(':') && !(settings.host.startsWith('[') && settings.host.endsWith(']'))
    ? '[' + settings.host + ']' : settings.host;
  return settings.protocol + '://' + host + ':' + settings.port;
}
function proxySummary(settings?: StoredProxySettings): ProxyProfileSettings {
  return {
    enabled: settings?.enabled ?? false,
    protocol: settings?.protocol ?? 'http',
    host: settings?.host ?? '',
    port: settings?.port ?? 8080,
    bypass: settings?.bypass ?? '',
    hasCredentials: Boolean(settings?.username && settings?.password)
  };
}
async function requireProxyProfile(profileId: unknown): Promise<string> {
  if (typeof profileId !== 'string' || !isValidProfileId(profileId)) throw new Error('Invalid browser profile ID.');
  const profiles = await readProfileRegistry();
  if (!profiles.some((profile) => profile.id === profileId)) throw new Error('Browser profile not found.');
  return profileId;
}
async function getStoredProxySettings(profileId: string): Promise<StoredProxySettings | undefined> {
  const store = await readProxyStore(getProxyStorePath());
  return store[profileId];
}
async function getProfileProxyLaunchOptions(profileId: string): Promise<ProxyLaunchOptions | undefined> {
  const poolProxy = await selectProxyPoolForLaunch(profileId);
  if (poolProxy) {
    return {
      server: proxyServer(poolProxy),
      ...(poolProxy.bypass ? { bypass: poolProxy.bypass } : {}),
      ...(poolProxy.username && poolProxy.password ? { username: poolProxy.username, password: poolProxy.password } : {})
    };
  }
  const settings = await getStoredProxySettings(profileId);
  if (!settings?.enabled) return undefined;
  return {
    server: proxyServer(settings),
    ...(settings.bypass ? { bypass: settings.bypass } : {}),
    ...(settings.username && settings.password ? { username: settings.username, password: settings.password } : {})
  };
}
async function getProxyProfileSettings(profileIdInput: unknown): Promise<ProxyProfileSettings> {
  const profileId = await requireProxyProfile(profileIdInput);
  return proxySummary(await getStoredProxySettings(profileId));
}
async function saveProxyProfileSettings(profileIdInput: unknown, input: unknown): Promise<ProxyProfileSettings> {
  return withProfileMutation(async () => {
    const profileId = await requireProxyProfile(profileIdInput);
    if (activeProfileRuns.has(profileId)) throw new Error('Stop this profile’s recorder or workflow before changing its proxy settings.');
    const incoming = validateProxyInput(input);
    const store = await readProxyStore(getProxyStorePath());
    const previous = store[profileId];
    const username = incoming.clearCredentials ? '' : incoming.username || incoming.password
      ? incoming.username ?? '' : previous?.username ?? '';
    const password = incoming.clearCredentials ? '' : incoming.username || incoming.password
      ? incoming.password ?? '' : previous?.password ?? '';
    const saved: StoredProxySettings = {
      enabled: incoming.enabled,
      protocol: incoming.protocol,
      host: incoming.host,
      port: incoming.port,
      bypass: incoming.bypass ?? '',
      username,
      password
    };
    store[profileId] = saved;
    await writeProxyStore(getProxyStorePath(), store);
    return proxySummary(saved);
  });
}
async function testProxyEndpoint(settings: Pick<StoredProxySettings, 'protocol' | 'host' | 'port' | 'username' | 'password'>): Promise<ProxyTestResult> {
  const proxy: ProxyLaunchOptions = {
    server: proxyServer(settings),
    ...(settings.username && settings.password ? { username: settings.username, password: settings.password } : {})
  };
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  const startedAt = Date.now();
  try {
    browser = await chromium.launch({ headless: true, proxy });
    const page = await browser.newPage();
    const response = await page.goto('https://example.com', { waitUntil: 'domcontentloaded', timeout: 12000 });
    if (!response) return { success: false, message: 'The proxy did not return a response from the test website.' };
    const statusCode = response.status();
    const latencyMs = Math.max(0, Date.now() - startedAt);
    if (statusCode === 407) {
      return { success: false, statusCode, latencyMs, message: 'Proxy authentication failed (HTTP 407). Check the username and password.' };
    }
    if (statusCode >= 400) {
      return { success: false, statusCode, latencyMs, message: 'The proxy returned HTTP ' + statusCode + ' for the test website.' };
    }
    return { success: true, statusCode, latencyMs, message: 'Proxy connection succeeded (HTTP ' + statusCode + ').' };
  } catch {
    return { success: false, latencyMs: Math.max(0, Date.now() - startedAt), message: 'Proxy connection failed. Check the host, port, protocol, credentials and network access.' };
  } finally {
    if (browser) await browser.close().catch(() => undefined);
  }
}
async function testProxyProfileSettings(profileIdInput: unknown, input: unknown): Promise<ProxyTestResult> {
  const profileId = await requireProxyProfile(profileIdInput);
  const incoming = validateProxyInput({ ...(input as Record<string, unknown>), enabled: true });
  const previous = await getStoredProxySettings(profileId);
  const username = incoming.clearCredentials ? '' : incoming.username || incoming.password
    ? incoming.username ?? '' : previous?.username ?? '';
  const password = incoming.clearCredentials ? '' : incoming.username || incoming.password
    ? incoming.password ?? '' : previous?.password ?? '';
  const settings: StoredProxySettings = {
    enabled: true,
    protocol: incoming.protocol,
    host: incoming.host,
    port: incoming.port,
    bypass: incoming.bypass ?? '',
    username,
    password
  };
  return testProxyEndpoint(settings);
}


function isProxyRotationStrategy(value: unknown): value is ProxyRotationStrategy {
  return value === 'sticky' || value === 'round-robin' || value === 'failover';
}
function summarizePoolProxy(proxy: StoredPoolProxy): ProxyPoolProxySummary {
  return {
    id: proxy.id,
    name: proxy.name,
    enabled: proxy.enabled,
    protocol: proxy.protocol,
    host: proxy.host,
    port: proxy.port,
    bypass: proxy.bypass,
    hasCredentials: Boolean(proxy.username && proxy.password),
    healthStatus: proxy.healthStatus,
    ...(proxy.lastCheckedAt ? { lastCheckedAt: proxy.lastCheckedAt } : {}),
    ...(typeof proxy.latencyMs === 'number' ? { latencyMs: proxy.latencyMs } : {}),
    ...(proxy.lastError ? { lastError: proxy.lastError } : {})
  };
}
function summarizeProxyPool(pool: StoredProxyPool): ProxyPoolSummary {
  return {
    id: pool.id,
    name: pool.name,
    createdAt: pool.createdAt,
    updatedAt: pool.updatedAt,
    proxies: pool.proxies.map(summarizePoolProxy)
  };
}
function summarizePoolAssignment(profileId: string, assignment: StoredProxyPoolAssignment | undefined, pool: StoredProxyPool | undefined): ProxyPoolAssignmentSummary | null {
  if (!assignment || !pool) return null;
  const enabled = pool.proxies.filter((proxy) => proxy.enabled);
  const eligible = enabled.filter((proxy) => proxy.healthStatus !== 'failed');
  let activeProxy: StoredPoolProxy | undefined;
  if (assignment.strategy === 'round-robin') {
    activeProxy = eligible.length ? eligible[assignment.nextIndex % eligible.length] : undefined;
  } else if (assignment.strategy === 'failover') {
    const current = enabled.find((proxy) => proxy.id === assignment.currentProxyId);
    if (current && current.healthStatus !== 'failed') {
      activeProxy = current;
    } else {
      const healthy = enabled.filter((proxy) => proxy.healthStatus === 'healthy');
      const candidates = healthy.length ? healthy : enabled.filter((proxy) => proxy.healthStatus === 'unknown');
      activeProxy = candidates.length ? candidates[assignment.nextIndex % candidates.length] : undefined;
    }
  } else {
    const current = enabled.find((proxy) => proxy.id === assignment.currentProxyId);
    activeProxy = current?.healthStatus === 'failed' ? undefined : current ?? eligible[0];
  }
  return {
    profileId,
    poolId: pool.id,
    poolName: pool.name,
    strategy: assignment.strategy,
    ...(activeProxy ? { activeProxyId: activeProxy.id, activeProxyName: activeProxy.name } : {})
  };
}
function validateProxyPoolInput(input: unknown): ProxyPoolInput {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Proxy pool settings must be an object.');
  const value = input as Record<string, unknown>;
  const name = typeof value.name === 'string' ? value.name.trim() : '';
  if (!name || name.length > 40) throw new Error('Pool names must contain 1 to 40 characters.');
  if (value.id !== undefined && (typeof value.id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value.id))) {
    throw new Error('Invalid proxy pool ID.');
  }
  if (!Array.isArray(value.proxies) || value.proxies.length > 25) throw new Error('A proxy pool can contain up to 25 proxies.');
  const ids = new Set<string>();
  const names = new Set<string>();
  const proxies = value.proxies.map((raw, index) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Invalid proxy entry at row ' + (index + 1) + '.');
    const item = raw as Record<string, unknown>;
    const proxyName = typeof item.name === 'string' ? item.name.trim() : '';
    if (!proxyName || proxyName.length > 40) throw new Error('Proxy names must contain 1 to 40 characters.');
    if (item.enabled !== undefined && typeof item.enabled !== 'boolean') throw new Error('Proxy enabled must be a boolean.');
    if (item.id !== undefined && (typeof item.id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(item.id))) {
      throw new Error('Invalid proxy ID at row ' + (index + 1) + '.');
    }
    const validated = validateProxyInput({
      enabled: true,
      protocol: item.protocol,
      host: item.host,
      port: item.port,
      bypass: item.bypass,
      username: item.username,
      password: item.password,
      clearCredentials: item.clearCredentials
    });
    if (item.id && ids.has(item.id)) throw new Error('A proxy ID appears more than once in this pool.');
    if (names.has(proxyName.toLowerCase())) throw new Error('Proxy names must be unique within a pool.');
    if (item.id) ids.add(item.id);
    names.add(proxyName.toLowerCase());
    return {
      ...(typeof item.id === 'string' ? { id: item.id } : {}),
      name: proxyName,
      enabled: item.enabled !== false,
      protocol: validated.protocol,
      host: validated.host,
      port: validated.port,
      bypass: validated.bypass ?? '',
      username: validated.username ?? '',
      password: validated.password ?? '',
      clearCredentials: validated.clearCredentials === true
    };
  });
  return { ...(typeof value.id === 'string' ? { id: value.id } : {}), name, proxies };
}
async function listProxyPools(): Promise<ProxyPoolSummary[]> {
  const store = await readProxyPoolStore(getProxyStorePath());
  return store.pools.map(summarizeProxyPool);
}
async function saveProxyPool(input: unknown): Promise<ProxyPoolSummary> {
  return withProfileMutation(async () => {
    const incoming = validateProxyPoolInput(input);
    const store = await readProxyPoolStore(getProxyStorePath());
    const existing = incoming.id ? store.pools.find((pool) => pool.id === incoming.id) : undefined;
    if (incoming.id && !existing) throw new Error('Proxy pool not found. Refresh and try again.');
    if (store.pools.some((pool) => pool.name.toLowerCase() === incoming.name.toLowerCase() && pool.id !== incoming.id)) {
      throw new Error('A proxy pool with this name already exists.');
    }
    if (existing && Object.entries(store.assignments).some(([profileId, assignment]) =>
      assignment.poolId === existing.id && activeProfileRuns.has(profileId))) {
      throw new Error('Stop all browser sessions using this pool before editing it.');
    }
    const now = new Date().toISOString();
    const proxies: StoredPoolProxy[] = incoming.proxies.map((item) => {
      const previous = item.id ? existing?.proxies.find((proxy) => proxy.id === item.id) : undefined;
      if (item.id && !previous) throw new Error('A proxy being edited no longer exists. Refresh the pool and try again.');
      const username = item.clearCredentials ? '' : item.username || item.password
        ? item.username ?? '' : previous?.username ?? '';
      const password = item.clearCredentials ? '' : item.username || item.password
        ? item.password ?? '' : previous?.password ?? '';
      const sameEndpoint = previous
        && previous.enabled === item.enabled
        && previous.protocol === item.protocol
        && previous.host === item.host
        && previous.port === item.port
        && previous.bypass === (item.bypass ?? '')
        && previous.username === username
        && previous.password === password;
      return {
        id: item.id ?? randomUUID(),
        name: item.name,
        enabled: item.enabled,
        protocol: item.protocol,
        host: item.host,
        port: item.port,
        bypass: item.bypass ?? '',
        username,
        password,
        healthStatus: sameEndpoint ? previous.healthStatus : 'unknown',
        ...(sameEndpoint && previous.lastCheckedAt ? { lastCheckedAt: previous.lastCheckedAt } : {}),
        ...(sameEndpoint && typeof previous.latencyMs === 'number' ? { latencyMs: previous.latencyMs } : {}),
        ...(sameEndpoint && previous.lastError ? { lastError: previous.lastError } : {})
      };
    });
    const pool: StoredProxyPool = {
      id: existing?.id ?? randomUUID(),
      name: incoming.name,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      proxies
    };
    store.pools = existing
      ? store.pools.map((item) => item.id === existing.id ? pool : item)
      : [...store.pools, pool];
    for (const [profileId, assignment] of Object.entries(store.assignments)) {
      if (assignment.poolId === pool.id && assignment.currentProxyId && !proxies.some((proxy) => proxy.id === assignment.currentProxyId)) {
        delete assignment.currentProxyId;
        assignment.nextIndex = 0;
      }
    }
    await writeProxyPoolStore(getProxyStorePath(), store);
    return summarizeProxyPool(pool);
  });
}
async function deleteProxyPool(poolIdInput: unknown): Promise<void> {
  if (typeof poolIdInput !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(poolIdInput)) {
    throw new Error('Invalid proxy pool ID.');
  }
  return withProfileMutation(async () => {
    const store = await readProxyPoolStore(getProxyStorePath());
    const pool = store.pools.find((item) => item.id === poolIdInput);
    if (!pool) throw new Error('Proxy pool not found.');
    if (Object.entries(store.assignments).some(([profileId, assignment]) =>
      assignment.poolId === poolIdInput && activeProfileRuns.has(profileId))) {
      throw new Error('Stop all browser sessions using this pool before deleting it.');
    }
    store.pools = store.pools.filter((item) => item.id !== poolIdInput);
    for (const [profileId, assignment] of Object.entries(store.assignments)) {
      if (assignment.poolId === poolIdInput) delete store.assignments[profileId];
    }
    await writeProxyPoolStore(getProxyStorePath(), store);
  });
}
async function getProxyPoolAssignment(profileIdInput: unknown): Promise<ProxyPoolAssignmentSummary | null> {
  const profileId = await requireProxyProfile(profileIdInput);
  const store = await readProxyPoolStore(getProxyStorePath());
  const assignment = store.assignments[profileId];
  const pool = assignment ? store.pools.find((item) => item.id === assignment.poolId) : undefined;
  return summarizePoolAssignment(profileId, assignment, pool);
}
async function assignProxyPool(profileIdInput: unknown, input: unknown): Promise<ProxyPoolAssignmentSummary | null> {
  return withProfileMutation(async () => {
    const profileId = await requireProxyProfile(profileIdInput);
    if (activeProfileRuns.has(profileId)) throw new Error('Stop this profile before changing its proxy-pool assignment.');
    const store = await readProxyPoolStore(getProxyStorePath());
    if (input === null) {
      delete store.assignments[profileId];
      await writeProxyPoolStore(getProxyStorePath(), store);
      return null;
    }
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Choose a valid proxy pool and rotation strategy.');
    const value = input as Record<string, unknown>;
    if (typeof value.poolId !== 'string' || !store.pools.some((pool) => pool.id === value.poolId)) {
      throw new Error('The selected proxy pool was not found.');
    }
    if (!isProxyRotationStrategy(value.strategy)) throw new Error('Choose Sticky, Round-robin or Failover.');
    store.assignments[profileId] = { poolId: value.poolId, strategy: value.strategy, nextIndex: 0 };
    await writeProxyPoolStore(getProxyStorePath(), store);
    const pool = store.pools.find((item) => item.id === value.poolId);
    return summarizePoolAssignment(profileId, store.assignments[profileId], pool);
  });
}
async function rotateAssignedProxy(profileIdInput: unknown): Promise<ProxyPoolAssignmentSummary> {
  return withProfileMutation(async () => {
    const profileId = await requireProxyProfile(profileIdInput);
    if (activeProfileRuns.has(profileId)) throw new Error('Stop this profile before rotating its proxy. Rotation applies to the next browser launch.');
    const store = await readProxyPoolStore(getProxyStorePath());
    const assignment = store.assignments[profileId];
    if (!assignment) throw new Error('This profile does not have a proxy pool assigned.');
    const pool = store.pools.find((item) => item.id === assignment.poolId);
    if (!pool) throw new Error('The assigned proxy pool no longer exists.');
    const eligible = pool.proxies.filter((proxy) => proxy.enabled && proxy.healthStatus !== 'failed');
    if (eligible.length < 2) throw new Error('At least two enabled, non-failed proxies are required to rotate.');
    const currentIndex = eligible.findIndex((proxy) => proxy.id === assignment.currentProxyId);
    const nextIndex = (currentIndex + 1 + eligible.length) % eligible.length;
    const next = eligible[nextIndex];
    assignment.currentProxyId = next.id;
    // A manual rotation selects the proxy for the very next launch, including under round-robin.
    assignment.nextIndex = nextIndex;
    await writeProxyPoolStore(getProxyStorePath(), store);
    return summarizePoolAssignment(profileId, assignment, pool)!;
  });
}
async function selectProxyPoolForLaunch(profileId: string): Promise<StoredPoolProxy | undefined> {
  return withProfileMutation(async () => {
    const store = await readProxyPoolStore(getProxyStorePath());
    const assignment = store.assignments[profileId];
    if (!assignment) return undefined;
    const pool = store.pools.find((item) => item.id === assignment.poolId);
    if (!pool) throw new Error('The proxy pool assigned to this profile no longer exists.');
    const enabled = pool.proxies.filter((proxy) => proxy.enabled);
    if (!enabled.length) throw new Error('The assigned proxy pool has no enabled proxies. Add or enable a proxy before launching this profile.');
    const eligible = enabled.filter((proxy) => proxy.healthStatus !== 'failed');
    if (!eligible.length) throw new Error('All enabled proxies in this pool failed their latest health check. Run a health check or replace a proxy.');
    let selected: StoredPoolProxy | undefined;
    if (assignment.strategy === 'round-robin') {
      const index = assignment.nextIndex % eligible.length;
      selected = eligible[index];
      assignment.nextIndex = (index + 1) % eligible.length;
    } else if (assignment.strategy === 'failover') {
      const current = enabled.find((proxy) => proxy.id === assignment.currentProxyId);
      if (current && current.healthStatus !== 'failed') selected = current;
      if (!selected) {
        const candidates = enabled.filter((proxy) => proxy.healthStatus === 'healthy');
        const fallback = candidates.length ? candidates : enabled.filter((proxy) => proxy.healthStatus === 'unknown');
        if (!fallback.length) throw new Error('All enabled proxies in this pool failed their latest health check. Run a health check or replace a proxy.');
        const index = assignment.nextIndex % fallback.length;
        selected = fallback[index];
        assignment.nextIndex = (index + 1) % fallback.length;
      }
    } else {
      selected = enabled.find((proxy) => proxy.id === assignment.currentProxyId);
      if (selected?.healthStatus === 'failed') throw new Error('The sticky proxy failed its latest health check. Rotate manually or change the strategy to Failover.');
      selected ??= eligible[0];
    }
    assignment.currentProxyId = selected.id;
    await writeProxyPoolStore(getProxyStorePath(), store);
    return selected;
  });
}
async function checkProxyPoolHealth(poolIdInput: unknown): Promise<ProxyPoolSummary> {
  if (typeof poolIdInput !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(poolIdInput)) {
    throw new Error('Invalid proxy pool ID.');
  }
  if (activePoolHealthChecks.has(poolIdInput)) throw new Error('A health check is already running for this pool.');
  activePoolHealthChecks.add(poolIdInput);
  try {
    const snapshot = await readProxyPoolStore(getProxyStorePath());
    const pool = snapshot.pools.find((item) => item.id === poolIdInput);
    if (!pool) throw new Error('Proxy pool not found.');
    const enabled = pool.proxies.filter((proxy) => proxy.enabled);
    const results = new Map<string, ProxyTestResult>();
    for (let index = 0; index < enabled.length; index += 3) {
      const batch = enabled.slice(index, index + 3);
      const batchResults = await Promise.all(batch.map(async (proxy) => ({
        id: proxy.id,
        endpoint: proxy.protocol + '|' + proxy.host + '|' + proxy.port,
        result: await testProxyEndpoint(proxy)
      })));
      for (const item of batchResults) results.set(item.id, item.result);
    }
    return await withProfileMutation(async () => {
      const latest = await readProxyPoolStore(getProxyStorePath());
      const currentPool = latest.pools.find((item) => item.id === poolIdInput);
      if (!currentPool) throw new Error('Proxy pool was deleted while its health check was running.');
      const now = new Date().toISOString();
      for (const proxy of currentPool.proxies) {
        const result = results.get(proxy.id);
        const original = pool.proxies.find((item) => item.id === proxy.id);
        if (!result || !original
          || original.protocol !== proxy.protocol
          || original.host !== proxy.host
          || original.port !== proxy.port
          || original.bypass !== proxy.bypass
          || original.username !== proxy.username
          || original.password !== proxy.password
          || original.enabled !== proxy.enabled) continue;
        proxy.healthStatus = result.success ? 'healthy' : 'failed';
        proxy.lastCheckedAt = now;
        proxy.latencyMs = result.latencyMs ?? 0;
        proxy.lastError = result.success ? '' : result.message;
        if (!proxy.lastError) delete proxy.lastError;
      }
      currentPool.updatedAt = now;
      await writeProxyPoolStore(getProxyStorePath(), latest);
      return summarizeProxyPool(currentPool);
    });
  } finally {
    activePoolHealthChecks.delete(poolIdInput);
  }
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
    await removeProfileProxySettings(getProxyStorePath(), profileId).catch(() => undefined);
    await removeProxyPoolProfileAssignment(getProxyStorePath(), profileId).catch(() => undefined);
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
  ipcMain.handle('profiles:proxy:get', async (_event, profileId: unknown) => getProxyProfileSettings(profileId));
  ipcMain.handle('profiles:proxy:save', async (_event, profileId: unknown, settings: unknown) => saveProxyProfileSettings(profileId, settings));
  ipcMain.handle('profiles:proxy:test', async (_event, profileId: unknown, settings: unknown) => testProxyProfileSettings(profileId, settings));
  ipcMain.handle('proxy-pools:list', async () => listProxyPools());
  ipcMain.handle('proxy-pools:save', async (_event, input: unknown) => saveProxyPool(input));
  ipcMain.handle('proxy-pools:delete', async (_event, poolId: unknown) => deleteProxyPool(poolId));
  ipcMain.handle('proxy-pools:assignment:get', async (_event, profileId: unknown) => getProxyPoolAssignment(profileId));
  ipcMain.handle('proxy-pools:assignment:set', async (_event, profileId: unknown, input: unknown) => assignProxyPool(profileId, input));
  ipcMain.handle('proxy-pools:rotate', async (_event, profileId: unknown) => rotateAssignedProxy(profileId));
  ipcMain.handle('proxy-pools:health-check', async (_event, poolId: unknown) => checkProxyPoolHealth(poolId));

  ipcMain.handle('recorder:start', async (event, profileId: unknown) => {
    if (activeRecorder) throw new Error('Stop the current browser recording before starting another.');
    const requestedProfileId = typeof profileId === 'string' ? profileId : 'default';
    const profileDirectory = await reserveProfileForRun(requestedProfileId);
    let context: BrowserContext | undefined;
    try {
      const proxy = await getProfileProxyLaunchOptions(requestedProfileId);
      context = await chromium.launchPersistentContext(profileDirectory, {
        headless: false,
        acceptDownloads: true,
        ...(proxy ? { proxy } : {})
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
      await context.exposeBinding('__basPickSelector', (_source, selector: unknown) => {
        if (activeRecorder !== session || typeof selector !== 'string' || selector.length > 500) return;
        session.sendSelector(selector);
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
    session.sendTabs([]);
    try {
      await session.context.close().catch(() => undefined);
      return [...session.actions];
    } finally {
      activeProfileRuns.delete(session.profileId);
    }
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

  ipcMain.handle('recorder:pick-selector', async () => {
    const session = activeRecorder;
    if (!session) throw new Error('Start browser recording before using the selector picker.');
    const page = session.context.pages().find((item) => session.tabIds.get(item) === session.activeTabId) ?? session.context.pages()[0];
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
      const proxy = selectedProfileId ? await getProfileProxyLaunchOptions(selectedProfileId) : undefined;
      const runner = new WorkflowRunner(path.join(app.getPath('pictures'), 'BAS Studio'), profileDirectory, proxy);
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

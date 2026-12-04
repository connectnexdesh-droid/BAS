import { safeStorage } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { ProxyHealthStatus, ProxyProtocol, ProxyRotationStrategy } from '@bas/workflow-core';

export interface StoredPoolProxy {
  id: string;
  name: string;
  enabled: boolean;
  protocol: ProxyProtocol;
  host: string;
  port: number;
  bypass: string;
  username: string;
  password: string;
  healthStatus: ProxyHealthStatus;
  lastCheckedAt?: string;
  latencyMs?: number;
  lastError?: string;
}

export interface StoredProxyPool {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  proxies: StoredPoolProxy[];
}

export interface StoredProxyPoolAssignment {
  poolId: string;
  strategy: ProxyRotationStrategy;
  currentProxyId?: string;
  nextIndex: number;
}

export interface StoredProxyPoolStore {
  pools: StoredProxyPool[];
  assignments: Record<string, StoredProxyPoolAssignment>;
}

const STORE_FILE = 'proxy-pools.enc';
const STORE_HEADER = 'BAS-PROXY-POOLS-V1:';

function isUuid(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
function isProfileId(value: string): boolean {
  return value === 'default' || /^profile-[0-9a-f-]{36}$/.test(value);
}
function isProtocol(value: unknown): value is ProxyProtocol {
  return value === 'http' || value === 'https' || value === 'socks5';
}
function isStrategy(value: unknown): value is ProxyRotationStrategy {
  return value === 'sticky' || value === 'round-robin' || value === 'failover';
}
function isHealth(value: unknown): value is ProxyHealthStatus {
  return value === 'unknown' || value === 'healthy' || value === 'failed';
}
function validTimestamp(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && !Number.isNaN(Date.parse(value));
}

export function emptyProxyPoolStore(): StoredProxyPoolStore {
  return { pools: [], assignments: {} };
}

export function validateProxyPoolStore(value: unknown): StoredProxyPoolStore {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('The encrypted proxy-pool settings are invalid. The original file was preserved.');
  }
  const root = value as Record<string, unknown>;
  if (!Array.isArray(root.pools) || !root.assignments || typeof root.assignments !== 'object' || Array.isArray(root.assignments)) {
    throw new Error('The encrypted proxy-pool settings have an invalid structure. The original file was preserved.');
  }
  if (root.pools.length > 20) throw new Error('The proxy-pool store exceeds the supported pool limit.');
  const poolIds = new Set<string>();
  const pools: StoredProxyPool[] = root.pools.map((rawPool) => {
    if (!rawPool || typeof rawPool !== 'object' || Array.isArray(rawPool)) throw new Error('Invalid proxy pool entry.');
    const pool = rawPool as Record<string, unknown>;
    if (!isUuid(pool.id) || poolIds.has(pool.id)
      || typeof pool.name !== 'string' || !pool.name.trim() || pool.name.length > 40
      || !validTimestamp(pool.createdAt) || !validTimestamp(pool.updatedAt)
      || !Array.isArray(pool.proxies) || pool.proxies.length > 25) {
      throw new Error('The encrypted proxy-pool store contains an invalid pool. The original file was preserved.');
    }
    poolIds.add(pool.id);
    const proxyIds = new Set<string>();
    const proxies: StoredPoolProxy[] = pool.proxies.map((rawProxy) => {
      if (!rawProxy || typeof rawProxy !== 'object' || Array.isArray(rawProxy)) throw new Error('Invalid proxy pool entry.');
      const proxy = rawProxy as Record<string, unknown>;
      if (!isUuid(proxy.id) || proxyIds.has(proxy.id)
        || typeof proxy.name !== 'string' || !proxy.name.trim() || proxy.name.length > 40
        || typeof proxy.enabled !== 'boolean' || !isProtocol(proxy.protocol)
        || typeof proxy.host !== 'string' || !proxy.host || proxy.host.length > 255
        || !Number.isInteger(proxy.port) || Number(proxy.port) < 1 || Number(proxy.port) > 65535
        || typeof proxy.bypass !== 'string' || proxy.bypass.length > 1000
        || typeof proxy.username !== 'string' || proxy.username.length > 512
        || typeof proxy.password !== 'string' || proxy.password.length > 512
        || !isHealth(proxy.healthStatus)
        || (proxy.lastCheckedAt !== undefined && !validTimestamp(proxy.lastCheckedAt))
        || (proxy.latencyMs !== undefined && (!Number.isInteger(proxy.latencyMs) || Number(proxy.latencyMs) < 0 || Number(proxy.latencyMs) > 120000))
        || (proxy.lastError !== undefined && (typeof proxy.lastError !== 'string' || proxy.lastError.length > 240))) {
        throw new Error('The encrypted proxy-pool store contains invalid proxy values. The original file was preserved.');
      }
      proxyIds.add(proxy.id);
      return {
        id: proxy.id,
        name: proxy.name,
        enabled: proxy.enabled,
        protocol: proxy.protocol,
        host: proxy.host,
        port: Number(proxy.port),
        bypass: proxy.bypass,
        username: proxy.username,
        password: proxy.password,
        healthStatus: proxy.healthStatus,
        ...(typeof proxy.lastCheckedAt === 'string' ? { lastCheckedAt: proxy.lastCheckedAt } : {}),
        ...(typeof proxy.latencyMs === 'number' ? { latencyMs: proxy.latencyMs } : {}),
        ...(typeof proxy.lastError === 'string' ? { lastError: proxy.lastError } : {})
      };
    });
    return { id: pool.id, name: pool.name, createdAt: pool.createdAt, updatedAt: pool.updatedAt, proxies };
  });
  const assignments: Record<string, StoredProxyPoolAssignment> = {};
  for (const [profileId, rawAssignment] of Object.entries(root.assignments as Record<string, unknown>)) {
    if (!isProfileId(profileId) || !rawAssignment || typeof rawAssignment !== 'object' || Array.isArray(rawAssignment)) {
      throw new Error('The encrypted proxy-pool store contains an invalid profile assignment.');
    }
    const assignment = rawAssignment as Record<string, unknown>;
    if (typeof assignment.poolId !== 'string' || !poolIds.has(assignment.poolId)
      || !isStrategy(assignment.strategy)
      || !Number.isInteger(assignment.nextIndex) || Number(assignment.nextIndex) < 0
      || (assignment.currentProxyId !== undefined && !isUuid(assignment.currentProxyId))) {
      throw new Error('The encrypted proxy-pool store contains an invalid assignment. The original file was preserved.');
    }
    const pool = pools.find((item) => item.id === assignment.poolId);
    if (assignment.currentProxyId && !pool?.proxies.some((proxy) => proxy.id === assignment.currentProxyId)) {
      throw new Error('The encrypted proxy-pool store references a missing proxy. The original file was preserved.');
    }
    assignments[profileId] = {
      poolId: assignment.poolId,
      strategy: assignment.strategy,
      nextIndex: Number(assignment.nextIndex),
      ...(typeof assignment.currentProxyId === 'string' ? { currentProxyId: assignment.currentProxyId } : {})
    };
  }
  return { pools, assignments };
}

export async function readProxyPoolStore(userDataPath: string): Promise<StoredProxyPoolStore> {
  const filePath = path.join(userDataPath, STORE_FILE);
  let contents: string;
  try {
    contents = await fs.readFile(filePath, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return emptyProxyPoolStore();
    throw error;
  }
  if (!contents.startsWith(STORE_HEADER)) {
    throw new Error('The proxy-pool settings file has an unknown format. It was not overwritten.');
  }
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('Windows secure credential storage is unavailable. Proxy-pool credentials cannot be read safely.');
  }
  try {
    const encrypted = Buffer.from(contents.slice(STORE_HEADER.length).trim(), 'base64');
    if (!encrypted.length) throw new Error('Empty encrypted payload.');
    return validateProxyPoolStore(JSON.parse(safeStorage.decryptString(encrypted)));
  } catch {
    throw new Error('Could not decrypt or validate saved proxy-pool settings. The original file was preserved.');
  }
}

export async function writeProxyPoolStore(userDataPath: string, value: StoredProxyPoolStore): Promise<void> {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('Windows secure credential storage is unavailable. Proxy-pool credentials were not saved.');
  }
  await fs.mkdir(userDataPath, { recursive: true });
  const encrypted = safeStorage.encryptString(JSON.stringify(validateProxyPoolStore(value))).toString('base64');
  const filePath = path.join(userDataPath, STORE_FILE);
  const temporaryPath = filePath + '.' + randomUUID() + '.tmp';
  try {
    await fs.writeFile(temporaryPath, STORE_HEADER + encrypted, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
    await fs.rename(temporaryPath, filePath);
  } finally {
    await fs.rm(temporaryPath, { force: true }).catch(() => undefined);
  }
}

export async function removeProxyPoolProfileAssignment(userDataPath: string, profileId: string): Promise<void> {
  const store = await readProxyPoolStore(userDataPath);
  if (!Object.prototype.hasOwnProperty.call(store.assignments, profileId)) return;
  delete store.assignments[profileId];
  await writeProxyPoolStore(userDataPath, store);
}

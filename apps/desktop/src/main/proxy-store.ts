import { safeStorage } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { ProxyProtocol } from '@bas/workflow-core';

export interface StoredProxySettings {
  enabled: boolean;
  protocol: ProxyProtocol;
  host: string;
  port: number;
  bypass: string;
  username: string;
  password: string;
}

type ProxyStore = Record<string, StoredProxySettings>;
const STORE_FILE = 'proxy-settings.enc';
const STORE_HEADER = 'BAS-PROXY-STORE-V1\\n';

function isProtocol(value: unknown): value is ProxyProtocol {
  return value === 'http' || value === 'https' || value === 'socks5';
}

function validateStore(value: unknown): ProxyStore {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('The encrypted proxy settings are invalid. The original file was preserved.');
  }
  const result: ProxyStore = {};
  for (const [profileId, item] of Object.entries(value)) {
    if (!/^(default|profile-[0-9a-f-]{36})$/.test(profileId)
      || !item || typeof item !== 'object' || Array.isArray(item)) {
      throw new Error('The encrypted proxy settings contain an invalid profile entry. The original file was preserved.');
    }
    const entry = item as Record<string, unknown>;
    if (typeof entry.enabled !== 'boolean' || !isProtocol(entry.protocol)
      || typeof entry.host !== 'string' || entry.host.length > 255
      || !Number.isInteger(entry.port) || Number(entry.port) < 1 || Number(entry.port) > 65535
      || typeof entry.bypass !== 'string' || entry.bypass.length > 1000
      || typeof entry.username !== 'string' || entry.username.length > 512
      || typeof entry.password !== 'string' || entry.password.length > 512
      || (entry.enabled && !entry.host)) {
      throw new Error('The encrypted proxy settings contain invalid values. The original file was preserved.');
    }
    result[profileId] = {
      enabled: entry.enabled,
      protocol: entry.protocol,
      host: entry.host,
      port: Number(entry.port),
      bypass: entry.bypass,
      username: entry.username,
      password: entry.password
    };
  }
  return result;
}

export async function readProxyStore(userDataPath: string): Promise<ProxyStore> {
  const filePath = path.join(userDataPath, STORE_FILE);
  let contents: string;
  try {
    contents = await fs.readFile(filePath, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw error;
  }
  if (!contents.startsWith(STORE_HEADER)) {
    throw new Error('The proxy settings file has an unknown format. It was not overwritten.');
  }
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('Windows secure credential storage is unavailable. Proxy credentials cannot be read safely.');
  }
  try {
    const encrypted = Buffer.from(contents.slice(STORE_HEADER.length).trim(), 'base64');
    if (encrypted.length === 0) throw new Error('Empty encrypted payload.');
    return validateStore(JSON.parse(safeStorage.decryptString(encrypted)));
  } catch {
    throw new Error('Could not decrypt or validate saved proxy settings. The original file was preserved.');
  }
}

export async function writeProxyStore(userDataPath: string, store: ProxyStore): Promise<void> {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('Windows secure credential storage is unavailable. Proxy credentials were not saved.');
  }
  const root = userDataPath;
  await fs.mkdir(root, { recursive: true });
  const encrypted = safeStorage.encryptString(JSON.stringify(validateStore(store))).toString('base64');
  const filePath = path.join(root, STORE_FILE);
  const temporaryPath = filePath + '.' + randomUUID() + '.tmp';
  try {
    await fs.writeFile(temporaryPath, STORE_HEADER + encrypted + '\\n', { encoding: 'utf8', flag: 'wx', mode: 0o600 });
    await fs.rename(temporaryPath, filePath);
  } finally {
    await fs.rm(temporaryPath, { force: true }).catch(() => undefined);
  }
}

export async function removeProfileProxySettings(userDataPath: string, profileId: string): Promise<void> {
  const store = await readProxyStore(userDataPath);
  if (!Object.prototype.hasOwnProperty.call(store, profileId)) return;
  delete store[profileId];
  await writeProxyStore(userDataPath, store);
}

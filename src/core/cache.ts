import {
  DEFAULT_EXTENSION_SETTINGS,
  type EvaluatedVideoRecord,
  type ExtensionSettings,
} from '../types';

export const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const VIDEO_CACHE_PREFIX = 'studytube_video_';
const SETTINGS_STORAGE_KEY = 'studytube_settings';

export interface StorageAreaLike {
  get(keys?: string | string[] | null): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
}

function getDefaultStorage(): StorageAreaLike {
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    return chrome.storage.local;
  }
  throw new Error('chrome.storage.local is not available in this context');
}

function videoCacheKey(videoId: string): string {
  return `${VIDEO_CACHE_PREFIX}${videoId}`;
}

export function isRecordExpired(
  record: EvaluatedVideoRecord,
  nowMs: number = Date.now(),
): boolean {
  return nowMs - record.evaluatedAt > CACHE_TTL_MS;
}

export async function getCachedVideoRecords(
  videoIds: string[],
  storage: StorageAreaLike = getDefaultStorage(),
  nowMs: number = Date.now(),
): Promise<Record<string, EvaluatedVideoRecord>> {
  const uniqueIds = Array.from(new Set(videoIds.filter(Boolean)));
  if (uniqueIds.length === 0) {
    return {};
  }

  const keys = uniqueIds.map(videoCacheKey);
  const raw = await storage.get(keys);
  const hits: Record<string, EvaluatedVideoRecord> = {};
  const expiredKeys: string[] = [];

  for (const videoId of uniqueIds) {
    const key = videoCacheKey(videoId);
    const entry = raw[key] as EvaluatedVideoRecord | undefined;
    if (!entry || typeof entry.evaluatedAt !== 'number') {
      continue;
    }
    if (isRecordExpired(entry, nowMs)) {
      expiredKeys.push(key);
      continue;
    }
    hits[videoId] = entry;
  }

  if (expiredKeys.length > 0) {
    await storage.remove(expiredKeys);
  }

  return hits;
}

export async function saveCachedVideoRecords(
  records: EvaluatedVideoRecord[],
  storage: StorageAreaLike = getDefaultStorage(),
): Promise<void> {
  if (records.length === 0) return;

  const payload: Record<string, EvaluatedVideoRecord> = {};
  for (const record of records) {
    payload[videoCacheKey(record.videoId)] = record;
  }
  await storage.set(payload);
}

export async function clearVideoScoreCache(
  storage: StorageAreaLike = getDefaultStorage(),
): Promise<number> {
  const all = await storage.get(null);
  const keysToRemove = Object.keys(all).filter((key) =>
    key.startsWith(VIDEO_CACHE_PREFIX),
  );
  if (keysToRemove.length > 0) {
    await storage.remove(keysToRemove);
  }
  return keysToRemove.length;
}

export async function getCachedVideoCount(
  storage: StorageAreaLike = getDefaultStorage(),
  nowMs: number = Date.now(),
): Promise<number> {
  const all = await storage.get(null);
  let count = 0;
  for (const [key, value] of Object.entries(all)) {
    if (!key.startsWith(VIDEO_CACHE_PREFIX)) continue;
    const record = value as EvaluatedVideoRecord | undefined;
    if (record && typeof record.evaluatedAt === 'number' && !isRecordExpired(record, nowMs)) {
      count += 1;
    }
  }
  return count;
}

export async function getExtensionSettings(
  storage: StorageAreaLike = getDefaultStorage(),
): Promise<ExtensionSettings> {
  const raw = await storage.get(SETTINGS_STORAGE_KEY);
  const stored = raw[SETTINGS_STORAGE_KEY] as Partial<ExtensionSettings> | undefined;
  return {
    ...DEFAULT_EXTENSION_SETTINGS,
    ...(stored ?? {}),
  };
}

export async function saveExtensionSettings(
  partial: Partial<ExtensionSettings>,
  storage: StorageAreaLike = getDefaultStorage(),
): Promise<ExtensionSettings> {
  const current = await getExtensionSettings(storage);
  const next: ExtensionSettings = {
    ...current,
    ...partial,
  };
  await storage.set({ [SETTINGS_STORAGE_KEY]: next });
  return next;
}

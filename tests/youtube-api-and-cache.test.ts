import { describe, expect, it } from 'vitest';
import {
  CACHE_TTL_MS,
  clearVideoScoreCache,
  getCachedVideoRecords,
  saveCachedVideoRecords,
  type StorageAreaLike,
} from '../src/core/cache';
import { fetchTopComments } from '../src/core/youtube-api';
import type { EvaluatedVideoRecord } from '../src/types';

function createMemoryStorage(): StorageAreaLike {
  const store = new Map<string, unknown>();
  return {
    async get(keys) {
      if (keys === null || keys === undefined) {
        return Object.fromEntries(store.entries());
      }
      const keyList = Array.isArray(keys) ? keys : [keys];
      const out: Record<string, unknown> = {};
      for (const k of keyList) {
        if (store.has(k)) out[k] = store.get(k);
      }
      return out;
    },
    async set(items) {
      for (const [k, v] of Object.entries(items)) {
        store.set(k, v);
      }
    },
    async remove(keys) {
      const keyList = Array.isArray(keys) ? keys : [keys];
      for (const k of keyList) {
        store.delete(k);
      }
    },
  };
}

describe('Cache 7-day TTL and YouTube comments edge cases', () => {
  it('returns fresh cached video records and evicts expired records (> 7 days)', async () => {
    const storage = createMemoryStorage();
    const baseTime = 1_700_000_000_000;

    const freshRecord: EvaluatedVideoRecord = {
      videoId: 'fresh-1',
      finalScore: 9.1,
      metricScore: 8.4,
      aiResult: null,
      engineUsed: 'metrics-only',
      modelName: 'Formula v1',
      evaluatedAt: baseTime,
    };
    const oldRecord: EvaluatedVideoRecord = {
      ...freshRecord,
      videoId: 'old-1',
      evaluatedAt: baseTime - CACHE_TTL_MS - 1000,
    };

    await saveCachedVideoRecords([freshRecord, oldRecord], storage);
    const hits = await getCachedVideoRecords(['fresh-1', 'old-1'], storage, baseTime);

    expect(Object.keys(hits)).toEqual(['fresh-1']);
    expect(hits['old-1']).toBeUndefined();

    const cleared = await clearVideoScoreCache(storage);
    expect(cleared).toBe(1);
  });

  it('returns empty array gracefully when YouTube comments are disabled (403 commentsDisabled)', async () => {
    const comments = await fetchTopComments('vid-disabled', 'test-key', async () => {
      return new Response(
        JSON.stringify({
          error: {
            code: 403,
            message: 'Comments disabled',
            errors: [{ reason: 'commentsDisabled' }],
          },
        }),
        { status: 403 },
      );
    });

    expect(comments).toEqual([]);
  });
});

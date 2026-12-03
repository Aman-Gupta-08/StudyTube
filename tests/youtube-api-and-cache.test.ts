import { describe, expect, it } from 'vitest';
import {
  CACHE_TTL_MS,
  clearVideoScoreCache,
  getCachedVideoRecords,
  saveCachedVideoRecords,
  type StorageAreaLike,
} from '../src/core/cache';
import {
  fetchTop50Comments,
  fetchTop50CommentsKeyless,
  fetchVideoStatsKeyless,
  parseCompactCount,
  type InnertubeClientLike,
} from '../src/core/youtube-api';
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

describe('Cache 7-day TTL and YouTube API / Keyless InnerTube fetchers', () => {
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
    const comments = await fetchTop50Comments('vid-disabled', 'test-key', async () => {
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

  it('parses compact count strings accurately', () => {
    expect(parseCompactCount('1,234')).toBe(1234);
    expect(parseCompactCount('2.5K')).toBe(2500);
    expect(parseCompactCount('1.2M')).toBe(1_200_000);
    expect(parseCompactCount(420)).toBe(420);
  });

  it('fetches video stats via Keyless InnerTube with getBasicInfo fallback', async () => {
    const mockClient: InnertubeClientLike = {
      async getInfo(videoId) {
        if (videoId === 'fallback-id') {
          throw new Error('watch_next unavailable');
        }
        return {
          basic_info: {
            id: videoId,
            title: 'Dynamic Programming Masterclass',
            author: 'AlgoCoach',
            publish_date: '2026-09-01',
            view_count: 150000,
            like_count: 7500,
          },
          comments_entry_point_header: {
            comment_count: { toString: () => '1.2K' },
          },
        };
      },
      async getBasicInfo(videoId) {
        return {
          basic_info: {
            id: videoId,
            title: 'Basic Info Video',
            channel: { name: 'CS Channel' },
            upload_date: '2026-05-10',
            view_count: 25000,
          },
        };
      },
      async getComments() {
        return { contents: [] };
      },
    };

    const stats = await fetchVideoStatsKeyless(
      ['vid-1', 'fallback-id', 'vid-1'],
      async () => mockClient,
    );

    expect(stats).toHaveLength(2);
    expect(stats[0]).toEqual({
      videoId: 'vid-1',
      title: 'Dynamic Programming Masterclass',
      channelTitle: 'AlgoCoach',
      publishedAt: '2026-09-01',
      views: 150000,
      likes: 7500,
      commentCount: 1200,
    });
    expect(stats[1]).toMatchObject({
      videoId: 'fallback-id',
      channelTitle: 'CS Channel',
      views: 25000,
    });
  });

  it('fetches up to 50 filtered top comments via Keyless InnerTube across continuations', async () => {
    const page1Threads = [
      { comment: { content: { toString: () => 'Too short' }, like_count: '5' } },
      ...Array.from({ length: 30 }, (_, i) => ({
        comment: {
          content: { toString: () => `Detailed student feedback number ${i + 1} on recursion` },
          like_count: String(i + 1),
        },
      })),
    ];
    const page2Threads = Array.from({ length: 30 }, (_, i) => ({
      comment: {
        content: { toString: () => `Continuation comment number ${i + 31} with examples` },
        like_count: '1.1K',
      },
    }));

    const mockClient: InnertubeClientLike = {
      async getInfo() {
        return {};
      },
      async getBasicInfo() {
        return {};
      },
      async getComments() {
        return {
          contents: page1Threads,
          has_continuation: true,
          async getContinuation() {
            return {
              contents: page2Threads,
              has_continuation: false,
            };
          },
        };
      },
    };

    const comments = await fetchTop50CommentsKeyless('vid-1', async () => mockClient);
    expect(comments).toHaveLength(50);
    expect(comments[0]).toEqual({
      likes: 1,
      text: 'Detailed student feedback number 1 on recursion',
    });
    expect(comments[49]?.likes).toBe(1100);
  });
});

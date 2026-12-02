import { describe, expect, it } from 'vitest';
import {
  calculateHybridScore,
  calculateMetricScore,
  selectTopCandidates,
} from '../src/core/scoring';
import type { VideoStats } from '../src/types';

const NOW = Date.UTC(2026, 11, 2);

describe('Approach A scoring & hybrid combination', () => {
  it('returns 0 when views are 0', () => {
    const stats: VideoStats = {
      videoId: 'v0',
      title: 'Zero Views',
      channelTitle: 'Test',
      publishedAt: '2026-10-01T00:00:00Z',
      views: 0,
      likes: 0,
      commentCount: 0,
    };
    expect(calculateMetricScore(stats, NOW)).toBe(0);
  });

  it('scores high-engagement recent study videos significantly higher than low-engagement older ones', () => {
    const strongRecent: VideoStats = {
      videoId: 'v1',
      title: 'React Deep Dive',
      channelTitle: 'Great Teacher',
      publishedAt: '2026-09-15T00:00:00Z',
      views: 100_000,
      likes: 5_500,
      commentCount: 500,
    };
    const weakOld: VideoStats = {
      videoId: 'v2',
      title: 'Quick Overview',
      channelTitle: 'Random',
      publishedAt: '2019-01-01T00:00:00Z',
      views: 100_000,
      likes: 600,
      commentCount: 40,
    };

    const scoreStrong = calculateMetricScore(strongRecent, NOW);
    const scoreWeak = calculateMetricScore(weakOld, NOW);
    expect(scoreStrong).toBeGreaterThanOrEqual(8.5);
    expect(scoreWeak).toBeLessThan(4.5);
    expect(scoreStrong).toBeGreaterThan(scoreWeak);
  });

  it('selects top 3-5 candidates sorted descending by metricScore (default top 4)', () => {
    const videos: VideoStats[] = [1, 2, 3, 4, 5, 6].map((n) => ({
      videoId: `id-${n}`,
      title: `Video ${n}`,
      channelTitle: 'Chan',
      publishedAt: '2026-10-01T00:00:00Z',
      views: 100_000,
      likes: n * 900,
      commentCount: n * 60,
    }));

    const defaultTop = selectTopCandidates(videos, undefined, NOW);
    expect(defaultTop).toHaveLength(4);
    expect(defaultTop.map((c) => c.videoId)).toEqual(['id-6', 'id-5', 'id-4', 'id-3']);
    expect(defaultTop[0]?.metricScore).toBeGreaterThanOrEqual(defaultTop[1]?.metricScore ?? 0);

    // Clamps limit to [3, 5]
    expect(selectTopCandidates(videos, 1, NOW)).toHaveLength(3);
    expect(selectTopCandidates(videos, 10, NOW)).toHaveLength(5);
  });

  it('computes (0.35 * metricScore) + (0.65 * aiScore) rounded to 1 decimal place', () => {
    expect(calculateHybridScore(8.0, 9.0)).toBe(8.7); // 2.8 + 5.85 = 8.65 -> 8.7
    expect(calculateHybridScore(10.0, 10.0)).toBe(10);
    expect(calculateHybridScore(0, 1)).toBe(0.7); // 0 + 0.65 -> 0.7
  });
});

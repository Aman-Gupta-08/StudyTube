import type { VideoStats } from '../types';

const APPROACH_A_WEIGHT = 0.35;
const APPROACH_B_WEIGHT = 0.65;

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.min(max, Math.max(min, value));
}

export function roundOneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * Approach A quantitative score (0.0 - 10.0) combining:
 * - Like-to-View ratio (55% weight)
 * - Comment engagement rate (20% weight)
 * - Recency & sample confidence (25% weight)
 */
export function calculateMetricScore(
  stats: VideoStats,
  nowMs: number = Date.now(),
): number {
  const views = Math.max(0, stats.views);
  const likes = Math.max(0, stats.likes);
  const comments = Math.max(0, stats.commentCount);

  if (views === 0) {
    return 0;
  }

  // Educational videos with >= 5% like-to-view ratio are top tier
  const likeRatio = likes / views;
  const likeScore = clamp((likeRatio / 0.05) * 10, 0, 10);

  // Comment rate >= 0.4% indicates active learner discussion
  const commentRatio = comments / views;
  const commentScore = clamp((commentRatio / 0.004) * 10, 0, 10);

  // Recency score: 10 for <= 6 months old, tapers smoothly down to 4.0 at 5+ years
  const publishedMs = Date.parse(stats.publishedAt);
  let recencyScore = 6.5;
  if (!Number.isNaN(publishedMs)) {
    const ageYears = Math.max(0, (nowMs - publishedMs) / (1000 * 60 * 60 * 24 * 365.25));
    if (ageYears <= 0.5) {
      recencyScore = 10;
    } else if (ageYears <= 5) {
      recencyScore = 10 - ((ageYears - 0.5) / 4.5) * 6;
    } else {
      recencyScore = 4;
    }
  }

  // Confidence factor: prevent 10-view videos with 1 like from dominating
  const viewConfidence = clamp(Math.log10(views + 1) / 4, 0.35, 1);

  const rawScore =
    (likeScore * 0.55 + commentScore * 0.2 + recencyScore * 0.25) * viewConfidence;

  return roundOneDecimal(clamp(rawScore, 0, 10));
}

export const calculateApproachAScore = calculateMetricScore;

export interface ScoredVideoCandidate extends VideoStats {
  metricScore: number;
}

/**
 * Selects the Top 3-5 candidates from Stage 1 (Approach A) for Stage 2 LLM evaluation.
 */
export function selectTopCandidates(
  videos: VideoStats[],
  limit: number = 4,
  nowMs: number = Date.now(),
): ScoredVideoCandidate[] {
  const cappedLimit = Math.round(clamp(limit, 3, 5));
  return videos
    .map((video) => ({
      ...video,
      metricScore: calculateMetricScore(video, nowMs),
    }))
    .sort((a, b) => b.metricScore - a.metricScore)
    .slice(0, cappedLimit);
}

/**
 * Computes the hybrid 10-point score:
 * Final Score = (0.35 * Approach A Score) + (0.65 * Approach B AI Score)
 */
export function calculateHybridScore(metricScore: number, aiScore: number): number {
  const safeMetric = clamp(metricScore, 0, 10);
  const safeAi = clamp(aiScore, 1, 10);
  return roundOneDecimal(
    clamp(APPROACH_A_WEIGHT * safeMetric + APPROACH_B_WEIGHT * safeAi, 0, 10),
  );
}

export const computeHybridScore = calculateHybridScore;

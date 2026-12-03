import { Innertube } from 'youtubei.js/web';
import type { FilteredComment, VideoStats } from '../types';

const YOUTUBE_API_BASE = 'https://www.googleapis.com/youtube/v3';
const MAX_COMMENTS_PER_VIDEO = 50;
const MIN_COMMENT_LENGTH = 16;
const KEYLESS_STATS_CONCURRENCY = 4;
const MAX_KEYLESS_COMMENT_PAGES = 3;

export interface InnertubeVideoInfoLike {
  basic_info?: {
    id?: string;
    title?: string;
    author?: string;
    channel?: { name?: string } | null;
    publish_date?: string | null;
    upload_date?: string | null;
    view_count?: number;
    like_count?: number;
  };
  primary_info?: {
    published?: { toString(): string };
  } | null;
  comments_entry_point_header?: {
    comment_count?: { toString(): string };
  } | null;
}

export interface InnertubeCommentsPageLike {
  contents?: Array<{
    comment?: {
      content?: { toString(): string };
      like_count?: string;
    } | null;
  }>;
  has_continuation?: boolean;
  getContinuation?: () => Promise<InnertubeCommentsPageLike>;
}

export interface InnertubeClientLike {
  getInfo(videoId: string): Promise<InnertubeVideoInfoLike>;
  getBasicInfo(videoId: string): Promise<InnertubeVideoInfoLike>;
  getComments(
    videoId: string,
    sortBy?: 'TOP_COMMENTS' | 'NEWEST_FIRST',
  ): Promise<InnertubeCommentsPageLike>;
}

let innertubeClient: InnertubeClientLike | null = null;
let innertubeInitPromise: Promise<InnertubeClientLike> | null = null;

export async function getInnertubeClient(): Promise<InnertubeClientLike> {
  if (innertubeClient) {
    return innertubeClient;
  }
  if (innertubeInitPromise) {
    return innertubeInitPromise;
  }

  innertubeInitPromise = Innertube.create({
    fetch: globalThis.fetch.bind(globalThis),
    generate_session_locally: true,
    retrieve_player: false,
  }).then((client) => {
    innertubeClient = client as unknown as InnertubeClientLike;
    return innertubeClient;
  });

  try {
    return await innertubeInitPromise;
  } finally {
    innertubeInitPromise = null;
  }
}

interface YouTubeVideosListItem {
  id?: string;
  snippet?: {
    title?: string;
    channelTitle?: string;
    publishedAt?: string;
  };
  statistics?: {
    viewCount?: string;
    likeCount?: string;
    commentCount?: string;
  };
}

interface YouTubeVideosListResponse {
  items?: YouTubeVideosListItem[];
  error?: {
    code?: number;
    message?: string;
  };
}

export interface RawYouTubeCommentThread {
  snippet?: {
    topLevelComment?: {
      snippet?: {
        textDisplay?: string;
        textOriginal?: string;
        likeCount?: number;
      };
    };
  };
}

interface YouTubeCommentThreadsResponse {
  items?: RawYouTubeCommentThread[];
  error?: {
    code?: number;
    message?: string;
    errors?: Array<{ reason?: string }>;
  };
}

export class YouTubeApiError extends Error {
  readonly status: number;
  readonly reason?: string;

  constructor(message: string, status: number, reason?: string) {
    super(message);
    this.name = 'YouTubeApiError';
    this.status = status;
    this.reason = reason;
  }
}

function parseIntSafe(value: string | undefined): number {
  if (!value) return 0;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

export function parseCompactCount(raw: string | number | null | undefined): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw >= 0 ? Math.round(raw) : 0;
  }
  if (typeof raw !== 'string') return 0;
  const cleaned = raw.trim().replace(/,/g, '').toUpperCase();
  if (!cleaned) return 0;

  const match = cleaned.match(/^([\d.]+)\s*([KMB])?$/);
  if (!match) {
    const digits = cleaned.replace(/[^\d]/g, '');
    return digits ? parseIntSafe(digits) : 0;
  }

  const base = Number.parseFloat(match[1] ?? '0');
  if (!Number.isFinite(base) || base < 0) return 0;

  const suffix = match[2];
  const multiplier =
    suffix === 'K' ? 1_000 : suffix === 'M' ? 1_000_000 : suffix === 'B' ? 1_000_000_000 : 1;
  return Math.round(base * multiplier);
}

export function normalizeCommentText(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

export function cleanAndFilterComments(
  items: RawYouTubeCommentThread[],
  maxComments: number = MAX_COMMENTS_PER_VIDEO,
): FilteredComment[] {
  const limit = Math.min(Math.max(1, maxComments), MAX_COMMENTS_PER_VIDEO);
  const filtered: FilteredComment[] = [];

  for (const item of items) {
    if (filtered.length >= limit) {
      break;
    }

    const snippet = item.snippet?.topLevelComment?.snippet;
    const rawText = snippet?.textOriginal ?? snippet?.textDisplay ?? '';
    const cleaned = normalizeCommentText(rawText);

    if (cleaned.length < MIN_COMMENT_LENGTH) {
      continue;
    }

    filtered.push({
      likes: Math.max(0, Number(snippet?.likeCount ?? 0) || 0),
      text: cleaned,
    });
  }

  return filtered;
}

function mapInnertubeInfoToVideoStats(
  videoId: string,
  info: InnertubeVideoInfoLike,
): VideoStats {
  const basic = info.basic_info;
  const commentCountStr = info.comments_entry_point_header?.comment_count?.toString();
  const publishedFallback = info.primary_info?.published?.toString() ?? '';

  return {
    videoId: basic?.id || videoId,
    title: basic?.title?.trim() || 'Untitled Video',
    channelTitle:
      basic?.channel?.name?.trim() || basic?.author?.trim() || 'Unknown Channel',
    publishedAt: basic?.publish_date || basic?.upload_date || publishedFallback,
    views: parseCompactCount(basic?.view_count),
    likes: parseCompactCount(basic?.like_count),
    commentCount: parseCompactCount(commentCountStr),
  };
}

/**
 * Fallback GET-based metadata extractor from YouTube watch HTML (never sends an Origin header).
 */
export async function fetchVideoStatsFromWatchHtml(
  videoId: string,
  fetcher: typeof fetch = fetch,
): Promise<VideoStats> {
  const response = await fetcher(
    `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`,
    {
      method: 'GET',
      headers: { 'Accept-Language': 'en-US,en;q=0.9' },
    },
  );
  if (!response.ok) {
    throw new Error(`Watch HTML fetch failed (${response.status})`);
  }
  const html = await response.text();
  const playerMatch = html.match(
    /var ytInitialPlayerResponse\s*=\s*(\{.+?\});<\/script>/,
  );
  if (!playerMatch?.[1]) {
    throw new Error('ytInitialPlayerResponse missing in watch HTML');
  }

  const player = JSON.parse(playerMatch[1]) as {
    videoDetails?: {
      videoId?: string;
      title?: string;
      author?: string;
      viewCount?: string;
    };
    microformat?: {
      playerMicroformatRenderer?: {
        publishDate?: string;
        ownerChannelName?: string;
      };
    };
  };

  const dataMatch = html.match(/var ytInitialData\s*=\s*(\{.+?\});<\/script>/);
  const dataStr = dataMatch?.[1] ?? '';
  const likeMatch = dataStr.match(/"iconName":"LIKE","title":"([^"]+)"/);
  const commentMatch = dataStr.match(/"contextualInfo":\{"runs":\[\{"text":"([^"]+)"/);

  return {
    videoId: player.videoDetails?.videoId || videoId,
    title: player.videoDetails?.title?.trim() || 'Untitled Video',
    channelTitle:
      player.videoDetails?.author?.trim() ||
      player.microformat?.playerMicroformatRenderer?.ownerChannelName?.trim() ||
      'Unknown Channel',
    publishedAt: player.microformat?.playerMicroformatRenderer?.publishDate ?? '',
    views: parseCompactCount(player.videoDetails?.viewCount),
    likes: parseCompactCount(likeMatch?.[1]),
    commentCount: parseCompactCount(commentMatch?.[1]),
  };
}

/**
 * Keyless InnerTube batch stats fetcher via youtubei.js/web (getInfo -> getBasicInfo -> watch HTML fallback).
 */
export async function fetchVideoStatsKeyless(
  videoIds: string[],
  clientProvider: () => Promise<InnertubeClientLike> = getInnertubeClient,
): Promise<VideoStats[]> {
  const uniqueIds = Array.from(new Set(videoIds.map((id) => id.trim()).filter(Boolean)));
  if (uniqueIds.length === 0) {
    return [];
  }

  let client: InnertubeClientLike | null = null;
  try {
    client = await clientProvider();
  } catch {
    client = null;
  }

  const results: VideoStats[] = [];

  for (let i = 0; i < uniqueIds.length; i += KEYLESS_STATS_CONCURRENCY) {
    const batch = uniqueIds.slice(i, i + KEYLESS_STATS_CONCURRENCY);
    const settled = await Promise.allSettled(
      batch.map(async (videoId) => {
        if (client) {
          try {
            const fullInfo = await client.getInfo(videoId);
            return mapInnertubeInfoToVideoStats(videoId, fullInfo);
          } catch {
            try {
              const basicInfo = await client.getBasicInfo(videoId);
              return mapInnertubeInfoToVideoStats(videoId, basicInfo);
            } catch {
              // Fall through to GET watch HTML fallback
            }
          }
        }
        return fetchVideoStatsFromWatchHtml(videoId);
      }),
    );

    for (const outcome of settled) {
      if (outcome.status === 'fulfilled') {
        results.push(outcome.value);
      }
    }
  }

  if (results.length === 0 && uniqueIds.length > 0) {
    throw new Error('Unable to fetch video metadata from YouTube.');
  }

  return results;
}

/**
 * Keyless InnerTube top-50 comment fetcher via innertube.getComments(videoId, 'TOP_COMMENTS').
 */
export async function fetchTop50CommentsKeyless(
  videoId: string,
  clientProvider: () => Promise<InnertubeClientLike> = getInnertubeClient,
): Promise<FilteredComment[]> {
  try {
    const client = await clientProvider();
    let page = await client.getComments(videoId, 'TOP_COMMENTS');
    const collected: FilteredComment[] = [];

    for (let pageIdx = 0; pageIdx < MAX_KEYLESS_COMMENT_PAGES; pageIdx += 1) {
      for (const thread of page.contents ?? []) {
        if (collected.length >= MAX_COMMENTS_PER_VIDEO) {
          return collected;
        }
        const rawText = thread.comment?.content?.toString() ?? '';
        const cleaned = normalizeCommentText(rawText);
        if (cleaned.length < MIN_COMMENT_LENGTH) {
          continue;
        }
        collected.push({
          likes: parseCompactCount(thread.comment?.like_count),
          text: cleaned,
        });
      }

      if (
        collected.length >= MAX_COMMENTS_PER_VIDEO ||
        !page.has_continuation ||
        typeof page.getContinuation !== 'function'
      ) {
        break;
      }

      page = await page.getContinuation();
    }

    return collected;
  } catch {
    // Gracefully return [] if comments are disabled or InnerTube rejects a video
    return [];
  }
}

export async function fetchVideoStatsBatch(
  videoIds: string[],
  apiKey: string,
  fetcher: typeof fetch = fetch,
): Promise<VideoStats[]> {
  const uniqueIds = Array.from(new Set(videoIds.map((id) => id.trim()).filter(Boolean)));
  if (uniqueIds.length === 0) {
    return [];
  }

  const results: VideoStats[] = [];
  // YouTube Data API videos.list accepts up to 50 IDs per request
  for (let i = 0; i < uniqueIds.length; i += 50) {
    const batch = uniqueIds.slice(i, i + 50);
    const url = new URL(`${YOUTUBE_API_BASE}/videos`);
    url.searchParams.set('part', 'statistics,snippet');
    url.searchParams.set('id', batch.join(','));
    url.searchParams.set('key', apiKey);

    const response = await fetcher(url.toString());
    const payload = (await response.json()) as YouTubeVideosListResponse;

    if (!response.ok || payload.error) {
      throw new YouTubeApiError(
        payload.error?.message || `YouTube videos.list failed (${response.status})`,
        response.status,
      );
    }

    for (const item of payload.items ?? []) {
      if (!item.id) continue;
      results.push({
        videoId: item.id,
        title: item.snippet?.title ?? 'Untitled Video',
        channelTitle: item.snippet?.channelTitle ?? 'Unknown Channel',
        publishedAt: item.snippet?.publishedAt ?? '',
        views: parseIntSafe(item.statistics?.viewCount),
        likes: parseIntSafe(item.statistics?.likeCount),
        commentCount: parseIntSafe(item.statistics?.commentCount),
      });
    }
  }

  return results;
}

export const fetchVideoStats = fetchVideoStatsBatch;

export async function fetchTop50Comments(
  videoId: string,
  apiKey: string,
  fetcher: typeof fetch = fetch,
): Promise<FilteredComment[]> {
  const url = new URL(`${YOUTUBE_API_BASE}/commentThreads`);
  url.searchParams.set('part', 'snippet');
  url.searchParams.set('videoId', videoId);
  url.searchParams.set('maxResults', String(MAX_COMMENTS_PER_VIDEO));
  url.searchParams.set('order', 'relevance');
  url.searchParams.set('textFormat', 'plainText');
  url.searchParams.set('key', apiKey);

  const response = await fetcher(url.toString());
  const payload = (await response.json()) as YouTubeCommentThreadsResponse;

  if (!response.ok || payload.error) {
    const reason = payload.error?.errors?.[0]?.reason;
    // Comments disabled on a video should degrade gracefully, not fail the batch
    if (response.status === 403 && reason === 'commentsDisabled') {
      return [];
    }
    throw new YouTubeApiError(
      payload.error?.message || `YouTube commentThreads.list failed (${response.status})`,
      response.status,
      reason,
    );
  }

  return cleanAndFilterComments(payload.items ?? [], MAX_COMMENTS_PER_VIDEO);
}

export const fetchTopComments = fetchTop50Comments;

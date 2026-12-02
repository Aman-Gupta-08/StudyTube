import type { FilteredComment, VideoStats } from '../types';

const YOUTUBE_API_BASE = 'https://www.googleapis.com/youtube/v3';
const MAX_COMMENTS_PER_VIDEO = 50;
const MIN_COMMENT_LENGTH = 16;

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

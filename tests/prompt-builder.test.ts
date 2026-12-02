import { describe, expect, it } from 'vitest';
import {
  buildEvaluationPrompt,
  parseAndValidateAIResponse,
} from '../src/core/prompt-builder';
import {
  cleanAndFilterComments,
  fetchTop50Comments,
  fetchVideoStatsBatch,
} from '../src/core/youtube-api';

describe('YouTube API helpers, comment filtering, and prompt builder', () => {
  it('fetches batch video stats via videos.list', async () => {
    let requestedUrl = '';
    const stats = await fetchVideoStatsBatch(['vidA', 'vidB', 'vidA'], 'key-123', async (input) => {
      requestedUrl = String(input);
      return new Response(
        JSON.stringify({
          items: [
            {
              id: 'vidA',
              snippet: {
                title: 'Graph Algorithms',
                channelTitle: 'CS Academy',
                publishedAt: '2026-08-01T00:00:00Z',
              },
              statistics: { viewCount: '50000', likeCount: '2500', commentCount: '180' },
            },
          ],
        }),
        { status: 200 },
      );
    });

    expect(requestedUrl).toContain('/videos?');
    expect(requestedUrl).toContain('id=vidA%2CvidB');
    expect(stats).toHaveLength(1);
    expect(stats[0]).toMatchObject({
      videoId: 'vidA',
      views: 50000,
      likes: 2500,
      commentCount: 180,
    });
  });

  it('fetches top 50 comments via commentThreads.list and filters length <= 15', async () => {
    let requestedUrl = '';
    const comments = await fetchTop50Comments('vidA', 'key-123', async (input) => {
      requestedUrl = String(input);
      return new Response(
        JSON.stringify({
          items: [
            { snippet: { topLevelComment: { snippet: { textOriginal: 'short', likeCount: 5 } } } },
            {
              snippet: {
                topLevelComment: {
                  snippet: {
                    textOriginal: 'Clear step-by-step explanation of Dijkstra algorithm.',
                    likeCount: 42,
                  },
                },
              },
            },
          ],
        }),
        { status: 200 },
      );
    });

    expect(requestedUrl).toContain('maxResults=50');
    expect(requestedUrl).toContain('order=relevance');
    expect(requestedUrl).toContain('textFormat=plainText');
    expect(comments).toEqual([
      { likes: 42, text: 'Clear step-by-step explanation of Dijkstra algorithm.' },
    ]);
  });

  it('filters out short comments (<= 15 chars), normalizes whitespace, and caps at 50', () => {
    const rawComments = [
      { snippet: { topLevelComment: { snippet: { textOriginal: 'nice!', likeCount: 10 } } } },
      { snippet: { topLevelComment: { snippet: { textOriginal: '123456789012345', likeCount: 2 } } } }, // 15 chars -> excluded
      ...Array.from({ length: 60 }, (_, idx) => ({
        snippet: {
          topLevelComment: {
            snippet: {
              textOriginal: `Very clear explanation\n  on step ${idx + 1}!`,
              likeCount: idx,
            },
          },
        },
      })),
    ];

    const filtered = cleanAndFilterComments(rawComments, 50);
    expect(filtered).toHaveLength(50);
    expect(filtered[0]?.text).toBe('Very clear explanation on step 1!');
    expect(filtered.every((c) => c.text.length > 15)).toBe(true);
  });

  it('builds deterministic prompt containing video metadata and comments', () => {
    const prompt = buildEvaluationPrompt(
      {
        title: 'TypeScript Generics Explained',
        channelTitle: 'Matt Pocock',
        publishedAt: '2026-02-10T00:00:00Z',
      },
      [{ likes: 120, text: 'Best explanation of conditional types I have ever watched.' }],
    );

    expect(prompt).toContain('Video Title: TypeScript Generics Explained');
    expect(prompt).toContain('[120 likes] Best explanation of conditional types');
    expect(prompt).toContain('"aiScore"');
  });

  it('parses fenced or prose-wrapped JSON and clamps aiScore between 1 and 10', () => {
    const raw = `Here is the evaluation:\n\`\`\`json\n{
      "aiScore": 14.4,
      "verdict": "Best for Deep Understanding",
      "pros": ["Clear diagrams", "Great real-world examples", "Good pacing", "Extra item"],
      "warnings": "None"
    }\n\`\`\``;

    const parsed = parseAndValidateAIResponse(raw);
    expect(parsed.aiScore).toBe(10);
    expect(parsed.verdict).toBe('Best for Deep Understanding');
    expect(parsed.pros).toHaveLength(3);
    expect(parsed.warnings).toBe('None');
  });

  it('clamps low aiScore to 1.0 and throws on invalid JSON', () => {
    const low = parseAndValidateAIResponse(
      JSON.stringify({ aiScore: -3, verdict: 'Outdated tutorial', pros: ['Short'], warnings: 'Deprecated API' }),
    );
    expect(low.aiScore).toBe(1);
    expect(low.warnings).toBe('Deprecated API');

    expect(() => parseAndValidateAIResponse('not json at all')).toThrow();
  });
});

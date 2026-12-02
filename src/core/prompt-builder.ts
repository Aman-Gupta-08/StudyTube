import type { AIAnalysisResult, FilteredComment, VideoStats } from '../types';
import { clamp, roundOneDecimal } from './scoring';

const MAX_COMMENTS_IN_PROMPT = 50;
const MAX_SINGLE_COMMENT_CHARS = 240;
const MAX_TOTAL_COMMENTS_CHARS = 6000;

function truncateText(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars - 3).trimEnd()}...`;
}

/**
 * Builds a compact, deterministic prompt (~1,800 tokens max) for local Ollama or WebLLM.
 */
export function buildEvaluationPrompt(
  video: Pick<VideoStats, 'title' | 'channelTitle' | 'publishedAt'>,
  comments: FilteredComment[],
): string {
  const lines: string[] = [];
  let charBudget = 0;

  for (const comment of comments.slice(0, MAX_COMMENTS_IN_PROMPT)) {
    const snippet = truncateText(comment.text, MAX_SINGLE_COMMENT_CHARS);
    const line = `- [${comment.likes} likes] ${snippet}`;
    if (charBudget + line.length > MAX_TOTAL_COMMENTS_CHARS) {
      break;
    }
    lines.push(line);
    charBudget += line.length;
  }

  const commentsSection =
    lines.length > 0
      ? lines.join('\n')
      : '- No viewer comments available. Judge conservatively based on title metadata only.';

  return [
    'You are evaluating a YouTube study/tutorial video based on student comments.',
    'Return ONLY valid JSON matching this exact schema:',
    '{"aiScore": <number 1.0-10.0>, "verdict": "<max 6 words>", "pros": ["<strength 1>", "<strength 2>"], "warnings": "<red flag or None>"}',
    '',
    'Scoring rubric:',
    '- 8.5-10.0: Students praise clarity, deep understanding, working examples, accurate pacing.',
    '- 6.0-8.4: Helpful overview or decent explanation with minor gaps or fast pacing.',
    '- 1.0-5.9: Outdated code/methods, missing steps, confusing audio, or clickbait complaints.',
    '',
    `Video Title: ${video.title}`,
    `Channel: ${video.channelTitle}`,
    `Published: ${video.publishedAt || 'Unknown'}`,
    '',
    'Top Student Comments:',
    commentsSection,
  ].join('\n');
}

function extractJsonObjectString(raw: string): string {
  const trimmed = raw.trim();
  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  const candidate = fencedMatch?.[1]?.trim() ?? trimmed;

  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return candidate.slice(firstBrace, lastBrace + 1);
  }
  return candidate;
}

export function parseAndValidateAIResponse(rawText: string): AIAnalysisResult {
  const jsonText = extractJsonObjectString(rawText);
  let parsed: Record<string, unknown>;

  try {
    const value: unknown = JSON.parse(jsonText);
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new Error('Response JSON is not an object');
    }
    parsed = value as Record<string, unknown>;
  } catch (err) {
    throw new Error(
      `Failed to parse LLM JSON output: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  const rawScore = Number(parsed.aiScore);
  if (!Number.isFinite(rawScore)) {
    throw new Error('Missing or non-numeric aiScore in LLM JSON output');
  }
  const aiScore = roundOneDecimal(clamp(rawScore, 1, 10));

  const rawVerdict =
    typeof parsed.verdict === 'string' ? parsed.verdict.replace(/\s+/g, ' ').trim() : '';
  const verdict =
    rawVerdict.length > 0
      ? truncateText(rawVerdict, 64)
      : aiScore >= 8
        ? 'Clear and helpful study pick'
        : aiScore >= 6
          ? 'Decent overview with caveats'
          : 'Mixed student feedback';

  const prosList = Array.isArray(parsed.pros)
    ? parsed.pros
        .filter((item): item is string => typeof item === 'string')
        .map((item) => truncateText(item.replace(/\s+/g, ' ').trim(), 120))
        .filter((item) => item.length > 0)
        .slice(0, 3)
    : [];

  const pros =
    prosList.length > 0 ? prosList : ['Helpful discussion in viewer comments'];

  let warnings = 'None';
  if (typeof parsed.warnings === 'string') {
    const cleanedWarning = parsed.warnings.replace(/\s+/g, ' ').trim();
    if (cleanedWarning.length > 0 && cleanedWarning.toLowerCase() !== 'none') {
      warnings = truncateText(cleanedWarning, 140);
    }
  } else if (Array.isArray(parsed.warnings)) {
    const joined = parsed.warnings
      .filter((item): item is string => typeof item === 'string')
      .map((item) => item.trim())
      .filter((item) => item.length > 0 && item.toLowerCase() !== 'none')
      .join('; ');
    if (joined.length > 0) {
      warnings = truncateText(joined, 140);
    }
  }

  return {
    aiScore,
    verdict,
    pros,
    warnings,
  };
}

import type {
  AIAnalysisResult,
  EvaluatedVideoRecord,
  OffscreenWebLLMInferResponse,
} from '../types';
import { parseAndValidateAIResponse } from './prompt-builder';
import { calculateHybridScore, roundOneDecimal } from './scoring';

export const OLLAMA_BASE_URL = 'http://localhost:11434';
export const OLLAMA_PROBE_TIMEOUT_MS = 1000;

export interface OllamaProbeResult {
  available: boolean;
  corsBlocked: boolean;
  model: string | null;
}

interface OllamaTagsResponse {
  models?: Array<{
    name?: string;
    model?: string;
  }>;
}

interface OllamaChatResponse {
  message?: {
    content?: string;
  };
}

export class OllamaCorsError extends Error {
  constructor(message = 'Ollama returned 403 Forbidden (OLLAMA_ORIGINS CORS policy)') {
    super(message);
    this.name = 'OllamaCorsError';
  }
}

const PREFERRED_MODEL_PREFIXES = ['llama3.2', 'qwen2.5', 'llama3.1', 'mistral', 'gemma2'];

export function pickPreferredOllamaModel(models: string[]): string | null {
  const cleaned = models.map((m) => m.trim()).filter(Boolean);
  if (cleaned.length === 0) return null;

  for (const prefix of PREFERRED_MODEL_PREFIXES) {
    const match = cleaned.find((name) => name.toLowerCase().startsWith(prefix));
    if (match) return match;
  }
  return cleaned[0] ?? null;
}

/**
 * Probes http://localhost:11434/api/tags with a strict 1,000ms AbortController timeout.
 */
export async function probeOllama(
  fetcher: typeof fetch = fetch,
  timeoutMs: number = OLLAMA_PROBE_TIMEOUT_MS,
): Promise<OllamaProbeResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetcher(`${OLLAMA_BASE_URL}/api/tags`, {
      method: 'GET',
      signal: controller.signal,
    });

    if (response.status === 403) {
      return { available: false, corsBlocked: true, model: null };
    }

    if (!response.ok) {
      return { available: false, corsBlocked: false, model: null };
    }

    const payload = (await response.json()) as OllamaTagsResponse;
    const modelNames = (payload.models ?? [])
      .map((item) => item.name ?? item.model ?? '')
      .filter(Boolean);
    const chosen = pickPreferredOllamaModel(modelNames);

    return {
      available: chosen !== null,
      corsBlocked: false,
      model: chosen,
    };
  } catch {
    return { available: false, corsBlocked: false, model: null };
  } finally {
    clearTimeout(timer);
  }
}

export async function probeOllamaModel(
  fetcher: typeof fetch = fetch,
  timeoutMs: number = OLLAMA_PROBE_TIMEOUT_MS,
): Promise<string | null> {
  const result = await probeOllama(fetcher, timeoutMs);
  return result.available ? result.model : null;
}

export async function inferWithOllama(
  prompt: string,
  modelName: string,
  fetcher: typeof fetch = fetch,
): Promise<AIAnalysisResult> {
  const response = await fetcher(`${OLLAMA_BASE_URL}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: modelName,
      messages: [
        {
          role: 'system',
          content:
            'You are a strict JSON generator evaluating educational YouTube videos. Respond only with a single JSON object.',
        },
        {
          role: 'user',
          content: prompt,
        },
      ],
      format: 'json',
      stream: false,
      options: {
        temperature: 0.2,
      },
    }),
  });

  if (response.status === 403) {
    throw new OllamaCorsError();
  }

  if (!response.ok) {
    throw new Error(`Ollama /api/chat failed with status ${response.status}`);
  }

  const payload = (await response.json()) as OllamaChatResponse;
  const content = payload.message?.content;
  if (!content) {
    throw new Error('Ollama returned an empty message content');
  }

  return parseAndValidateAIResponse(content);
}

export interface AIRouterDependencies {
  probeOllamaFn?: () => Promise<OllamaProbeResult>;
  inferOllamaFn?: (prompt: string, modelName: string) => Promise<AIAnalysisResult>;
  inferWebLLMFn?: (prompt: string, modelId: string) => Promise<OffscreenWebLLMInferResponse>;
  nowFn?: () => number;
}

export interface EvaluateCandidateOptions {
  videoId: string;
  metricScore: number;
  prompt: string;
  preferredWebLLMModel: string;
  ollamaProbe?: OllamaProbeResult;
}

/**
 * Local-first router: Ollama -> Offscreen WebLLM -> Approach A Metrics Only.
 */
export async function evaluateCandidateWithRouter(
  options: EvaluateCandidateOptions,
  deps: AIRouterDependencies = {},
): Promise<{ record: EvaluatedVideoRecord; ollamaCorsBlocked: boolean }> {
  const probeFn = deps.probeOllamaFn ?? (() => probeOllama());
  const ollamaInferFn = deps.inferOllamaFn ?? ((p, m) => inferWithOllama(p, m));
  const webllmInferFn = deps.inferWebLLMFn;
  const now = (deps.nowFn ?? Date.now)();

  const probe = options.ollamaProbe ?? (await probeFn());
  let corsBlocked = probe.corsBlocked;

  if (probe.available && probe.model) {
    try {
      const aiResult = await ollamaInferFn(options.prompt, probe.model);
      return {
        ollamaCorsBlocked: corsBlocked,
        record: {
          videoId: options.videoId,
          metricScore: options.metricScore,
          finalScore: calculateHybridScore(options.metricScore, aiResult.aiScore),
          aiResult,
          engineUsed: 'ollama',
          modelName: probe.model,
          evaluatedAt: now,
        },
      };
    } catch (err) {
      if (err instanceof OllamaCorsError) {
        corsBlocked = true;
      }
      // Fall through to WebLLM
    }
  }

  if (webllmInferFn) {
    try {
      const webllmResp = await webllmInferFn(options.prompt, options.preferredWebLLMModel);
      if (webllmResp.success && webllmResp.data) {
        return {
          ollamaCorsBlocked: corsBlocked,
          record: {
            videoId: options.videoId,
            metricScore: options.metricScore,
            finalScore: calculateHybridScore(options.metricScore, webllmResp.data.aiScore),
            aiResult: webllmResp.data,
            engineUsed: 'webllm',
            modelName: webllmResp.modelName ?? options.preferredWebLLMModel,
            evaluatedAt: now,
          },
        };
      }
    } catch {
      // Fall through to Metrics Only
    }
  }

  return {
    ollamaCorsBlocked: corsBlocked,
    record: {
      videoId: options.videoId,
      metricScore: options.metricScore,
      finalScore: roundOneDecimal(options.metricScore),
      aiResult: null,
      engineUsed: 'metrics-only',
      modelName: 'Formula v1',
      evaluatedAt: now,
    },
  };
}

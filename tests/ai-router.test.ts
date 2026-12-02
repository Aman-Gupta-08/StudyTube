import { describe, expect, it, vi } from 'vitest';
import {
  OllamaCorsError,
  evaluateCandidateWithRouter,
  probeOllama,
  probeOllamaModel,
} from '../src/core/ai-router';

describe('Local-first AI router fallback chain (Ollama -> WebLLM -> Metrics Only)', () => {
  it('uses Ollama when available and computes hybrid score', async () => {
    const webllmMock = vi.fn();

    const { record, ollamaCorsBlocked } = await evaluateCandidateWithRouter(
      {
        videoId: 'vid-1',
        metricScore: 8.0,
        prompt: 'prompt',
        preferredWebLLMModel: 'Llama-3.2-1B-Instruct-q4f16_1-MLC',
        ollamaProbe: { available: true, corsBlocked: false, model: 'llama3.2:latest' },
      },
      {
        inferOllamaFn: async () => ({
          aiScore: 9.0,
          verdict: 'Clear step-by-step guide',
          pros: ['Great pacing', 'Clean examples'],
          warnings: 'None',
        }),
        inferWebLLMFn: webllmMock,
        nowFn: () => 1700000000000,
      },
    );

    expect(ollamaCorsBlocked).toBe(false);
    expect(webllmMock).not.toHaveBeenCalled();
    expect(record.engineUsed).toBe('ollama');
    expect(record.modelName).toBe('llama3.2:latest');
    expect(record.finalScore).toBe(8.7);
  });

  it('falls back to WebLLM when Ollama returns 403 CORS error', async () => {
    const { record, ollamaCorsBlocked } = await evaluateCandidateWithRouter(
      {
        videoId: 'vid-2',
        metricScore: 7.0,
        prompt: 'prompt',
        preferredWebLLMModel: 'Llama-3.2-1B-Instruct-q4f16_1-MLC',
        ollamaProbe: { available: true, corsBlocked: false, model: 'llama3.2:latest' },
      },
      {
        inferOllamaFn: async () => {
          throw new OllamaCorsError();
        },
        inferWebLLMFn: async () => ({
          success: true,
          modelName: 'Llama-3.2-1B-Instruct-q4f16_1-MLC',
          data: {
            aiScore: 8.5,
            verdict: 'Solid conceptual walkthrough',
            pros: ['Good intuition'],
            warnings: 'None',
          },
        }),
        nowFn: () => 1700000000000,
      },
    );

    expect(ollamaCorsBlocked).toBe(true);
    expect(record.engineUsed).toBe('webllm');
    expect(record.finalScore).toBe(8.0); // 0.35*7 + 0.65*8.5 = 2.45 + 5.525 = 7.975 -> 8.0
  });

  it('gracefully falls back to Metrics Only when Ollama and WebGPU are unavailable', async () => {
    const { record } = await evaluateCandidateWithRouter(
      {
        videoId: 'vid-3',
        metricScore: 8.1,
        prompt: 'prompt',
        preferredWebLLMModel: 'Llama-3.2-1B-Instruct-q4f16_1-MLC',
        ollamaProbe: { available: false, corsBlocked: false, model: null },
      },
      {
        inferWebLLMFn: async () => ({
          success: false,
          errorCode: 'WEBGPU_UNSUPPORTED',
          errorMessage: 'No WebGPU',
        }),
        nowFn: () => 1700000000000,
      },
    );

    expect(record.engineUsed).toBe('metrics-only');
    expect(record.aiResult).toBeNull();
    expect(record.finalScore).toBe(8.1);
    expect(record.modelName).toBe('Formula v1');
  });

  it('probeOllama flags 403 CORS and handles network timeouts cleanly', async () => {
    const forbidden = await probeOllama(
      async () => new Response('Forbidden', { status: 403 }),
      500,
    );
    expect(forbidden).toEqual({ available: false, corsBlocked: true, model: null });

    const networkErr = await probeOllama(async () => {
      throw new Error('ECONNREFUSED');
    }, 500);
    expect(networkErr).toEqual({ available: false, corsBlocked: false, model: null });
  });

  it('probeOllamaModel returns model name on 200 and null on 403/errors', async () => {
    const model = await probeOllamaModel(
      async () =>
        new Response(JSON.stringify({ models: [{ name: 'qwen2.5:3b' }] }), {
          status: 200,
        }),
      1000,
    );
    expect(model).toBe('qwen2.5:3b');

    const corsNull = await probeOllamaModel(
      async () => new Response('Forbidden', { status: 403 }),
      1000,
    );
    expect(corsNull).toBeNull();
  });
});

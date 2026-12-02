import {
  CreateMLCEngine,
  hasModelInCache,
  type InitProgressReport,
  type MLCEngineInterface,
} from '@mlc-ai/web-llm';
import { parseAndValidateAIResponse } from '../../core/prompt-builder';
import type {
  OffscreenWebLLMInferMessage,
  OffscreenWebLLMInferResponse,
  OffscreenWebLLMStatusMessage,
  OffscreenWebLLMStatusResponse,
  WebLLMProgressMessage,
} from '../../types';

let engine: MLCEngineInterface | null = null;
let loadedModelId: string | null = null;
let initializingPromise: Promise<MLCEngineInterface> | null = null;

async function isWebGPUSupported(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !('gpu' in navigator) || !navigator.gpu) {
    return false;
  }
  try {
    const adapter = await navigator.gpu.requestAdapter();
    return adapter !== null;
  } catch {
    return false;
  }
}

function broadcastProgress(report: InitProgressReport): void {
  const message: WebLLMProgressMessage = {
    type: 'WEBLLM_PROGRESS',
    progress: report.progress,
    text: report.text,
  };
  chrome.runtime.sendMessage(message).catch(() => {
    // Ignore when no listeners are active
  });
}

async function getOrCreateEngine(modelId: string): Promise<MLCEngineInterface> {
  if (engine && loadedModelId === modelId) {
    return engine;
  }

  if (initializingPromise) {
    return initializingPromise;
  }

  initializingPromise = (async () => {
    if (engine && loadedModelId !== modelId) {
      await engine.unload();
      engine = null;
      loadedModelId = null;
    }

    const created = await CreateMLCEngine(modelId, {
      initProgressCallback: broadcastProgress,
    });
    engine = created;
    loadedModelId = modelId;
    return created;
  })();

  try {
    return await initializingPromise;
  } finally {
    initializingPromise = null;
  }
}

async function handleInfer(
  message: OffscreenWebLLMInferMessage,
): Promise<OffscreenWebLLMInferResponse> {
  const gpuSupported = await isWebGPUSupported();
  if (!gpuSupported) {
    return {
      success: false,
      errorCode: 'WEBGPU_UNSUPPORTED',
      errorMessage: 'WebGPU is not available in this browser or hardware environment.',
    };
  }

  try {
    const activeEngine = await getOrCreateEngine(message.modelId);
    const completion = await activeEngine.chat.completions.create({
      messages: [
        {
          role: 'system',
          content:
            'You are evaluating an educational YouTube video. Respond strictly with a single valid JSON object.',
        },
        {
          role: 'user',
          content: message.prompt,
        },
      ],
      response_format: { type: 'json_object' },
      temperature: 0.2,
      max_tokens: 260,
    });

    const content = completion.choices[0]?.message?.content ?? '';
    const parsed = parseAndValidateAIResponse(content);
    return {
      success: true,
      data: parsed,
      modelName: message.modelId,
    };
  } catch (err) {
    return {
      success: false,
      errorCode: 'INFERENCE_ERROR',
      errorMessage: err instanceof Error ? err.message : String(err),
    };
  }
}

async function handleStatus(
  message: OffscreenWebLLMStatusMessage,
): Promise<OffscreenWebLLMStatusResponse> {
  const webgpuSupported = await isWebGPUSupported();
  let cachedInBrowser = false;
  try {
    cachedInBrowser = await hasModelInCache(message.modelId);
  } catch {
    cachedInBrowser = false;
  }
  return {
    webgpuSupported,
    cachedInBrowser,
    loaded: engine !== null && loadedModelId === message.modelId,
  };
}

chrome.runtime.onMessage.addListener(
  (
    message: OffscreenWebLLMInferMessage | OffscreenWebLLMStatusMessage,
    _sender,
    sendResponse,
  ) => {
    if (!message || message.target !== 'offscreen-webllm') {
      return false;
    }

    if (message.type === 'INFER') {
      void handleInfer(message).then(sendResponse);
      return true;
    }

    if (message.type === 'STATUS') {
      void handleStatus(message).then(sendResponse);
      return true;
    }

    return false;
  },
);

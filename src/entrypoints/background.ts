import { defineBackground } from 'wxt/utils/define-background';
import {
  evaluateCandidateWithRouter,
  inferWithOllama,
  probeOllama,
  probeOllamaModel as coreProbeOllamaModel,
  type OllamaProbeResult,
} from '../core/ai-router';
import {
  getCachedVideoCount,
  getCachedVideoRecords,
  getExtensionSettings,
  saveCachedVideoRecords,
} from '../core/cache';
import { buildEvaluationPrompt } from '../core/prompt-builder';
import { selectTopCandidates } from '../core/scoring';
import {
  fetchTop50Comments,
  fetchTop50CommentsKeyless,
  fetchVideoStatsBatch,
  fetchVideoStatsKeyless,
  YouTubeApiError,
} from '../core/youtube-api';
import type {
  AnalyzeSearchVideosMessage,
  AnalyzeSearchVideosResponse,
  CandidateStatusMessage,
  EngineDiagnostics,
  EvaluatedVideoRecord,
  OffscreenWebLLMInferMessage,
  OffscreenWebLLMInferResponse,
  OffscreenWebLLMStatusMessage,
  OffscreenWebLLMStatusResponse,
  RuntimeMessage,
  VideoEvaluatedMessage,
  WebLLMProgressMessage,
} from '../types';

const OFFSCREEN_PAGE_PATH = '/offscreen.html';
const KEYLESS_COMMENT_DELAY_MS = 300;
const INNERTUBE_DNR_RULE_IDS = [1001, 1002];

let dnrRuleReady = false;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Rewrites Origin/Referer on extension-initiated InnerTube requests to https://www.youtube.com
 * so YouTube does not reject chrome-extension:// Origin with HTTP 403.
 */
async function ensureInnerTubeHeaderRule(): Promise<void> {
  if (dnrRuleReady) return;
  if (
    typeof chrome === 'undefined' ||
    !chrome.declarativeNetRequest?.updateDynamicRules
  ) {
    return;
  }

  const headerAction: chrome.declarativeNetRequest.RuleAction = {
    type: chrome.declarativeNetRequest.RuleActionType.MODIFY_HEADERS,
    requestHeaders: [
      {
        header: 'Origin',
        operation: chrome.declarativeNetRequest.HeaderOperation.SET,
        value: 'https://www.youtube.com',
      },
      {
        header: 'Referer',
        operation: chrome.declarativeNetRequest.HeaderOperation.SET,
        value: 'https://www.youtube.com/',
      },
    ],
  };

  try {
    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds: INNERTUBE_DNR_RULE_IDS,
      addRules: [
        {
          id: 1001,
          priority: 1,
          action: headerAction,
          condition: {
            urlFilter: '||www.youtube.com/youtubei/',
            excludedInitiatorDomains: ['www.youtube.com', 'youtube.com', 'm.youtube.com'],
            resourceTypes: [
              chrome.declarativeNetRequest.ResourceType.XMLHTTPREQUEST,
              chrome.declarativeNetRequest.ResourceType.OTHER,
            ],
          },
        },
        {
          id: 1002,
          priority: 1,
          action: headerAction,
          condition: {
            urlFilter: '||youtubei.googleapis.com/youtubei/',
            excludedInitiatorDomains: ['www.youtube.com', 'youtube.com', 'm.youtube.com'],
            resourceTypes: [
              chrome.declarativeNetRequest.ResourceType.XMLHTTPREQUEST,
              chrome.declarativeNetRequest.ResourceType.OTHER,
            ],
          },
        },
      ],
    });
    dnrRuleReady = true;
  } catch (err) {
    console.warn('[StudyTube AI] DNR rule setup failed:', err);
  }
}

let offscreenCreationPromise: Promise<void> | null = null;
let inferenceQueue: Promise<unknown> = Promise.resolve();
let lastOllamaCorsBlocked = false;

export async function probeOllamaModel(): Promise<string | null> {
  return coreProbeOllamaModel();
}

function enqueueInference<T>(task: () => Promise<T>): Promise<T> {
  const next = inferenceQueue.then(task, task);
  inferenceQueue = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

async function hasOffscreenDocument(): Promise<boolean> {
  const offscreenUrl = chrome.runtime.getURL(OFFSCREEN_PAGE_PATH);
  if ('getContexts' in chrome.runtime && typeof chrome.runtime.getContexts === 'function') {
    const contexts = await chrome.runtime.getContexts({
      contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
      documentUrls: [offscreenUrl],
    });
    return contexts.length > 0;
  }
  return false;
}

async function ensureOffscreenDocument(): Promise<void> {
  if (await hasOffscreenDocument()) {
    return;
  }
  if (offscreenCreationPromise) {
    return offscreenCreationPromise;
  }

  offscreenCreationPromise = (async () => {
    try {
      await chrome.offscreen.createDocument({
        url: chrome.runtime.getURL(OFFSCREEN_PAGE_PATH),
        reasons: [chrome.offscreen.Reason.WORKERS],
        justification: 'Run @mlc-ai/web-llm WebGPU inference outside service worker.',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.includes('Only a single offscreen document')) {
        throw err;
      }
    }
  })();

  try {
    await offscreenCreationPromise;
  } finally {
    offscreenCreationPromise = null;
  }
}

async function inferWithOffscreenWebLLM(
  prompt: string,
  modelId: string,
): Promise<OffscreenWebLLMInferResponse> {
  await ensureOffscreenDocument();
  const payload: OffscreenWebLLMInferMessage = {
    target: 'offscreen-webllm',
    type: 'INFER',
    modelId,
    prompt,
  };

  for (let attempt = 0; attempt < 6; attempt += 1) {
    try {
      const response = (await chrome.runtime.sendMessage(
        payload,
      )) as OffscreenWebLLMInferResponse;
      if (response) {
        return response;
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.includes('Receiving end does not exist') || attempt === 5) {
        throw err;
      }
    }
    await delay(150);
  }

  return {
    success: false,
    error: 'INFERENCE_ERROR',
    errorCode: 'INFERENCE_ERROR',
    errorMessage: 'Offscreen WebLLM document did not respond.',
  };
}

async function getOffscreenWebLLMStatus(
  modelId: string,
): Promise<OffscreenWebLLMStatusResponse | null> {
  try {
    if (!(await hasOffscreenDocument())) {
      return null;
    }
    const payload: OffscreenWebLLMStatusMessage = {
      target: 'offscreen-webllm',
      type: 'STATUS',
      modelId,
    };
    return (await Promise.race([
      chrome.runtime.sendMessage(payload) as Promise<OffscreenWebLLMStatusResponse>,
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 1000)),
    ])) as OffscreenWebLLMStatusResponse | null;
  } catch {
    return null;
  }
}

async function broadcastToYouTubeTabs(message: WebLLMProgressMessage): Promise<void> {
  try {
    const tabs = await chrome.tabs.query({ url: 'https://www.youtube.com/*' });
    await Promise.all(
      tabs
        .filter((tab): tab is chrome.tabs.Tab & { id: number } => typeof tab.id === 'number')
        .map((tab) => chrome.tabs.sendMessage(tab.id, message).catch(() => undefined)),
    );
  } catch {
    // Ignore tab messaging failures
  }
}

async function handleAnalyzeSearchVideos(
  message: AnalyzeSearchVideosMessage,
  senderTabId?: number,
): Promise<AnalyzeSearchVideosResponse> {
  const settings = await getExtensionSettings();
  if (!settings.autoAnalyzeOnSearch) {
    return {
      success: false,
      results: {},
      errorCode: 'AUTO_ANALYZE_DISABLED',
      errorMessage: 'Auto-analyze is paused in extension settings.',
    };
  }

  const videoIds = Array.from(
    new Set(message.videos.map((v) => v.videoId.trim()).filter(Boolean)),
  ).slice(0, 20);

  if (videoIds.length === 0) {
    return { success: true, results: {}, candidateIds: [] };
  }

  const cachedHits = await getCachedVideoRecords(videoIds);
  const uncachedIds = videoIds.filter((id) => !cachedHits[id]);

  if (uncachedIds.length === 0) {
    return {
      success: true,
      results: cachedHits,
      candidateIds: Object.keys(cachedHits),
    };
  }

  const apiKey = settings.youtubeApiKey.trim();
  const useKeyless = apiKey.length === 0;

  try {
    if (useKeyless) {
      await ensureInnerTubeHeaderRule();
    }

    // Stage 1: Approach A quantitative scoring (Keyless InnerTube by default, or API v3 override)
    const statsList = useKeyless
      ? await fetchVideoStatsKeyless(uncachedIds)
      : await fetchVideoStatsBatch(uncachedIds, apiKey);
    const topCandidates = selectTopCandidates(statsList, settings.topCandidatesCount);
    const candidateIds = topCandidates.map((item) => item.videoId);

    if (typeof senderTabId === 'number' && candidateIds.length > 0) {
      const candidateStatus: CandidateStatusMessage = {
        type: 'CANDIDATE_STATUS',
        candidateIds,
        candidates: topCandidates.map((item) => ({
          videoId: item.videoId,
          metricScore: item.metricScore,
        })),
      };
      chrome.tabs.sendMessage(senderTabId, candidateStatus).catch(() => undefined);
    }

    // Probe Ollama once per search batch (1,000ms timeout)
    const ollamaProbe: OllamaProbeResult = await probeOllama();
    if (ollamaProbe.corsBlocked) {
      lastOllamaCorsBlocked = true;
    } else if (ollamaProbe.available) {
      lastOllamaCorsBlocked = false;
    }

    // Stage 2: Sequential single-queue execution over Top 3-5 candidates
    const newlyEvaluated: Record<string, EvaluatedVideoRecord> = {};
    for (let idx = 0; idx < topCandidates.length; idx += 1) {
      const candidate = topCandidates[idx];
      if (!candidate) continue;

      const record = await enqueueInference(async () => {
        try {
          if (idx > 0) {
            await delay(KEYLESS_COMMENT_DELAY_MS);
          }
          const comments = useKeyless
            ? await fetchTop50CommentsKeyless(candidate.videoId)
            : await fetchTop50Comments(candidate.videoId, apiKey);
          const prompt = buildEvaluationPrompt(candidate, comments);
          const outcome = await evaluateCandidateWithRouter(
            {
              videoId: candidate.videoId,
              metricScore: candidate.metricScore,
              prompt,
              preferredWebLLMModel: settings.preferredWebLLMModel,
              ollamaProbe,
            },
            {
              inferOllamaFn: (p, m) => inferWithOllama(p, m),
              inferWebLLMFn: inferWithOffscreenWebLLM,
            },
          );
          if (outcome.ollamaCorsBlocked) {
            lastOllamaCorsBlocked = true;
          }
          await saveCachedVideoRecords([outcome.record]);
          return outcome.record;
        } catch {
          const fallbackRecord: EvaluatedVideoRecord = {
            videoId: candidate.videoId,
            finalScore: candidate.metricScore,
            metricScore: candidate.metricScore,
            aiResult: null,
            engineUsed: 'metrics-only',
            modelName: 'Formula v1',
            evaluatedAt: Date.now(),
          };
          await saveCachedVideoRecords([fallbackRecord]);
          return fallbackRecord;
        }
      });
      newlyEvaluated[record.videoId] = record;
      if (typeof senderTabId === 'number') {
        const updateMsg: VideoEvaluatedMessage = {
          type: 'VIDEO_EVALUATED',
          record,
        };
        chrome.tabs.sendMessage(senderTabId, updateMsg).catch(() => undefined);
      }
    }

    return {
      success: true,
      results: { ...cachedHits, ...newlyEvaluated },
      candidateIds,
    };
  } catch (err) {
    const errorMessage =
      err instanceof YouTubeApiError || err instanceof Error
        ? err.message
        : 'Failed to analyze YouTube search videos.';
    return {
      success: false,
      results: cachedHits,
      errorCode: 'YOUTUBE_API_ERROR',
      errorMessage,
    };
  }
}

async function handleGetDiagnostics(): Promise<EngineDiagnostics> {
  const [settings, ollamaProbe, cachedVideoCount] = await Promise.all([
    getExtensionSettings(),
    probeOllama(),
    getCachedVideoCount(),
  ]);

  if (ollamaProbe.corsBlocked) {
    lastOllamaCorsBlocked = true;
  } else if (ollamaProbe.available) {
    lastOllamaCorsBlocked = false;
  }

  let webgpuSupported: boolean | null = null;
  let webllmModelCached: boolean | null = null;

  if (!ollamaProbe.available) {
    const status = await getOffscreenWebLLMStatus(settings.preferredWebLLMModel);
    if (status) {
      webgpuSupported = status.webgpuSupported;
      webllmModelCached = status.cachedInBrowser;
    }
  }

  const activeEngine = ollamaProbe.available
    ? 'ollama'
    : webgpuSupported
      ? 'webllm'
      : 'metrics-only';

  return {
    ollamaAvailable: ollamaProbe.available,
    ollamaCorsBlocked: ollamaProbe.corsBlocked || lastOllamaCorsBlocked,
    ollamaModel: ollamaProbe.model,
    webgpuSupported,
    webllmModelCached,
    activeEngine,
    cachedVideoCount,
    hasApiKey: settings.youtubeApiKey.trim().length > 0,
  };
}

export default defineBackground(() => {
  void ensureInnerTubeHeaderRule();

  chrome.runtime.onInstalled?.addListener(() => {
    dnrRuleReady = false;
    void ensureInnerTubeHeaderRule();
  });

  chrome.runtime.onMessage.addListener((message: RuntimeMessage, sender, sendResponse) => {
    if (!message || typeof message !== 'object' || !('type' in message)) {
      return false;
    }

    // Offscreen handles messages targeted to 'offscreen-webllm'
    if ('target' in message && message.target === 'offscreen-webllm') {
      return false;
    }

    if (message.type === 'ANALYZE_SEARCH_VIDEOS') {
      void handleAnalyzeSearchVideos(message, sender.tab?.id).then(sendResponse);
      return true;
    }

    if (message.type === 'GET_ENGINE_DIAGNOSTICS') {
      void handleGetDiagnostics().then(sendResponse);
      return true;
    }

    if (message.type === 'WEBLLM_PROGRESS') {
      void broadcastToYouTubeTabs(message);
      return false;
    }

    return false;
  });
});

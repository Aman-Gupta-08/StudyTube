import { OLLAMA_PROBE_TIMEOUT_MS, probeOllama } from '../../core/ai-router';
import {
  clearVideoScoreCache,
  getCachedVideoCount,
  getExtensionSettings,
  saveExtensionSettings,
} from '../../core/cache';
import type { RescanActiveTabMessage, RuntimeMessage } from '../../types';

function byId<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) {
    throw new Error(`Missing element #${id}`);
  }
  return el as T;
}

function showFeedback(target: HTMLElement, text: string, durationMs = 2500): void {
  target.textContent = text;
  setTimeout(() => {
    if (target.textContent === text) {
      target.textContent = '';
    }
  }, durationMs);
}

async function checkWebGPUSupported(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !('gpu' in navigator) || !navigator.gpu) {
    return false;
  }
  try {
    const adapter = await navigator.gpu.requestAdapter();
    return Boolean(adapter);
  } catch {
    return false;
  }
}

async function refreshDiagnostics(): Promise<void> {
  const statusPill = byId<HTMLSpanElement>('engine-status-pill');
  const dataModeBanner = byId<HTMLElement>('data-mode-banner');
  const corsBox = byId<HTMLElement>('cors-warning-box');
  const corsTip = byId<HTMLDetailsElement>('ollama-cors-tip');
  const diagOllama = byId<HTMLElement>('diag-ollama');
  const diagWebllm = byId<HTMLElement>('diag-webllm');
  const diagCache = byId<HTMLElement>('diag-cache');

  let ollamaConnected = false;
  let ollamaModel: string | null = null;
  let ollamaCorsBlocked = false;
  let webgpuReady = false;

  try {
    const [settings, cachedCount, ollamaProbe, hasWebGPU] = await Promise.all([
      getExtensionSettings().catch(() => null),
      getCachedVideoCount().catch(() => 0),
      probeOllama(fetch, OLLAMA_PROBE_TIMEOUT_MS),
      checkWebGPUSupported(),
    ]);

    const hasOverrideKey = Boolean(settings?.youtubeApiKey.trim());
    dataModeBanner.textContent = hasOverrideKey
      ? 'Mode: YouTube Data API v3 (Override Active)'
      : 'Mode: Keyless InnerTube (Active)';
    dataModeBanner.className = hasOverrideKey
      ? 'mode-box mode-override'
      : 'mode-box mode-keyless';
    diagCache.textContent = String(cachedCount);

    ollamaConnected = ollamaProbe.available && Boolean(ollamaProbe.model);
    ollamaModel = ollamaProbe.model;
    ollamaCorsBlocked = ollamaProbe.corsBlocked;
    webgpuReady = hasWebGPU;
  } catch {
    ollamaConnected = false;
    ollamaModel = null;
    webgpuReady = false;
  } finally {
    corsBox.hidden = !ollamaCorsBlocked;
    if (ollamaCorsBlocked) {
      corsTip.open = true;
    }

    if (ollamaConnected && ollamaModel) {
      diagOllama.textContent = `Connected (${ollamaModel})`;
    } else if (ollamaCorsBlocked) {
      diagOllama.textContent = 'CORS blocked - see tip';
    } else {
      diagOllama.textContent = 'Not detected';
    }

    diagWebllm.textContent = webgpuReady ? 'Ready (WebGPU)' : 'Unsupported';

    if (ollamaConnected) {
      statusPill.className = 'status-pill status-ollama';
      statusPill.textContent = 'Ollama Ready';
    } else if (webgpuReady) {
      statusPill.className = 'status-pill status-webllm';
      statusPill.textContent = 'WebLLM Fallback';
    } else {
      statusPill.className = 'status-pill status-metrics';
      statusPill.textContent = 'Metrics Only';
    }
  }
}

async function initPopup(): Promise<void> {
  const apiKeyInput = byId<HTMLInputElement>('api-key-input');
  const toggleKeyBtn = byId<HTMLButtonElement>('toggle-key-btn');
  const candidatesSelect = byId<HTMLSelectElement>('candidates-select');
  const autoAnalyzeCheckbox = byId<HTMLInputElement>('auto-analyze-checkbox');
  const saveBtn = byId<HTMLButtonElement>('save-settings-btn');
  const saveFeedback = byId<HTMLSpanElement>('save-feedback');
  const rescanBtn = byId<HTMLButtonElement>('rescan-btn');
  const clearCacheBtn = byId<HTMLButtonElement>('clear-cache-btn');
  const diagWebllm = byId<HTMLElement>('diag-webllm');

  try {
    const settings = await getExtensionSettings();
    apiKeyInput.value = settings.youtubeApiKey;
    candidatesSelect.value = String(settings.topCandidatesCount);
    autoAnalyzeCheckbox.checked = settings.autoAnalyzeOnSearch;
  } catch {
    // Keep default form values if storage read fails
  }

  toggleKeyBtn.addEventListener('click', () => {
    const isHidden = apiKeyInput.type === 'password';
    apiKeyInput.type = isHidden ? 'text' : 'password';
    toggleKeyBtn.textContent = isHidden ? 'Hide' : 'Show';
  });

  saveBtn.addEventListener('click', async () => {
    const nextCount = Number.parseInt(candidatesSelect.value, 10) || 4;
    await saveExtensionSettings({
      youtubeApiKey: apiKeyInput.value.trim(),
      topCandidatesCount: Math.min(5, Math.max(3, nextCount)),
      autoAnalyzeOnSearch: autoAnalyzeCheckbox.checked,
    });
    showFeedback(saveFeedback, 'Settings saved!');
    await refreshDiagnostics();
  });

  clearCacheBtn.addEventListener('click', async () => {
    const removed = await clearVideoScoreCache();
    showFeedback(
      saveFeedback,
      removed === 1 ? 'Cleared 1 cached score' : `Cleared ${removed} cached scores`,
    );
    await refreshDiagnostics();
  });

  rescanBtn.addEventListener('click', async () => {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    const activeTab = tabs[0];
    const activeTabId = activeTab?.id;
    const isYouTubeSearch = Boolean(
      activeTab?.url?.startsWith('https://www.youtube.com/results'),
    );

    if (typeof activeTabId !== 'number' || !isYouTubeSearch) {
      showFeedback(saveFeedback, 'Open a YouTube search page to re-scan.', 3000);
      return;
    }

    const msg: RescanActiveTabMessage = { type: 'RESCAN_ACTIVE_TAB' };
    try {
      await chrome.tabs.sendMessage(activeTabId, msg);
    } catch {
      // Tab was likely open before the extension loaded; reload it so content script attaches
      await chrome.tabs.reload(activeTabId).catch(() => undefined);
    }
    window.close();
  });

  chrome.runtime.onMessage.addListener((message: RuntimeMessage) => {
    if (message?.type === 'WEBLLM_PROGRESS') {
      const pct = Math.max(0, Math.min(100, Math.round(message.progress * 100)));
      diagWebllm.textContent =
        pct >= 100 ? 'Ready (WebGPU)' : `Downloading model: ${pct}%`;
    }
  });

  await refreshDiagnostics();
}

void initPopup();

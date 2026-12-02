import {
  clearVideoScoreCache,
  getExtensionSettings,
  saveExtensionSettings,
} from '../../core/cache';
import type {
  EngineDiagnostics,
  GetEngineDiagnosticsMessage,
  RescanActiveTabMessage,
  RuntimeMessage,
} from '../../types';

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

async function refreshDiagnostics(): Promise<void> {
  const statusPill = byId<HTMLSpanElement>('engine-status-pill');
  const missingKeyBanner = byId<HTMLElement>('missing-key-banner');
  const corsBox = byId<HTMLElement>('cors-warning-box');
  const corsTip = byId<HTMLDetailsElement>('ollama-cors-tip');
  const diagOllama = byId<HTMLElement>('diag-ollama');
  const diagWebllm = byId<HTMLElement>('diag-webllm');
  const diagCache = byId<HTMLElement>('diag-cache');

  const msg: GetEngineDiagnosticsMessage = { type: 'GET_ENGINE_DIAGNOSTICS' };
  const diag = (await chrome.runtime.sendMessage(msg)) as EngineDiagnostics;

  missingKeyBanner.hidden = diag.hasApiKey;
  corsBox.hidden = !diag.ollamaCorsBlocked;
  if (diag.ollamaCorsBlocked) {
    corsTip.open = true;
  }
  diagCache.textContent = String(diag.cachedVideoCount);

  if (diag.ollamaAvailable && diag.ollamaModel) {
    statusPill.className = 'status-pill status-ollama';
    statusPill.textContent = `Ollama: ${diag.ollamaModel}`;
    diagOllama.textContent = `Ollama Connected (${diag.ollamaModel})`;
    diagWebllm.textContent = 'Standby (Ollama active)';
  } else if (diag.webgpuSupported) {
    statusPill.className = 'status-pill status-webllm';
    statusPill.textContent = diag.webllmModelCached ? 'WebLLM Ready' : 'WebLLM (1st-run DL)';
    diagOllama.textContent = diag.ollamaCorsBlocked
      ? 'CORS Blocked (Using WebLLM Fallback)'
      : 'Ollama Not Detected (Using WebLLM Fallback)';
    diagWebllm.textContent = diag.webllmModelCached
      ? 'WebGPU Ready (Cached)'
      : 'WebGPU Ready (Needs download)';
  } else {
    statusPill.className = 'status-pill status-metrics';
    statusPill.textContent = 'WebGPU Unsupported';
    diagOllama.textContent = diag.ollamaCorsBlocked
      ? 'CORS Blocked (403)'
      : 'Ollama Not Detected (Metrics Fallback)';
    diagWebllm.textContent = 'WebGPU Unsupported';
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

  const settings = await getExtensionSettings();
  apiKeyInput.value = settings.youtubeApiKey;
  candidatesSelect.value = String(settings.topCandidatesCount);
  autoAnalyzeCheckbox.checked = settings.autoAnalyzeOnSearch;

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
    await chrome.tabs.sendMessage(activeTabId, msg).catch(() => undefined);
    window.close();
  });

  chrome.runtime.onMessage.addListener((message: RuntimeMessage) => {
    if (message?.type === 'WEBLLM_PROGRESS') {
      const pct = Math.max(0, Math.min(100, Math.round(message.progress * 100)));
      diagWebllm.textContent =
        pct >= 100 ? 'WebGPU Ready (Cached)' : `Downloading model: ${pct}%`;
    }
  });

  await refreshDiagnostics();
}

void initPopup();

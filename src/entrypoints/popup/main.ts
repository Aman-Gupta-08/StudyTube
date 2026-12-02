import {
  clearVideoScoreCache,
  getExtensionSettings,
  saveExtensionSettings,
} from '../../core/cache';
import type {
  EngineDiagnostics,
  GetEngineDiagnosticsMessage,
  RescanActiveTabMessage,
} from '../../types';

function byId<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) {
    throw new Error(`Missing element #${id}`);
  }
  return el as T;
}

async function refreshDiagnostics(): Promise<void> {
  const statusPill = byId<HTMLSpanElement>('engine-status-pill');
  const corsBox = byId<HTMLElement>('cors-warning-box');
  const diagOllama = byId<HTMLElement>('diag-ollama');
  const diagWebllm = byId<HTMLElement>('diag-webllm');
  const diagCache = byId<HTMLElement>('diag-cache');

  const msg: GetEngineDiagnosticsMessage = { type: 'GET_ENGINE_DIAGNOSTICS' };
  const diag = (await chrome.runtime.sendMessage(msg)) as EngineDiagnostics;

  corsBox.hidden = !diag.ollamaCorsBlocked;
  diagCache.textContent = String(diag.cachedVideoCount);

  if (diag.ollamaAvailable && diag.ollamaModel) {
    statusPill.className = 'status-pill status-ollama';
    statusPill.textContent = `Ollama: ${diag.ollamaModel}`;
    diagOllama.textContent = `Connected (${diag.ollamaModel})`;
    diagWebllm.textContent = 'Standby (Ollama active)';
  } else if (diag.webgpuSupported) {
    statusPill.className = 'status-pill status-webllm';
    statusPill.textContent = diag.webllmModelCached ? 'WebLLM Ready' : 'WebLLM (1st-run DL)';
    diagOllama.textContent = diag.ollamaCorsBlocked ? 'CORS Blocked (403)' : 'Not detected';
    diagWebllm.textContent = diag.webllmModelCached
      ? 'WebGPU Ready (Cached)'
      : 'WebGPU Ready (Needs download)';
  } else {
    statusPill.className = 'status-pill status-metrics';
    statusPill.textContent = 'Metrics Only';
    diagOllama.textContent = diag.ollamaCorsBlocked ? 'CORS Blocked (403)' : 'Not detected';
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
    saveFeedback.textContent = 'Saved!';
    setTimeout(() => {
      saveFeedback.textContent = '';
    }, 2000);
    await refreshDiagnostics();
  });

  clearCacheBtn.addEventListener('click', async () => {
    const removed = await clearVideoScoreCache();
    saveFeedback.textContent = `Cleared ${removed} cached scores`;
    setTimeout(() => {
      saveFeedback.textContent = '';
    }, 2500);
    await refreshDiagnostics();
  });

  rescanBtn.addEventListener('click', async () => {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    const activeTabId = tabs[0]?.id;
    if (typeof activeTabId === 'number') {
      const msg: RescanActiveTabMessage = { type: 'RESCAN_ACTIVE_TAB' };
      await chrome.tabs.sendMessage(activeTabId, msg).catch(() => undefined);
    }
    window.close();
  });

  await refreshDiagnostics();
}

void initPopup();

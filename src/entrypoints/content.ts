import { defineContentScript } from 'wxt/utils/define-content-script';
import '../styles/content.css';
import type {
  AnalyzeSearchVideosMessage,
  AnalyzeSearchVideosResponse,
  EvaluatedVideoRecord,
  RuntimeMessage,
  SearchVideoInput,
} from '../types';
import {
  BADGE_ATTR,
  PROGRESS_BANNER_ID,
  createEvaluatedBadgeElement,
  createLoadingBadgeElement,
  createSetupNoticeElement,
  extractVideoTitleFromCard,
  extractYouTubeVideoIdFromCard,
  injectBadgeIntoCard,
} from '../utils/dom-helpers';

const DEBOUNCE_MS = 300;
const MAX_SEARCH_CARDS = 15;
const SCANNED_ATTR = 'data-studytube-scanned';
const CARD_SELECTOR = 'ytd-video-renderer, ytd-search yt-lockup-view-model';

export default defineContentScript({
  matches: ['https://www.youtube.com/*'],
  runAt: 'document_idle',

  main() {
    let scanTimer: ReturnType<typeof setTimeout> | null = null;
    let activeSearchKey = '';
    const evaluatedByVideoId = new Map<string, EvaluatedVideoRecord>();
    const requestedVideoIds = new Set<string>();
    const cardByVideoId = new Map<string, Element>();

    function isSearchResultsPage(): boolean {
      return (
        window.location.pathname === '/results' &&
        new URLSearchParams(window.location.search).has('search_query')
      );
    }

    function getCurrentSearchKey(): string {
      return `${window.location.pathname}${window.location.search}`;
    }

    function clearInjectedUi(): void {
      document.querySelectorAll(`[${BADGE_ATTR}]`).forEach((el) => el.remove());
      document.querySelectorAll(`[${SCANNED_ATTR}]`).forEach((el) => {
        el.removeAttribute(SCANNED_ATTR);
      });
      document.getElementById(PROGRESS_BANNER_ID)?.remove();
      evaluatedByVideoId.clear();
      requestedVideoIds.clear();
      cardByVideoId.clear();
    }

    function upsertNoticeBanner(text: string): void {
      const container = document.body;
      if (!container) return;

      const existing = document.getElementById(PROGRESS_BANNER_ID);
      const next = createSetupNoticeElement(text);
      if (existing) {
        existing.replaceWith(next);
      } else {
        container.appendChild(next);
      }
    }

    function removeNoticeBanner(): void {
      document.getElementById(PROGRESS_BANNER_ID)?.remove();
    }

    function renderRecord(videoId: string, record: EvaluatedVideoRecord): void {
      evaluatedByVideoId.set(videoId, record);
      const card = cardByVideoId.get(videoId);
      if (card && card.isConnected) {
        injectBadgeIntoCard(card, createEvaluatedBadgeElement(record));
      }
    }

    async function scanSearchResults(forceRescan = false): Promise<void> {
      if (!isSearchResultsPage()) {
        return;
      }

      const currentKey = getCurrentSearchKey();
      if (forceRescan || currentKey !== activeSearchKey) {
        activeSearchKey = currentKey;
        clearInjectedUi();
      }

      const cards = Array.from(document.querySelectorAll(CARD_SELECTOR)).slice(
        0,
        MAX_SEARCH_CARDS,
      );

      const newVideos: SearchVideoInput[] = [];
      for (const card of cards) {
        card.setAttribute(SCANNED_ATTR, '1');
        const videoId = extractYouTubeVideoIdFromCard(card);
        if (!videoId) continue;

        cardByVideoId.set(videoId, card);

        const cached = evaluatedByVideoId.get(videoId);
        if (cached) {
          if (!card.querySelector(`[${BADGE_ATTR}]`)) {
            injectBadgeIntoCard(card, createEvaluatedBadgeElement(cached));
          }
          continue;
        }

        if (!requestedVideoIds.has(videoId)) {
          requestedVideoIds.add(videoId);
          newVideos.push({
            videoId,
            title: extractVideoTitleFromCard(card),
          });
        }
      }

      if (newVideos.length === 0) {
        return;
      }

      upsertNoticeBanner(`Scanning ${newVideos.length} search results...`);

      const payload: AnalyzeSearchVideosMessage = {
        type: 'ANALYZE_SEARCH_VIDEOS',
        videos: newVideos,
      };

      try {
        const response = (await chrome.runtime.sendMessage(
          payload,
        )) as AnalyzeSearchVideosResponse;

        if (!response) {
          removeNoticeBanner();
          return;
        }

        // If the user navigated away while waiting, ignore stale results
        if (getCurrentSearchKey() !== activeSearchKey) {
          return;
        }

        if (response.results) {
          for (const [videoId, record] of Object.entries(response.results)) {
            renderRecord(videoId, record);
          }
        }

        // Remove any lingering loading badges on candidates that were skipped or failed
        document.querySelectorAll(`[${BADGE_ATTR}]`).forEach((el) => {
          if (el.classList.contains('studytube-tier-loading')) {
            const vid = el.getAttribute(BADGE_ATTR);
            if (!vid || !evaluatedByVideoId.has(vid)) {
              el.remove();
            }
          }
        });

        if (!response.success && response.errorCode === 'YOUTUBE_API_ERROR') {
          upsertNoticeBanner(
            `Notice: ${response.errorMessage ?? 'Unable to fetch video stats.'}`,
          );
        } else if (!response.success && response.errorCode === 'AUTO_ANALYZE_DISABLED') {
          removeNoticeBanner();
        } else {
          const evaluatedCount = Object.keys(response.results ?? {}).length;
          if (evaluatedCount > 0) {
            upsertNoticeBanner(`Ranked top ${evaluatedCount} study picks ✓`);
            setTimeout(() => {
              if (getCurrentSearchKey() === activeSearchKey) {
                removeNoticeBanner();
              }
            }, 4000);
          } else {
            removeNoticeBanner();
          }
        }
      } catch {
        removeNoticeBanner();
      }
    }

    function scheduleScan(): void {
      if (scanTimer) {
        clearTimeout(scanTimer);
      }
      scanTimer = setTimeout(() => {
        void scanSearchResults(false);
      }, DEBOUNCE_MS);
    }

    chrome.runtime.onMessage.addListener((message: RuntimeMessage) => {
      if (!message || typeof message !== 'object' || !('type' in message)) {
        return;
      }

      if (message.type === 'CANDIDATE_STATUS') {
        const candidateCount = message.candidateIds.length;
        if (candidateCount > 0) {
          upsertNoticeBanner(`Analyzing top ${candidateCount} study candidates...`);
        }
        const scoreMap = new Map(
          (message.candidates ?? []).map((item) => [item.videoId, item.metricScore]),
        );
        for (const videoId of message.candidateIds) {
          if (evaluatedByVideoId.has(videoId)) continue;
          const card = cardByVideoId.get(videoId);
          if (card && card.isConnected) {
            const metric = scoreMap.get(videoId);
            const label =
              typeof metric === 'number'
                ? `📊 ${metric.toFixed(1)}/10 • Analyzing comments...`
                : 'Analyzing top comments...';
            injectBadgeIntoCard(card, createLoadingBadgeElement(videoId, label));
          }
        }
      } else if (message.type === 'VIDEO_EVALUATED') {
        if (!isSearchResultsPage()) return;
        renderRecord(message.record.videoId, message.record);
      } else if (message.type === 'WEBLLM_PROGRESS') {
        if (!isSearchResultsPage()) return;
        const pct = Math.max(0, Math.min(100, Math.round(message.progress * 100)));
        const loadingLabels = document.querySelectorAll<HTMLElement>(
          '.studytube-tier-loading .studytube-pill-text',
        );
        if (pct >= 100) {
          removeNoticeBanner();
          loadingLabels.forEach((el) => {
            el.textContent = 'Analyzing top comments...';
          });
        } else {
          const setupText = `One-time AI setup: ${pct}%...`;
          upsertNoticeBanner(`${setupText} (${message.text})`);
          loadingLabels.forEach((el) => {
            el.textContent = setupText;
          });
        }
      } else if (message.type === 'RESCAN_ACTIVE_TAB') {
        void scanSearchResults(true);
      }
    });

    const observer = new MutationObserver(() => {
      if (!isSearchResultsPage()) return;
      const currentKey = getCurrentSearchKey();
      const hasUnscanned =
        currentKey !== activeSearchKey ||
        document.querySelector(
          `ytd-video-renderer:not([${SCANNED_ATTR}]), ytd-search yt-lockup-view-model:not([${SCANNED_ATTR}])`,
        ) !== null;
      if (hasUnscanned) {
        scheduleScan();
      }
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
    });

    window.addEventListener('yt-navigate-finish', () => {
      if (isSearchResultsPage()) {
        scheduleScan();
      } else {
        activeSearchKey = '';
        clearInjectedUi();
      }
    });

    window.addEventListener('popstate', () => {
      if (isSearchResultsPage()) {
        scheduleScan();
      }
    });

    if (isSearchResultsPage()) {
      scheduleScan();
    }
  },
});

import type { EvaluatedVideoRecord } from '../types';

export const BADGE_ATTR = 'data-studytube-badge';
export const PROGRESS_BANNER_ID = 'studytube-webllm-progress-banner';

type ScoreTier = 'high' | 'medium' | 'low';

function getScoreTier(score: number): ScoreTier {
  if (score >= 8.0) return 'high';
  if (score >= 6.0) return 'medium';
  return 'low';
}

function getTierIcon(record: EvaluatedVideoRecord): string {
  if (record.engineUsed === 'metrics-only') return '📊';
  const tier = getScoreTier(record.finalScore);
  if (tier === 'high') return '🏆';
  if (tier === 'medium') return '⚡';
  return '⚠️';
}

function formatEngineLabel(record: EvaluatedVideoRecord): string {
  if (record.engineUsed === 'ollama') {
    return `Ollama (${record.modelName})`;
  }
  if (record.engineUsed === 'webllm') {
    return `WebLLM (${record.modelName})`;
  }
  return 'Metrics Only';
}

function createEl<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

export function extractYouTubeVideoIdFromCard(card: Element): string | null {
  const link = card.querySelector<HTMLAnchorElement>(
    'a#video-title[href], a#thumbnail[href], a[href*="/watch?v="], a[href*="/shorts/"]',
  );
  const href = link?.getAttribute('href');
  if (!href) return null;

  try {
    const parsed = new URL(href, 'https://www.youtube.com');
    const vParam = parsed.searchParams.get('v');
    if (vParam) return vParam;

    const shortsMatch = parsed.pathname.match(/^\/shorts\/([a-zA-Z0-9_-]{6,})/);
    if (shortsMatch?.[1]) return shortsMatch[1];
  } catch {
    return null;
  }
  return null;
}

export function extractVideoTitleFromCard(card: Element): string {
  const titleEl = card.querySelector<HTMLElement>(
    '#video-title, h3 a, .yt-lockup-metadata-view-model__title',
  );
  return titleEl?.textContent?.replace(/\s+/g, ' ').trim() || 'YouTube Video';
}

export function createLoadingBadgeElement(
  videoId: string,
  labelText: string = 'Analyzing top comments...',
): HTMLElement {
  const root = createEl('div', 'studytube-badge-wrapper studytube-tier-loading');
  root.setAttribute(BADGE_ATTR, videoId);

  const pill = createEl('div', 'studytube-badge-pill studytube-pulse');
  const dot = createEl('span', 'studytube-spinner');
  const label = createEl('span', 'studytube-pill-text', labelText);
  pill.append(dot, label);
  root.appendChild(pill);
  return root;
}

export function createEvaluatedBadgeElement(record: EvaluatedVideoRecord): HTMLElement {
  const tier = getScoreTier(record.finalScore);
  const root = createEl('div', `studytube-badge-wrapper studytube-tier-${tier}`);
  root.setAttribute(BADGE_ATTR, record.videoId);

  const pill = createEl('button', 'studytube-badge-pill');
  pill.type = 'button';
  pill.setAttribute('aria-expanded', 'false');

  const icon = getTierIcon(record);
  const scoreText = record.finalScore.toFixed(1);
  const summaryText =
    record.engineUsed === 'metrics-only'
      ? `${icon} ${scoreText}/10 (Metrics) • High Engagement Pick`
      : `${icon} ${scoreText}/10 • ${record.aiResult?.verdict ?? 'Evaluated'}`;

  const pillText = createEl('span', 'studytube-pill-text', summaryText);
  const engineTag = createEl(
    'span',
    'studytube-engine-chip',
    record.engineUsed === 'ollama'
      ? 'Ollama'
      : record.engineUsed === 'webllm'
        ? 'WebLLM'
        : 'Metrics Only',
  );
  const caret = createEl('span', 'studytube-caret', '▾');
  pill.append(pillText, engineTag, caret);

  const details = createEl('div', 'studytube-details-panel');
  details.hidden = true;

  if (record.aiResult) {
    const prosHeader = createEl('div', 'studytube-detail-heading', 'Pros from student comments');
    const prosList = createEl('ul', 'studytube-pros-list');
    for (const pro of record.aiResult.pros) {
      prosList.appendChild(createEl('li', undefined, pro));
    }

    const warningsRow = createEl('div', 'studytube-detail-row');
    const warnLabel = createEl('strong', undefined, 'Warnings: ');
    const warnValue = createEl('span', undefined, record.aiResult.warnings || 'None');
    warningsRow.append(warnLabel, warnValue);

    const breakdown = createEl(
      'div',
      'studytube-breakdown',
      `Metrics: ${record.metricScore.toFixed(1)} | AI: ${record.aiResult.aiScore.toFixed(1)} | Engine: ${formatEngineLabel(record)}`,
    );

    details.append(prosHeader, prosList, warningsRow, breakdown);
  } else {
    const fallbackNote = createEl(
      'div',
      'studytube-detail-row',
      'Evaluated using Approach A engagement ratios (Like-to-View, Comment Rate, Recency).',
    );
    const breakdown = createEl(
      'div',
      'studytube-breakdown',
      `Metrics: ${record.metricScore.toFixed(1)} | Engine: ${formatEngineLabel(record)}`,
    );
    details.append(fallbackNote, breakdown);
  }

  pill.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    const expanded = !details.hidden;
    details.hidden = expanded;
    pill.setAttribute('aria-expanded', String(!expanded));
    caret.textContent = expanded ? '▾' : '▴';
  });

  root.append(pill, details);
  return root;
}

export function createSetupNoticeElement(message: string): HTMLElement {
  const banner = createEl('div', 'studytube-notice-banner');
  banner.id = PROGRESS_BANNER_ID;
  const title = createEl('span', 'studytube-notice-title', 'StudyTube AI');
  const body = createEl('span', 'studytube-notice-body', message);
  banner.append(title, body);
  return banner;
}

export function injectBadgeIntoCard(card: Element, badge: HTMLElement): void {
  const existing = card.querySelector(`[${BADGE_ATTR}]`);
  if (existing) {
    existing.replaceWith(badge);
    return;
  }

  const anchor =
    card.querySelector('#meta') ??
    card.querySelector('#title-wrapper') ??
    card.querySelector('.yt-lockup-metadata-view-model__text-container') ??
    card.querySelector('#dismissible');

  if (anchor && anchor.parentElement) {
    anchor.insertAdjacentElement('afterend', badge);
  } else {
    card.appendChild(badge);
  }
}

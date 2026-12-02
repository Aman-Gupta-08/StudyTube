# UI/UX System

## In-Page YouTube Search Card Badge
- **Placement:** Injected cleanly below the video metadata line inside `ytd-video-renderer` without shifting YouTube's layout height aggressively.
- **Color Coding:**
  - `8.0 – 10.0` (Emerald Green): High-trust study pick (e.g., `🏆 9.2/10 • Best for Deep Understanding`)
  - `6.0 – 7.9` (Amber Yellow): Decent / Partial coverage (e.g., `⚡ 7.1/10 • Good Overview, Fast Paced`)
  - `< 6.0` (Muted Red): Low clarity or outdated warning (e.g., `⚠️ 4.8/10 • Skip - Outdated Code`)
- **Expandable Details Pill:** Hovering or clicking the badge reveals:
  - **Pros:** 2 bullet points extracted from student comments
  - **Warnings:** Specific red flags (or `"None"`)
  - **Breakdown:** `Metrics: 8.4 | AI: 9.5 | Engine: Ollama (llama3.2)`

## Required UI States
1. **Scanning / Loading:** Subtle pulse badge (`Analyzing top comments...`) on Top 3–5 candidate cards only.
2. **WebLLM Downloading (First Run):** Progress banner (`One-time AI setup: 42%...`) so users know a local model is caching.
3. **Evaluated (Hybrid):** Full score + verdict + engine tag.
4. **Metrics-Only Fallback:** Clean badge (`📊 8.1/10 (Metrics) • High Like Ratio`) if API key is set but Ollama + WebGPU are unavailable.
5. **Missing API Key State:** Non-intrusive prompt in Popup (`Add free YouTube Data API key to enable AI ranking`).

## Accessibility & Dark Mode
- Automatically adapts to YouTube's light theme and dark theme (`html[dark]` attribute) using CSS custom properties.
- Uses `textContent` for all dynamic strings; zero raw HTML injection.

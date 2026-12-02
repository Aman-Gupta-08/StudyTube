# Approved Scope

## P0 — MVP
- WXT + TypeScript Chrome Manifest V3 project setup
- YouTube search page video card detection (`ytd-video-renderer` + SPA navigation observer)
- Approach A quantitative scoring (Like-to-View ratio, Comment engagement, Recency)
- Top 3–5 candidate funnel filter
- YouTube Data API v3 integration (`videos.list` + `commentThreads.list` with `maxResults=50`, `order=relevance`)
- Comment noise filter (`text.length > 15`)
- Automatic AI router: Local Ollama (`localhost:11434`, 1s timeout) -> Fallback to Offscreen WebLLM (`@mlc-ai/web-llm`)
- Graceful fallback to Approach A (Metrics Only) if both Ollama and WebGPU fail
- Combined Hybrid Score (`0.35 * Approach A + 0.65 * Approach B`)
- In-page badge injection on YouTube search cards (Score, Verdict, Pros, Warnings, Engine tag)
- One-time WebLLM download progress indicator
- `chrome.storage.local` caching (7-day TTL per `videoId`)
- Extension Popup UI (API key input, AI engine status, Ollama CORS guide, cache clear button)

## P1 — Later
- Transcript / Captions analysis combined with top 50 comments
- Custom study-goal filters (e.g., "Quick Revision", "Deep Crash Course", "Coding Tutorial")
- Multi-model selector in Popup (choose between `Llama-3.2-1B`, `Qwen2.5-1.5B`, or specific Ollama models)
- Open-source `youtubei.js` keyless mode toggle

## P2 — Future
- Watch-page sidebar timestamp recommendations (best chapters to watch)
- Export study playlist / summary notes to Markdown or Notion
- Cross-browser support (Firefox / Edge Add-ons)

## Scope Enforcement
Any request outside P0 must be flagged as P1/P2 and approved before implementation.

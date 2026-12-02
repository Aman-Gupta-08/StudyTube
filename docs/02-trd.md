# TRD — Technical Requirements Document

## 1. Technical Goal
Deliver a fast, resilient, zero-server-cost Chrome Manifest V3 extension built with modern TypeScript tooling that cleanly separates YouTube DOM injection, API/cache orchestration, Ollama detection, and Offscreen WebLLM inference.

## 2. Recommended Stack
- **Extension Framework:** WXT (`wxt.dev` — MIT open-source Manifest V3 framework with Vite & HMR)
- **Language:** TypeScript (strict mode)
- **UI (Popup & Injected Badges):** Vanilla TypeScript + Scoped CSS (lightweight, zero React bundle bloat inside YouTube DOM) or Preact for Popup
- **In-Browser LLM Engine:** `@mlc-ai/web-llm` (WebGPU-accelerated MLC runtime)
- **Local Desktop LLM Engine:** Ollama REST API (`http://localhost:11434/api/tags` & `/api/chat`)
- **YouTube Data Source:** YouTube Data API v3 (`videos.list` & `commentThreads.list`) with optional `youtubei.js` adapter

## 3. System Requirements
- **Manifest V3 Permissions:** `offscreen`, `storage`, `activeTab`
- **Host Permissions:** `https://www.youtube.com/*`, `https://www.googleapis.com/*`, `http://localhost:11434/*`
- **Content Security Policy (CSP):** `script-src 'self' 'wasm-unsafe-eval'; object-src 'self';` (required for WebLLM WebAssembly/WebGPU shaders)
- **Offscreen Document Lifecycle:** Single reusable `offscreen.html` instance (`reasons: ["WORKERS"]`) created lazily only when Ollama is unavailable
- **Sequential Inference Queue:** Process candidate videos one-by-one (or max concurrency 1 on local GPU) so WebGPU/Ollama is never overwhelmed by parallel requests
- **Deterministic Caching:** Cache results in `chrome.storage.local` keyed by `videoId` with `evaluatedAt` timestamp (7-day expiration)

## 4. Reliability Requirements
- **1-Second Ollama Probe:** `AbortController` terminates `/api/tags` check at exactly 1,000ms so non-Ollama users experience zero delay
- **CORS Handling:** If Ollama returns `403 Forbidden` (missing `OLLAMA_ORIGINS`), treat as unavailable and smoothly fall back to WebLLM while flagging a helpful hint in the popup
- **WebGPU Feature Check:** Check `navigator.gpu` inside `offscreen.js` before initializing WebLLM; if unsupported, return a structured `WEBGPU_UNSUPPORTED` fallback signal so `background.js` serves Approach A metrics cleanly
- **JSON Repair / Validation:** Validate LLM response keys (`aiScore`, `verdict`, `pros`, `warnings`) and clamp `aiScore` between `1` and `10`

## 5. Security Requirements
- No hardcoded YouTube API keys in source control; user enters key in `popup.html` stored locally via `chrome.storage.local`
- Sanitize all injected DOM strings (`textContent` instead of `innerHTML`) to prevent XSS from malicious YouTube comments
- Restrict `localhost` host permission strictly to `http://localhost:11434/*`

## 6. Performance Requirements
- Filter out comments shorter than 16 characters before constructing the LLM prompt
- Cap total prompt input to ~1,800 tokens (50 comments max) for sub-2-second local inference
- Use `MutationObserver` with debouncing (300ms) on YouTube search containers so SPA navigation doesn't trigger duplicate evaluations

## 7. Testing Requirements
- Unit tests for Approach A ratio scoring and hybrid weighting (`0.35 * A + 0.65 * B`)
- Unit tests for comment filtering (`length > 15`, max 50 items) and JSON output parser/validator
- Integration tests for Ollama -> WebLLM -> Metrics-Only fallback state machine
- Manual verification on YouTube SPA navigation (Search -> Watch -> Back to Search)

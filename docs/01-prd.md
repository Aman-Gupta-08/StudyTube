# PRD — Product Requirements Document

## 1. Product Vision
Eliminate wasted study time on YouTube by surfacing verified, student-approved educational videos directly inside YouTube search results with zero recurring cloud AI costs.

## 2. Success Outcomes
- User sees a clear Quality Score badge (1–10) and 5-word verdict on top study videos in YouTube search results.
- Stage 1 (Approach A) filters 15–20 search results down to the Top 3–5 candidates within 1 second.
- Stage 2 (Approach B) analyzes up to 50 relevant comments per candidate video using Local Ollama if available, or seamlessly falls back to in-browser WebLLM (`@mlc-ai/web-llm`).
- If both Ollama and WebGPU/WebLLM are unavailable, the extension gracefully displays the Approach A Metric Score without crashing.
- First-time WebLLM model download shows transparent progress status so users understand the one-time setup.

## 3. Personas

### Regular Student (No Local AI Setup)
Needs plug-and-play installation from Chrome Web Store, zero API key configuration, clear visual badges ("Best for Deep Understanding", "Warning: Outdated Code"), and fast results.

### Developer / Power User (Has Ollama)
Already runs Ollama locally on macOS/Windows/Linux; wants the extension to auto-detect `localhost:11434`, use their installed model (e.g., `llama3.2`, `qwen2.5`), and deliver instant analysis with zero browser model download.

## 4. Functional Requirements

### FR-01 YouTube Search Detection
Content script detects YouTube search results pages (`/results?search_query=...`) and dynamically added video cards (`ytd-video-renderer`) via MutationObserver.

### FR-02 Stage 1 — Approach A Metric Filter
Extension fetches video statistics (`viewCount`, `likeCount`, `commentCount`, `publishedAt`) and calculates a normalized 0–10 Metric Score based on Like-to-View ratio, Comment engagement rate, and recency, selecting only the Top 3–5 videos for Stage 2.

### FR-03 Stage 2 — Top 50 Comment Extraction
For each Top 3–5 candidate video, extension fetches up to 50 top comments ordered by `relevance` (`maxResults=50`), strips formatting, and filters out low-signal noise (`length <= 15` characters).

### FR-04 Local-First LLM Routing (Ollama -> WebLLM)
Background service worker pings `http://localhost:11434/api/tags` with a 1,000ms timeout. If active with an installed model, it routes inference to Ollama (`format: "json"`). Otherwise, it initializes a Manifest V3 Offscreen Document (`offscreen.html`) running WebLLM (`Llama-3.2-1B-Instruct-q4f16_1-MLC` or `Qwen2.5-1.5B-Instruct-q4f16_1-MLC`).

### FR-05 Hybrid Score Calculation
System computes the final 10-point score: `Final Score = (0.35 * Approach A Score) + (0.65 * Approach B AI Score)`.

### FR-06 In-Page Badge & Tooltip UI
Content script injects a non-intrusive badge onto evaluated video cards showing Final Score, Verdict, Pros, Red-Flag Warnings, and active AI Engine (`Ollama`, `WebLLM`, or `Metrics Only`).

### FR-07 Popup Settings & Diagnostics
Popup UI displays active AI engine status (Ollama detected vs. WebLLM cached), allows users to input a personal YouTube Data API v3 key (or toggle Innertube mode), clear cached video scores, and view Ollama CORS setup instructions.

## 5. Non-Functional Requirements
- Manifest V3 compliant (`chrome.offscreen` for WebGPU/WebLLM)
- Zero backend server dependency ($0 hosting/inference cost)
- Local caching of evaluated `videoId` scores in `chrome.storage.local` (7-day TTL) to prevent redundant API/LLM calls
- Strict JSON schema enforcement on LLM outputs
- Non-blocking UI (YouTube page scrolling and playback remain smooth during inference)

## 6. Product Metrics
- Search-to-badge latency (target: < 2s with Ollama, < 4s with cached WebLLM)
- Ollama auto-detection accuracy and fallback reliability (< 1s timeout)
- JSON parse success rate from local/in-browser LLMs (> 98%)
- Cache hit rate on repeated searches

## 7. Assumptions
All technical and product assumptions are tracked in `13-decision-log.md`.

## 8. Out of Scope
- Analyzing 100+ comments per video (capped at 50 relevant comments for speed and token efficiency)
- Paid central SaaS cloud backend (replaced by Ollama -> WebLLM local-first architecture)
- Full video transcription/audio downloading in MVP
- Non-Chromium browsers (Firefox/Safari) in MVP

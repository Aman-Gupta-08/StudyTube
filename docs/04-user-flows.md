# User Flows

## 1. YouTube Search & Hybrid Evaluation (Main Flow)
User searches a study query on YouTube → Content script extracts top 10–15 `videoId`s → Sends IDs to `background.js` → `background.js` checks `chrome.storage.local` cache → Uncached videos run Approach A (fetch stats + compute 0–10 metric score) → Top 3–5 videos enter Approach B → Fetch top 50 relevant comments → Route to AI Engine (Ollama -> WebLLM) → Compute `0.35 * A + 0.65 * B` → Save to cache → Inject Quality Badge onto YouTube video cards.

## 2. AI Engine Auto-Routing Flow (Ollama -> WebLLM)
`background.js` pings `http://localhost:11434/api/tags` (1,000ms timeout) →
- **Branch A (Ollama Active):** Picks first available model → Sends 50 comments to `/api/chat` (`format: "json"`) → Returns parsed score tagged `Ollama`.
- **Branch B (Ollama Unavailable / 403 CORS):** Ensures `offscreen.html` exists → Sends prompt to `offscreen.js` → Checks `navigator.gpu` → Initializes `@mlc-ai/web-llm` (broadcasting download progress if first run) → Runs inference → Returns parsed score tagged `WebLLM`.
- **Branch C (No Ollama & No WebGPU):** Logs warning → Returns Approach A score only tagged `Metrics Only`.

## 3. First-Time WebLLM Model Setup Flow
User without Ollama runs first search → `offscreen.js` triggers `CreateMLCEngine` → Broadcasts `WEBLLM_PROGRESS` percentage to `content.js` & `popup.html` → Badge displays `"Downloading AI model (one-time setup): 45%..."` → Once cached in browser IndexedDB/Cache API, evaluation completes and future searches run offline in ~1–2s.

## 4. Extension Configuration Flow
User clicks extension icon in Chrome toolbar → `popup.html` opens → Displays live status pill (`Ollama Connected` / `WebLLM Ready` / `WebGPU Unsupported`) → User pastes YouTube Data API v3 key and clicks Save → Stored in `chrome.storage.local` → User can click "Re-scan Current Page" or "Clear Score Cache".

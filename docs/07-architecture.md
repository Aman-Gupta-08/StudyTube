# Architecture

## Project Folder Structure (WXT + TypeScript)
```text
studytube-ai-extension/
├── docs/                           # Project specifications & decision logs
├── src/
│   ├── entrypoints/
│   │   ├── background.ts           # Service worker: YouTube API, Approach A funnel, Ollama probe, Offscreen router
│   │   ├── content.ts              # YouTube DOM observer & Quality Badge UI injector
│   │   ├── offscreen/
│   │   │   ├── index.html          # Hidden Manifest V3 offscreen document
│   │   │   └── main.ts             # @mlc-ai/web-llm WebGPU engine host
│   │   └── popup/
│   │       ├── index.html          # Extension toolbar popup UI
│   │       ├── main.ts             # Settings, API key storage, Ollama/WebLLM status diagnostics
│   │       └── style.css           # Popup styles
│   ├── core/
│   │   ├── scoring.ts              # Approach A math formula & 35/65 hybrid score combiner
│   │   ├── youtube-api.ts          # Batch stats fetcher + Top 50 comment cleaner
│   │   ├── prompt-builder.ts       # Deterministic prompt template & JSON response sanitizer
│   │   └── cache.ts                # chrome.storage.local 7-day TTL cache manager
│   ├── types/
│   │   └── index.ts                # Shared TypeScript interfaces
│   └── utils/
│       └── dom-helpers.ts          # Safe text-only DOM badge builder (XSS-safe)
├── tests/
│   ├── scoring.test.ts
│   └── prompt-builder.test.ts
├── wxt.config.ts                   # Manifest V3 permissions, host_permissions, CSP ('wasm-unsafe-eval')
├── package.json
└── tsconfig.json
```

## Architectural Principles
- **Separation of Concerns:** `content.ts` never makes external API calls or runs AI; it only extracts `videoId`s and renders badges.
- **Single-Queue GPU Execution:** `background.ts` queues Stage 2 candidate videos sequentially so local Ollama or WebLLM processes 1 video at a time without memory spikes.
- **Manifest V3 Offscreen Isolation:** WebLLM lives exclusively inside `entrypoints/offscreen/` so the background service worker stays lightweight and compliant with Chrome MV3 restrictions.

# AI Vibe Coding Rules

## Before Coding
1. Read relevant docs in `docs/` (`00` through `09`).
2. Inspect existing files in `src/` and `wxt.config.ts`.
3. Verify current architecture and TypeScript types before adding dependencies.
4. Explain the vertical slice scope and list files to create/modify.
5. Ask before changing scope (e.g., adding P1 features) or switching bundlers.

## Never Do
- Never hardcode YouTube Data API keys or personal tokens.
- Never use `innerHTML` with YouTube comment text or video titles (XSS risk).
- Never send all 20 search results to the LLM (always filter via Approach A to Top 3–5 first).
- Never fetch more than 50 comments per video in P0.
- Never load `@mlc-ai/web-llm` directly inside `background.ts` service worker (must use `offscreen` document).
- Never block YouTube page rendering if Ollama or WebGPU fails.

## Implementation Order
Types (`src/types`) -> Core logic (`scoring`, `youtube-api`, `cache`, `prompt-builder`) -> Offscreen WebLLM (`entrypoints/offscreen`) -> Background Router (`entrypoints/background.ts`) -> Content Script UI (`entrypoints/content.ts`) -> Popup UI (`entrypoints/popup`) -> Unit & Manual Tests.

## Required Final Report
```text
Implemented:
Files changed:
Manifest/API changes:
Tests actually run:
Known limitations:
Manual verification:
Next recommended task:
Docs updated:
```

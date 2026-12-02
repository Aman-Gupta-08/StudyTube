# Decision Log

## DL-01: 2-Stage Hybrid Funnel (Approach A -> Approach B)
- **Decision:** Filter 15–20 YouTube search results down to Top 3–5 candidates using Approach A (engagement ratios) before running Approach B (LLM comment analysis).
- **Reason:** Prevents wasting 15+ LLM inferences per search, keeps latency under 2–4 seconds, and stays well within YouTube's 10,000 daily quota units.

## DL-02: Cap Comment Analysis at 50 Relevant Comments
- **Decision:** Use `maxResults=50` with `order=relevance` and filter out comments `<= 15` characters.
- **Reason:** Cuts input tokens in half (~1,800 tokens/video) compared to 100 comments while retaining top-upvoted student reviews.

## DL-03: Local-First AI Routing (Ollama -> WebLLM -> Metrics Only)
- **Decision:** Probe `http://localhost:11434/api/tags` with a 1,000ms timeout first; if unavailable, fall back to `@mlc-ai/web-llm` inside a Manifest V3 Offscreen Document; if WebGPU is unsupported, fall back to Approach A metrics.
- **Reason:** Eliminates recurring cloud server costs ($0/month) when published live while giving power users instant local inference and everyday students zero-setup in-browser AI.

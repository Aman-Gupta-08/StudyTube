# Product Context

## Product
StudyTube AI (YouTube Study Video Quality & Recommendation Extension)

## Product Goal
Help students and self-learners immediately identify the highest-quality, clearest, and most accurate study videos on YouTube search results using a fast 2-stage hybrid scoring pipeline (Quantitative Metrics + Local/In-Browser LLM Comment Analysis).

## Core Problems
- Too many search results for study topics, making it hard to tell which video explains concepts clearly
- Hidden YouTube dislike counts make clickbait and outdated tutorials look legitimate
- Wasting 15–30 minutes watching a tutorial only to discover missing steps, broken code, or shallow explanations
- Cloud-only AI extensions incur recurring API bills or force non-technical users to pay for API keys

## Primary Users
1. Student / Self-Learner (browsing YouTube for tutorials, exam prep, and coding lessons)
2. Power User / Developer (running local Ollama models for zero-latency, zero-cost inference)
3. Extension Maintainer / Open-Source Contributor

## Core Promise
When a user searches a study topic on YouTube, the extension automatically filters top candidates using engagement ratios (Approach A), analyzes up to 50 top viewer comments via Local Ollama with automatic fallback to in-browser WebLLM (Approach B), and injects a clear 10-point Quality Badge and concise pros/warnings directly onto the search results.

## Boundaries
The product does not claim to:
- Guarantee academic grades or exam outcomes
- Watch or verify every second of video frames visually
- Bypass YouTube Terms of Service or scrape private user data
- Run WebLLM on legacy devices that lack WebGPU support (gracefully degrades to Approach A metrics)

## Product Principles
- Student-first & clutter-free UI
- Local-first, zero-server-cost AI (Ollama -> WebLLM fallback)
- Hybrid accuracy (combining hard engagement ratios with qualitative student comment sentiment)
- Privacy-preserving (comments processed locally on user hardware, never stored on external servers)
- Resilient graceful degradation (works even when offline, without Ollama, or without WebGPU)
- Real YouTube data, never fabricated scores

# Data Model

## VideoStats (Approach A Input)
```typescript
interface VideoStats {
  videoId: string;
  title: string;
  channelTitle: string;
  publishedAt: string;
  views: number;
  likes: number;
  commentCount: number;
}
```

## FilteredComment (Approach B Input)
```typescript
interface FilteredComment {
  likes: number;
  text: string; // Cleaned single-line text, length > 15, max 50 items
}
```

## AIAnalysisResult (LLM JSON Output)
```typescript
interface AIAnalysisResult {
  aiScore: number;      // Integer or 1-decimal float clamped 1.0 - 10.0
  verdict: string;      // Max 5-7 words (e.g., "Best for Deep Understanding")
  pros: string[];       // 2-3 concise strengths from student comments
  warnings: string;     // Red flags (e.g., "Outdated v4 syntax") or "None"
}
```

## EvaluatedVideoRecord (Cached & Rendered Output)
```typescript
type InferenceEngine = "ollama" | "webllm" | "metrics-only";

interface EvaluatedVideoRecord {
  videoId: string;
  finalScore: number;       // (0.35 * metricScore) + (0.65 * aiScore), or metricScore if metrics-only
  metricScore: number;      // 0.0 - 10.0 from Approach A
  aiResult: AIAnalysisResult | null;
  engineUsed: InferenceEngine;
  modelName: string;        // e.g., "llama3.2:latest", "Llama-3.2-1B-MLC", or "Formula v1"
  evaluatedAt: number;      // Unix timestamp (ms) for 7-day cache TTL
}
```

## ExtensionSettings (`chrome.storage.local`)
```typescript
interface ExtensionSettings {
  youtubeApiKey: string;
  preferredWebLLMModel: string; // Default: "Llama-3.2-1B-Instruct-q4f16_1-MLC"
  topCandidatesCount: number;   // Default: 4 (Stage 1 -> Stage 2 funnel size)
  autoAnalyzeOnSearch: boolean; // Default: true
}
```

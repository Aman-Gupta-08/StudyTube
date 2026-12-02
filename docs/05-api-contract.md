# Internal Message & External API Contract

## 1. Chrome Runtime Message Bus (`chrome.runtime.sendMessage`)

### `ANALYZE_SEARCH_VIDEOS` (Content Script -> Background)
Request:
```json
{
  "type": "ANALYZE_SEARCH_VIDEOS",
  "videos": [
    { "videoId": "dQw4w9WgXcQ", "title": "React Full Course 2026" }
  ]
}
```
Response:
```json
{
  "success": true,
  "results": {
    "dQw4w9WgXcQ": {
      "videoId": "dQw4w9WgXcQ",
      "finalScore": 9.1,
      "metricScore": 8.4,
      "engineUsed": "ollama",
      "modelName": "llama3.2:latest",
      "aiResult": {
        "aiScore": 9.5,
        "verdict": "Clear step-by-step explanations",
        "pros": ["Great real-world examples", "Explains hooks clearly"],
        "warnings": "None"
      }
    }
  }
}
```

### `OFFSCREEN_WEBLLM_INFER` (Background -> Offscreen Document)
Request:
```json
{
  "target": "offscreen-webllm",
  "type": "INFER",
  "prompt": "Evaluate YouTube study video..."
}
```
Response:
```json
{
  "success": true,
  "data": {
    "aiScore": 8.8,
    "verdict": "Beginner friendly and structured",
    "pros": ["Good pacing", "Clean code"],
    "warnings": "None"
  }
}
```

### `WEBLLM_PROGRESS` (Offscreen -> Background -> Content/Popup)
```json
{
  "type": "WEBLLM_PROGRESS",
  "progress": 0.64,
  "text": "Fetching param cache[12/20]: 64% completed"
}
```

## 2. External APIs

### YouTube Data API v3
- **Stats Batch:** `GET https://www.googleapis.com/youtube/v3/videos?part=statistics,snippet&id={commaSeparatedIds}&key={YT_API_KEY}`
- **Top 50 Comments:** `GET https://www.googleapis.com/youtube/v3/commentThreads?part=snippet&videoId={videoId}&maxResults=50&order=relevance&textFormat=plainText&key={YT_API_KEY}`

### Local Ollama API
- **Health & Models Probe:** `GET http://localhost:11434/api/tags` (Timeout: `1000ms`)
- **JSON Inference:** `POST http://localhost:11434/api/chat` (`{ "model": "...", "messages": [...], "format": "json", "stream": false }`)

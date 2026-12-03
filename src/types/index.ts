export interface VideoStats {
  videoId: string;
  title: string;
  channelTitle: string;
  publishedAt: string;
  views: number;
  likes: number;
  commentCount: number;
}

export interface FilteredComment {
  likes: number;
  text: string;
}

export interface AIAnalysisResult {
  aiScore: number;
  verdict: string;
  pros: string[];
  warnings: string;
}

export type InferenceEngine = 'ollama' | 'webllm' | 'metrics-only';

export interface EvaluatedVideoRecord {
  videoId: string;
  finalScore: number;
  metricScore: number;
  aiResult: AIAnalysisResult | null;
  engineUsed: InferenceEngine;
  modelName: string;
  evaluatedAt: number;
}

export interface ExtensionSettings {
  youtubeApiKey: string;
  preferredWebLLMModel: string;
  topCandidatesCount: number;
  autoAnalyzeOnSearch: boolean;
}

export const DEFAULT_EXTENSION_SETTINGS: ExtensionSettings = {
  youtubeApiKey: '',
  preferredWebLLMModel: 'Llama-3.2-1B-Instruct-q4f16_1-MLC',
  topCandidatesCount: 4,
  autoAnalyzeOnSearch: true,
};

export interface SearchVideoInput {
  videoId: string;
  title: string;
}

export interface AnalyzeSearchVideosMessage {
  type: 'ANALYZE_SEARCH_VIDEOS';
  videos: SearchVideoInput[];
}

export interface AnalyzeSearchVideosResponse {
  success: boolean;
  results: Record<string, EvaluatedVideoRecord>;
  candidateIds?: string[];
  errorCode?: 'MISSING_API_KEY' | 'YOUTUBE_API_ERROR' | 'AUTO_ANALYZE_DISABLED';
  errorMessage?: string;
}

export interface OffscreenWebLLMInferMessage {
  target: 'offscreen-webllm';
  type: 'INFER' | 'OFFSCREEN_WEBLLM_INFER';
  modelId?: string;
  prompt: string;
}

export interface OffscreenWebLLMStatusMessage {
  target: 'offscreen-webllm';
  type: 'STATUS';
  modelId?: string;
}

export type OffscreenWebLLMErrorCode =
  | 'WEBGPU_UNSUPPORTED'
  | 'INFERENCE_ERROR'
  | 'PARSE_ERROR';

export interface OffscreenWebLLMInferResponse {
  success: boolean;
  data?: AIAnalysisResult;
  modelName?: string;
  error?: OffscreenWebLLMErrorCode;
  errorCode?: OffscreenWebLLMErrorCode;
  errorMessage?: string;
}

export interface OffscreenWebLLMStatusResponse {
  webgpuSupported: boolean;
  cachedInBrowser: boolean;
  loaded: boolean;
}

export interface WebLLMProgressMessage {
  type: 'WEBLLM_PROGRESS';
  progress: number;
  text: string;
}

export interface CandidateStatusItem {
  videoId: string;
  metricScore: number;
}

export interface CandidateStatusMessage {
  type: 'CANDIDATE_STATUS';
  candidateIds: string[];
  candidates?: CandidateStatusItem[];
}

export interface VideoEvaluatedMessage {
  type: 'VIDEO_EVALUATED';
  record: EvaluatedVideoRecord;
}

export interface RescanActiveTabMessage {
  type: 'RESCAN_ACTIVE_TAB';
}

export interface GetEngineDiagnosticsMessage {
  type: 'GET_ENGINE_DIAGNOSTICS';
}

export interface EngineDiagnostics {
  ollamaAvailable: boolean;
  ollamaCorsBlocked: boolean;
  ollamaModel: string | null;
  webgpuSupported: boolean | null;
  webllmModelCached: boolean | null;
  activeEngine: InferenceEngine;
  cachedVideoCount: number;
  hasApiKey: boolean;
}

export type RuntimeMessage =
  | AnalyzeSearchVideosMessage
  | OffscreenWebLLMInferMessage
  | OffscreenWebLLMStatusMessage
  | WebLLMProgressMessage
  | CandidateStatusMessage
  | VideoEvaluatedMessage
  | RescanActiveTabMessage
  | GetEngineDiagnosticsMessage;

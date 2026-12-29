export type Bookwork = {
  code: string;
  answer: string;
  working?: string;
  info?: string;
  savedAt?: string;
};

export type AgentMode = 'chat' | 'autopilot';

export type AgentSettings = {
  minDelaySeconds: number;
  maxDelaySeconds: number;
  requestTimeoutSeconds: number;
  retryDelaySeconds: number;
  maxRequestAttempts: number;
  /** When true, thinking waits are shortened to a few seconds. */
  debugMode: boolean;
};

/** Live events emitted by the shared engine for the chat UIs. */
export type AgentEvent =
  | { type: 'log'; text: string; level: string }
  | { type: 'status'; text: string; level: string }
  | { type: 'mode'; mode: AgentMode }
  | { type: 'chat_user'; text: string }
  | { type: 'chat_assistant'; text: string }
  | { type: 'chat_reset' }
  | { type: 'tool_start'; id: string; name: string; args: Record<string, any> }
  | { type: 'tool_end'; id: string; name: string; ok: boolean; summary: string; details?: Record<string, any> };

export type ProviderId =
  | 'gemini'
  | 'openai'
  | 'anthropic'
  | 'openrouter'
  | 'groq'
  | 'mistral'
  | 'deepseek'
  | 'ollama'
  | 'custom';

export type ProviderProtocol = 'gemini' | 'openai' | 'anthropic';

export type ProviderConfig = {
  provider: ProviderId;
  apiKeys: string[];
  model: string;
  baseUrl: string;
  fallbackModels: string[];
  sendScreenshots: boolean;
  temperature?: number;
  maxTokens?: number;
};

export type ImagePart = {
  data: string;
  mimeType: string;
};

export type ToolDefinition = {
  name: string;
  description?: string;
  inputSchema: Record<string, any>;
};

export type ToolCall = {
  id: string;
  name: string;
  arguments: Record<string, any>;
  /** Gemini 3/4 thought signature that must be sent back with the function call. */
  thoughtSignature?: string;
};

export type ToolResultContent = {
  text?: string;
  images?: ImagePart[];
};

export type ChatMessage =
  | { role: 'user'; content: string }
  | { role: 'assistant'; content: string; toolCalls?: ToolCall[]; thoughtSignature?: string }
  | { role: 'tool'; toolCallId: string; name: string; content: ToolResultContent };

export type ChatResponse = {
  text: string;
  toolCalls: ToolCall[];
  thoughtSignature?: string;
};

/** Content blocks returned by MCP tools (text and/or image blocks). */
export type ToolContentBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; data: string; mimeType: string };

export type InteractiveElement = {
  data_ai_id: string;
  selector?: string;
  tag: string;
  role?: string;
  text: string;
  slot?: string;
  ariaLabel?: string;
  isTextInput?: boolean;
};

export type ScanResult = {
  htmlSnippet: string;
  interactiveElements: InteractiveElement[];
  error?: string;
};

export type ElementInfo = {
  selector: string;
  data_ai_id: string;
  tag: string;
  role: string;
  text: string;
  ariaLabel: string;
  slot: string;
};

export type ClickResult = {
  status?: string;
  error?: string;
  note?: string;
  clicked?: ElementInfo;
  interactiveElements?: InteractiveElement[];
};

export type FillResult = {
  status?: string;
  error?: string;
  filled?: ElementInfo & { value: string };
};

export type EvaluateResult = {
  result?: string;
  error?: string;
};

export interface PageEngineApi {
  scan(selector?: string): ScanResult;
  click(selector: string): Promise<ClickResult>;
  fill(selector: string, value: string): Promise<FillResult>;
  evaluate(script: string): Promise<EvaluateResult>;
}

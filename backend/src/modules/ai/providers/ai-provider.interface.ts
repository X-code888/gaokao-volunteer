export interface AiMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface AiProviderConfig {
  apiKey?: string;
  apiKeys?: string[];
  apiUrl: string;
  model: string;
  disableThinking?: boolean;
  label?: string;
  workload?: AiWorkload;
  accountGroup?: string;
  timeoutMs?: number;
  streamTimeoutMs?: number;
  maxTokens?: number;
}

export type AiWorkload = 'default' | 'expert-chat' | 'volunteer-planner' | 'volunteer-report';

export interface AiCallOptions {
  signal?: AbortSignal;
  userId?: string | number;
  workload?: AiWorkload;
  queueEvents?: (event: AiQueueEvent) => void;
}

export interface AiQueueEvent {
  type: 'queue_waiting' | 'queue_active' | 'queue_rejected' | 'queue_timeout';
  workload: AiWorkload;
  position?: number;
  waiting?: number;
  active?: number;
  globalActive?: number;
  message: string;
}

export interface AiProvider {
  /**
   * 调用AI API
   */
  chat(messages: AiMessage[], options?: AiCallOptions): Promise<string>;

  /**
   * 流式调用AI API
   */
  chatStream?(messages: AiMessage[], options?: AiCallOptions): AsyncGenerator<string, void, unknown>;

  /**
   * 测试连接
   */
  testConnection(): Promise<boolean>;
}

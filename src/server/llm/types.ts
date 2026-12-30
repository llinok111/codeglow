export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface LLMProvider {
  name: string;
  model: string;
  complete(messages: ChatMessage[]): Promise<string>;
}

export type LlmConfig =
  | { provider: 'mock'; model: string }
  | {
      provider: 'openai';
      apiKey: string;
      baseUrl: string;
      model: string;
      timeoutMs: number;
    };

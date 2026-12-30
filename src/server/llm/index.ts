import type { LlmConfig, LLMProvider } from './types.js';
import { MockLLMProvider } from './mockProvider.js';
import { OpenAICompatibleProvider } from './openaiProvider.js';

export function createLLMProvider(config: LlmConfig): LLMProvider {
  if (config.provider === 'openai') {
    return new OpenAICompatibleProvider({
      apiKey: config.apiKey,
      baseUrl: config.baseUrl,
      model: config.model,
      timeoutMs: config.timeoutMs,
    });
  }
  return new MockLLMProvider(config.model);
}

export type { ChatMessage, LLMProvider, LlmConfig } from './types.js';
export { MockLLMProvider, generateMockReply } from './mockProvider.js';
export { OpenAICompatibleProvider } from './openaiProvider.js';

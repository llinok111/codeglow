import type { ChatMessage, LLMProvider } from './types.js';

export interface OpenAIProviderOptions {
  apiKey: string;
  baseUrl: string;
  model: string;
  timeoutMs: number;
  fetchImpl?: typeof fetch;
}

export const SYSTEM_PROMPT = [
  'You are CodeGlow, a patient and rigorous senior software engineer AI coding assistant.',
  "Reply in the same language as the user's latest message (English by default).",
  'Lead with the conclusion or approach, then provide runnable code samples.',
  'Put code in fenced Markdown code blocks with a language tag and briefly explain key points and caveats.',
  'If the question lacks details, state the most reasonable assumptions first and mention what the user should clarify.',
].join('\n');

export class OpenAICompatibleProvider implements LLMProvider {
  readonly name = 'openai';
  readonly model: string;
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: OpenAIProviderOptions) {
    this.apiKey = options.apiKey;
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.model = options.model;
    this.timeoutMs = options.timeoutMs;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async complete(messages: ChatMessage[]): Promise<string> {
    const response = await this.fetchImpl(`${this.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: this.model,
        temperature: 0.3,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          ...messages.map((message) => ({ role: message.role, content: message.content })),
        ],
      }),
      signal: AbortSignal.timeout(this.timeoutMs),
    });

    if (!response.ok) {
      let detail = '';
      try {
        const body = (await response.json()) as { error?: { message?: string } };
        detail = body?.error?.message ?? '';
      } catch {
        // ignore non-JSON error bodies
      }
      throw new Error(`OpenAI-compatible endpoint returned ${response.status}${detail ? `: ${detail.slice(0, 200)}` : ''}`);
    }

    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string | null } }>;
    };
    const content = data.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || content.trim().length === 0) {
      throw new Error('OpenAI-compatible endpoint returned no valid content');
    }
    return content.trim();
  }
}

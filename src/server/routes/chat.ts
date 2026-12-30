import { Router } from 'express';
import { ApiError } from '../http/errors.js';
import type { ChatMessage, LLMProvider } from '../llm/types.js';

export interface ChatRouteDeps {
  llm: LLMProvider;
}

const MAX_MESSAGES = 40;
const MAX_MESSAGE_CHARS = 8000;
const MAX_TOTAL_CHARS = 60000;

export function createChatRouter(deps: ChatRouteDeps): Router {
  const router = Router();

  router.post('/', async (req, res) => {
    const body = (typeof req.body === 'object' && req.body !== null ? req.body : {}) as { messages?: unknown };
    const rawMessages = body.messages;
    if (!Array.isArray(rawMessages) || rawMessages.length === 0) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'messages must be a non-empty array');
    }
    if (rawMessages.length > MAX_MESSAGES) {
      throw new ApiError(400, 'VALIDATION_ERROR', `At most ${MAX_MESSAGES} messages are allowed per request`);
    }

    // Only role + content are copied. Any other field (ads, topics, metadata, etc.) is ignored on purpose:
    // ad creatives and topic extraction results must never enter the model context.
    const messages: ChatMessage[] = [];
    let totalChars = 0;
    for (const item of rawMessages) {
      if (typeof item !== 'object' || item === null || Array.isArray(item)) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid message format');
      }
      const record = item as { role?: unknown; content?: unknown };
      if (record.role !== 'user' && record.role !== 'assistant') {
        throw new ApiError(400, 'VALIDATION_ERROR', 'Message role must be user or assistant');
      }
      if (typeof record.content !== 'string') {
        throw new ApiError(400, 'VALIDATION_ERROR', 'Message content must be a string');
      }
      const content = record.content.trim();
      if (content.length === 0) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'Message content cannot be empty');
      }
      if (content.length > MAX_MESSAGE_CHARS) {
        throw new ApiError(400, 'VALIDATION_ERROR', `Each message cannot exceed ${MAX_MESSAGE_CHARS} characters`);
      }
      totalChars += content.length;
      if (totalChars > MAX_TOTAL_CHARS) {
        throw new ApiError(400, 'VALIDATION_ERROR', `Conversation length cannot exceed ${MAX_TOTAL_CHARS} characters`);
      }
      messages.push({ role: record.role, content });
    }
    if (messages[messages.length - 1].role !== 'user') {
      throw new ApiError(400, 'VALIDATION_ERROR', 'The last message must come from the user');
    }

    try {
      const reply = await deps.llm.complete(messages);
      res.json({ reply, provider: deps.llm.name, model: deps.llm.model });
    } catch (error) {
      console.error(
        JSON.stringify({
          time: new Date().toISOString(),
          level: 'error',
          type: 'llm_error',
          provider: deps.llm.name,
          message: error instanceof Error ? error.message.slice(0, 200) : 'unknown error',
        }),
      );
      throw new ApiError(502, 'LLM_ERROR', 'The model service failed. Please try again later or check the LLM configuration.');
    }
  });

  return router;
}

export interface ChatPayloadLimits {
  maxMessages: number;
  maxMessageChars: number;
  maxTotalChars: number;
}

/** Server limits are 40 messages / 8,000 chars each / 60,000 chars total; keep a safety margin. */
export const CHAT_PAYLOAD_LIMITS: ChatPayloadLimits = {
  maxMessages: 38,
  maxMessageChars: 8000,
  maxTotalChars: 56000,
};

/**
 * History to re-send when retrying the last request. A failed regenerate leaves the previous
 * assistant reply at the end of the list; the API requires the last message to come from the
 * user, so that trailing assistant turn must be dropped before retrying.
 */
export function retryHistory<T extends { role: string }>(messages: T[]): T[] {
  const last = messages[messages.length - 1];
  return last && last.role === 'assistant' ? messages.slice(0, -1) : messages;
}

/**
 * Build the request payload from the most recent messages that fit the server's limits.
 * Older turns are dropped first so long conversations keep working instead of failing with
 * "Conversation length cannot exceed 60000 characters".
 */
export function buildChatPayload<T extends { role: string; content: string }>(
  messages: T[],
  limits: ChatPayloadLimits = CHAT_PAYLOAD_LIMITS,
): Array<{ role: T['role']; content: string }> {
  const picked: Array<{ role: T['role']; content: string }> = [];
  let total = 0;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (picked.length >= limits.maxMessages) break;
    const content = messages[index].content.trim();
    if (!content) continue;
    const clipped = content.length > limits.maxMessageChars ? content.slice(0, limits.maxMessageChars) : content;
    if (picked.length > 0 && total + clipped.length > limits.maxTotalChars) break;
    picked.push({ role: messages[index].role, content: clipped });
    total += clipped.length;
  }
  return picked.reverse();
}

/** Slice by Unicode code points so emoji and CJK characters are never split mid-surrogate. */
export function truncateChars(text: string, max: number): string {
  const chars = Array.from(text);
  return chars.length > max ? `${chars.slice(0, max).join('')}…` : text;
}

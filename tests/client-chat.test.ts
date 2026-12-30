import { describe, expect, it } from 'vitest';
import { buildChatPayload, CHAT_PAYLOAD_LIMITS, retryHistory, truncateChars } from '../src/client/lib/chat.js';
import { mergeChatSessions, sessionIndex, sessionsDiffer } from '../src/client/lib/chatSessions.js';

interface Msg {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  updatedAt?: number;
}

function msg(id: string, role: 'user' | 'assistant', content: string): Msg {
  return { id, role, content };
}

describe('chat request payload building', () => {
  it('keeps recent turns within the message-count limit', () => {
    const messages: Msg[] = [];
    for (let i = 0; i < 60; i += 1) {
      messages.push(msg(`m${i}`, i % 2 === 0 ? 'user' : 'assistant', `message ${i}`));
    }
    messages.push(msg('last', 'user', 'final question'));
    const payload = buildChatPayload(messages);
    expect(payload.length).toBe(CHAT_PAYLOAD_LIMITS.maxMessages);
    expect(payload[payload.length - 1]).toEqual({ role: 'user', content: 'final question' });
    expect(payload[0].content).toBe('message 23');
  });

  it('drops oldest turns so long conversations stay under the server total-character limit', () => {
    const messages: Msg[] = [];
    for (let i = 0; i < 20; i += 1) {
      messages.push(msg(`u${i}`, 'user', `Q${i} ` + 'x'.repeat(2500)));
      messages.push(msg(`a${i}`, 'assistant', `A${i} ` + 'y'.repeat(2500)));
    }
    messages.push(msg('last', 'user', 'follow up'));
    const payload = buildChatPayload(messages);
    const total = payload.reduce((sum, item) => sum + item.content.length, 0);
    expect(total).toBeLessThanOrEqual(CHAT_PAYLOAD_LIMITS.maxTotalChars);
    expect(total).toBeLessThanOrEqual(60000);
    expect(payload[payload.length - 1]).toEqual({ role: 'user', content: 'follow up' });
    // The newest turns are kept, the oldest are dropped: follow-up + turns 9..19 (2503/2504 chars each) fit.
    expect(payload).toHaveLength(23);
    expect(payload[0].content.startsWith('Q9 ')).toBe(true);
    expect(payload[0].role).toBe('user');
  });

  it('always keeps the latest message even when it alone exceeds the budget', () => {
    const payload = buildChatPayload([msg('u1', 'user', 'a'.repeat(3000)), msg('u2', 'user', 'b'.repeat(200))], {
      maxMessages: 38,
      maxMessageChars: 8000,
      maxTotalChars: 100,
    });
    expect(payload).toEqual([{ role: 'user', content: 'b'.repeat(200) }]);
  });

  it('skips blank messages and clips a single oversized stored message to the server limit', () => {
    const payload = buildChatPayload(
      [msg('a', 'user', '   '), msg('b', 'assistant', 'z'.repeat(9000)), msg('c', 'user', 'hello')],
      CHAT_PAYLOAD_LIMITS,
    );
    expect(payload).toHaveLength(2);
    expect(payload[0].content).toHaveLength(CHAT_PAYLOAD_LIMITS.maxMessageChars);
    expect(payload[1]).toEqual({ role: 'user', content: 'hello' });
  });
});

describe('retryHistory', () => {
  it('keeps the list when the failed request ended with a user message', () => {
    const list = [msg('u1', 'user', 'hi'), msg('u2', 'user', 'again')];
    expect(retryHistory(list)).toEqual(list);
  });

  it('drops a trailing assistant reply left behind by a failed regenerate', () => {
    const list = [msg('u1', 'user', 'hi'), msg('a1', 'assistant', 'old answer')];
    expect(retryHistory(list)).toEqual([msg('u1', 'user', 'hi')]);
  });

  it('handles an empty list', () => {
    expect(retryHistory([])).toEqual([]);
  });
});

describe('truncateChars', () => {
  it('never splits surrogate pairs when shortening titles or previews', () => {
    const emoji = '😀'.repeat(30);
    const out = truncateChars(`a${emoji}`, 22);
    expect(out.endsWith('…')).toBe(true);
    expect(out).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
    expect(Array.from(out).length).toBe(23);
    expect(out).toBe(`a${'😀'.repeat(21)}…`);
  });

  it('returns short text unchanged', () => {
    expect(truncateChars('hello', 10)).toBe('hello');
  });
});

describe('multi-tab chat session merge', () => {
  const session = (id: string, updatedAt: number) => ({ id, updatedAt });

  it('keeps a session created in another tab while this tab was open', () => {
    const local = [session('b', 200)];
    const remote = [session('a', 100), session('b', 200)];
    const { merged, changed } = mergeChatSessions(local, remote, { b: 200 });
    expect(merged.map((s) => s.id)).toEqual(['b', 'a']);
    expect(changed).toBe(true);
  });

  it('propagates a deletion made in this tab instead of resurrecting the remote copy', () => {
    const local: Array<{ id: string; updatedAt: number }> = [];
    const remote = [session('a', 100), session('b', 200)];
    const { merged } = mergeChatSessions(local, remote, { a: 100, b: 200 });
    expect(merged).toEqual([]);
  });

  it('propagates a deletion made in another tab', () => {
    const local = [session('a', 100), session('b', 200)];
    const remote = [session('b', 200)];
    const { merged, changed } = mergeChatSessions(local, remote, { a: 100, b: 200 });
    expect(merged.map((s) => s.id)).toEqual(['b']);
    expect(changed).toBe(true);
  });

  it('keeps the newer copy when both tabs updated the same session', () => {
    const local = [session('a', 100)];
    const remote = [session('a', 300)];
    expect(mergeChatSessions(local, remote, { a: 100 }).merged).toEqual([session('a', 300)]);
    expect(mergeChatSessions([session('a', 500)], [session('a', 300)], { a: 300 }).merged).toEqual([
      session('a', 500),
    ]);
  });

  it('treats a wiped storage snapshot as empty instead of deleting local sessions', () => {
    const local = [session('a', 100), session('b', 200)];
    const { merged, changed } = mergeChatSessions(local, [], {});
    expect(merged.map((s) => s.id)).toEqual(['b', 'a']);
    expect(changed).toBe(true);
  });

  it('reports no change once both sides agree, and sessionIndex tracks the agreed snapshot', () => {
    const local = [session('b', 200), session('a', 100)];
    const index = sessionIndex(local);
    expect(index).toEqual({ a: 100, b: 200 });
    const { merged, changed } = mergeChatSessions(local, local, index);
    expect(changed).toBe(false);
    expect(sessionsDiffer(local, merged)).toBe(false);
    expect(sessionsDiffer(local, [session('b', 200)])).toBe(true);
  });
});

import type { ChatMessage } from './types.js';

const FENCE = '```';

function block(lang: string, code: string): string {
  return `${FENCE}${lang}\n${code}\n${FENCE}`;
}

function excerptOf(text: string, max = 40): string {
  const cleaned = text.replace(/[`*_#[\]<>]/g, '').replace(/\s+/g, ' ').trim();
  return cleaned.length > max ? `${cleaned.slice(0, max)}…` : cleaned;
}

function greetingReply(): string {
  return [
    "Hi! I'm **CodeGlow**, your AI coding assistant running in local Mock mode.",
    '',
    'Ask me to write, explain, or debug code — for example: "Write a debounce function in TypeScript", "How do I fetch data in React?", or "Write a SQL query for daily new users".',
  ].join('\n');
}

function capabilitiesReply(): string {
  return [
    "Here's what I can do in local Mock mode:",
    '',
    '- Write runnable snippets for TypeScript, React, SQL, Python, CSS, Bash, Dockerfiles, and more.',
    '- Explain programming concepts such as the JavaScript event loop, closures, and async patterns.',
    '- Help debug errors and suggest a step-by-step troubleshooting plan.',
    '- Continue multi-turn conversations: ask for more detail or a follow-up change.',
    '',
    'I run on a deterministic local rule engine with no API key. To connect a real model, set `LLM_PROVIDER=openai` and `OPENAI_API_KEY` in `.env` (any OpenAI-compatible endpoint works).',
  ].join('\n');
}

const DEBOUNCE_CODE = `export function debounce<T extends (...args: any[]) => void>(fn: T, wait = 300) {
  let timer: ReturnType<typeof setTimeout> | null = null;

  return function (this: unknown, ...args: Parameters<T>) {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      fn.apply(this, args);
    }, wait);
  };
}

// Usage
const onSearch = debounce((keyword: string) => {
  console.log('search:', keyword);
}, 400);

onSearch('rea');
onSearch('react'); // only the last call runs after 400ms`;

const DEBOUNCE_CANCEL_CODE = `export function debounce<T extends (...args: any[]) => void>(fn: T, wait = 300) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastArgs: Parameters<T> | null = null;
  let lastThis: unknown = null;

  function invoke() {
    if (!lastArgs) return;
    const args = lastArgs;
    const ctx = lastThis;
    timer = null;
    lastArgs = null;
    lastThis = null;
    fn.apply(ctx, args);
  }

  function debounced(this: unknown, ...args: Parameters<T>) {
    lastArgs = args;
    lastThis = this;
    if (timer) clearTimeout(timer);
    timer = setTimeout(invoke, wait);
  }

  debounced.cancel = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    lastArgs = null;
    lastThis = null;
  };

  debounced.flush = () => {
    if (!timer) return;
    clearTimeout(timer);
    invoke();
  };

  return debounced;
}`;

const REACT_FETCH_CODE = `import { useEffect, useState } from 'react';

interface User {
  id: string;
  name: string;
}

export function UserList({ query }: { query: string }) {
  const [users, setUsers] = useState<User[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    fetch(\`/api/users?q=\${encodeURIComponent(query)}\`, { signal: controller.signal })
      .then((res) => {
        if (!res.ok) throw new Error(\`Request failed: \${res.status}\`);
        return res.json() as Promise<User[]>;
      })
      .then((data) => setUsers(data))
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Unknown error');
      })
      .finally(() => setLoading(false));

    return () => controller.abort();
  }, [query]);

  if (loading) return <p>Loading…</p>;
  if (error) return <p role="alert">{error}</p>;
  return <ul>{users.map((user) => <li key={user.id}>{user.name}</li>)}</ul>;
}`;

const SQL_CODE = `WITH first_seen AS (
  SELECT user_id, MIN(created_at) AS first_at
  FROM events
  WHERE event_type = 'signup'
  GROUP BY user_id
)
SELECT
  DATE(first_at) AS signup_date,
  COUNT(*) AS new_users
FROM first_seen
GROUP BY DATE(first_at)
ORDER BY signup_date DESC;`;

const PYTHON_QUICK_SORT_CODE = `def quick_sort(items: list[int]) -> list[int]:
    if len(items) <= 1:
        return items
    pivot = items[len(items) // 2]
    left = [x for x in items if x < pivot]
    middle = [x for x in items if x == pivot]
    right = [x for x in items if x > pivot]
    return quick_sort(left) + middle + quick_sort(right)


if __name__ == "__main__":
    print(quick_sort([5, 2, 9, 1, 5, 6]))`;

const EVENT_LOOP_CODE = `console.log('1: synchronous');

setTimeout(() => {
  console.log('4: macrotask (timers)');
}, 0);

Promise.resolve().then(() => {
  console.log('3: microtask (promise)');
});

queueMicrotask(() => {
  console.log('3b: microtask (queueMicrotask)');
});

console.log('2: synchronous');`;

const ARRAY_CODE = `const rows = [
  { id: 1, team: 'core', name: 'Ada' },
  { id: 2, team: 'web', name: 'Linus' },
  { id: 1, team: 'core', name: 'Ada' },
];

const deduped = [...new Map(rows.map((row) => [row.id, row])).values()];

const grouped = Object.groupBy(rows, (row) => row.team);
console.log(deduped, grouped);`;

const CSS_CENTER_CODE = `.container {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 100vh;
}

/* Alternative: CSS Grid */
.grid-center {
  display: grid;
  place-items: center;
  min-height: 100vh;
}`;

const GIT_UNDO_CODE = `# Keep the changes staged, undo only the last commit
git reset --soft HEAD~1

# Keep the changes unstaged
git reset HEAD~1

# Undo a commit that was already pushed (creates a new commit)
git revert HEAD`;

const EXPRESS_CODE = `import express from 'express';

const app = express();
app.use(express.json());

app.post('/api/tasks', (req, res) => {
  const { title } = req.body as { title?: string };
  if (!title || title.trim().length === 0) {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'title is required' } });
    return;
  }
  res.status(201).json({ id: crypto.randomUUID(), title: title.trim() });
});

app.listen(3000, () => {
  console.log('API listening on http://127.0.0.1:3000');
});`;

const DOCKERFILE_CODE = `FROM node:24-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
RUN npm ci --omit=dev
COPY --from=build /app/dist ./dist
USER node
EXPOSE 3000
CMD ["node", "dist/server/index.js"]`;

const DEBUG_CODE = `async function fetchWithRetry<T>(url: string, attempts = 3): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(\`HTTP \${response.status}\`);
      return (await response.json()) as T;
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, attempt * 300));
    }
  }
  throw lastError;
}`;

const GENERAL_CODE = `interface Task<T> {
  run: () => Promise<T>;
  retries?: number;
}

export async function runTask<T>(task: Task<T>): Promise<T> {
  const maxAttempts = Math.max(1, task.retries ?? 1);
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await task.run();
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}`;

function debounceReply(addCancel: boolean): string {
  if (addCancel) {
    return [
      'Here is the debounce utility with `cancel()` and `flush()` controls:',
      '',
      block('typescript', DEBOUNCE_CANCEL_CODE),
      '',
      '### How it works',
      '- `cancel()` clears the pending timer and drops the stored arguments.',
      '- `flush()` runs the pending call immediately (if any) and resets the timer.',
      '- `lastArgs` / `lastThis` preserve the latest call so the trailing invocation uses the newest arguments.',
    ].join('\n');
  }
  return [
    'A debounce function delays `fn` until `wait` milliseconds have passed since the last call:',
    '',
    block('typescript', DEBOUNCE_CODE),
    '',
    '### Key points',
    '- `clearTimeout` resets the timer on every call, so only the final call runs.',
    '- `Parameters<T>` keeps the wrapped function type-safe.',
    '- Need to abort a pending call? Ask me to "add cancel" and I will extend it with `cancel()` and `flush()`.',
  ].join('\n');
}

function reactReply(): string {
  return [
    'Use `useEffect` with an `AbortController` so stale requests are cancelled when inputs change or the component unmounts:',
    '',
    block('tsx', REACT_FETCH_CODE),
    '',
    '### Key points',
    '- The effect returns `() => controller.abort()`, which prevents race conditions and state updates after unmount.',
    '- Track loading and error states separately so the UI stays predictable.',
    '- In production, consider a data library (TanStack Query, SWR) for caching and retries.',
  ].join('\n');
}

function sqlReply(): string {
  return [
    'Group signups by day using a `WITH` clause to find each user’s first signup:',
    '',
    block('sql', SQL_CODE),
    '',
    '### Key points',
    '- `WITH first_seen` (a CTE) isolates the first signup per user before aggregation.',
    '- `COUNT(*) AS new_users` counts distinct users per day because `first_seen` has one row per user.',
    '- Add a `WHERE first_at >= ?` filter to limit the report to a date range.',
  ].join('\n');
}

function pythonReply(): string {
  return [
    'Here is a concise Python implementation of quick sort:',
    '',
    block('python', PYTHON_QUICK_SORT_CODE),
    '',
    '### Key points',
    '- The `pivot` is the middle element; `left`, `middle`, and `right` partitions are sorted recursively.',
    '- Average time complexity is O(n log n); worst case is O(n²) if pivots are consistently unbalanced.',
  ].join('\n');
}

function eventLoopReply(): string {
  return [
    'The JavaScript event loop alternates between the call stack, microtasks, and macrotasks:',
    '',
    block('javascript', EVENT_LOOP_CODE),
    '',
    '### Output order',
    '1. Synchronous code runs first: `1`, `2`.',
    '2. Microtasks (promises, `queueMicrotask`) run before the next macrotask: `3`, `3b`.',
    '3. Macrotasks (`setTimeout`) run last: `4`.',
    '',
    'Microtasks are drained completely after each macrotask, which is why a long microtask chain can starve rendering.',
  ].join('\n');
}

function arrayReply(): string {
  return [
    'Deduplicate with a `Map` and group with `Object.groupBy`:',
    '',
    block('javascript', ARRAY_CODE),
    '',
    '### Key points',
    '- `new Map(rows.map(...))` keeps the last value for each key.',
    '- `Object.groupBy` (Node 21+, modern browsers) returns an object keyed by the grouping value.',
  ].join('\n');
}

function cssReply(): string {
  return [
    'Use Flexbox (or CSS Grid) to center an element horizontally and vertically:',
    '',
    block('css', CSS_CENTER_CODE),
    '',
    '### Key points',
    '- Flexbox centers children on both axes with `align-items` and `justify-content`.',
    '- `display: grid; place-items: center;` is the shortest modern alternative.',
  ].join('\n');
}

function gitReply(): string {
  return [
    'To undo the most recent commit, choose the command that matches whether it was pushed:',
    '',
    block('bash', GIT_UNDO_CODE),
    '',
    '### Key points',
    '- `--soft` keeps your changes staged; omit it to keep them unstaged.',
    '- Use `git revert` for shared branches so history is never rewritten.',
  ].join('\n');
}

function expressReply(): string {
  return [
    'Here is a minimal Express endpoint with validation:',
    '',
    block('typescript', EXPRESS_CODE),
    '',
    '### Key points',
    '- `express.json()` parses JSON bodies before the handler runs.',
    '- Return `400` with a structured error object for invalid input, and `201` for created resources.',
  ].join('\n');
}

function dockerReply(): string {
  return [
    'Use a multi-stage Dockerfile to keep the runtime image small:',
    '',
    block('dockerfile', DOCKERFILE_CODE),
    '',
    '### Key points',
    '- The build stage installs dev dependencies and compiles TypeScript/Vite assets.',
    '- The runtime stage copies only production dependencies and `dist`, then drops to the non-root `node` user.',
  ].join('\n');
}

function debugReply(): string {
  return [
    'Here is a practical troubleshooting plan:',
    '',
    '1. Reproduce the failure and capture the exact error message, stack trace, and request id.',
    '2. Check the boundary where it fails (input validation, network response, database query, or rendering).',
    '3. Add structured logs around that boundary — never log secrets or raw user content.',
    '4. Wrap flaky external calls with a timeout and bounded retries:',
    '',
    block('typescript', DEBUG_CODE),
    '',
    'If you share the error text or a minimal snippet, I can narrow it down further.',
  ].join('\n');
}

function generalReply(text: string): string {
  const excerpt = excerptOf(text);
  return [
    `I'm running in **local Mock mode**, so I don't have a dedicated template for "${excerpt}" yet — here is a runnable TypeScript skeleton you can adapt:`,
    '',
    block('typescript', GENERAL_CODE),
    '',
    '### Suggested next steps',
    '- Split the problem into input, processing, and output, then implement the smallest working version first.',
    '- Ask a more specific question, for example "Write a TypeScript fetch wrapper with retries" or "Sort a list of objects in Python".',
    '- To get free-form answers for any question, set `LLM_PROVIDER=openai` and `OPENAI_API_KEY` in `.env` to connect any OpenAI-compatible endpoint.',
  ].join('\n');
}

type EnglishTopic =
  | 'debounce'
  | 'react'
  | 'sql'
  | 'python'
  | 'event-loop'
  | 'array'
  | 'css'
  | 'git'
  | 'express'
  | 'docker'
  | 'debug'
  | 'general';

function detectEnglishTopic(text: string): EnglishTopic {
  const lower = text.toLowerCase();
  if (/\bdebounce\b|\bthrottle\b/.test(lower)) return 'debounce';
  if (/\breact\b|\buseEffect\b/i.test(text) || (/\bfetch\b/.test(lower) && /\b(data|api|request|component)\b/.test(lower))) {
    return 'react';
  }
  if (/\bsql\b|\bselect\b.*\bfrom\b|\bgroup by\b|\bdaily new users\b|\bnew users\b|\bjoin\b.*\b(table|tables)\b/.test(lower)) {
    return 'sql';
  }
  if (/\bquick\s*sort\b|\bquicksort\b|\bpython\b/.test(lower)) return 'python';
  if (/\bevent loop\b/.test(lower)) return 'event-loop';
  if (/\bdedup|\bduplicate|\bgroup\b.*\b(array|by)\b|\barray\b/.test(lower)) return 'array';
  if (/\bcss\b|\bcenter\b.*\b(div|element|horizontally|vertically)\b|\bhorizontally and vertically\b/.test(lower)) {
    return 'css';
  }
  if (/\bgit\b/.test(lower)) return 'git';
  if (/\bexpress\b|\brest api\b|\bnode(\.js)?\s+(api|server|endpoint)\b|\bendpoint\b/.test(lower)) return 'express';
  if (/\bdockerfile\b|\bdocker\b|\bcontaineri[sz]e\b/.test(lower)) return 'docker';
  if (/\berror\b|\bexception\b|\bnot working\b|\bfail(s|ed|ing)?\b|\bbug\b|\bstack trace\b|\bcrash/.test(lower)) {
    return 'debug';
  }
  return 'general';
}

function replyForTopic(topic: EnglishTopic, text: string): string {
  switch (topic) {
    case 'debounce':
      return debounceReply(/\bcancel\b|\bflush\b|\babort\b/.test(text.toLowerCase()));
    case 'react':
      return reactReply();
    case 'sql':
      return sqlReply();
    case 'python':
      return pythonReply();
    case 'event-loop':
      return eventLoopReply();
    case 'array':
      return arrayReply();
    case 'css':
      return cssReply();
    case 'git':
      return gitReply();
    case 'express':
      return expressReply();
    case 'docker':
      return dockerReply();
    case 'debug':
      return debugReply();
    default:
      return generalReply(text);
  }
}

function followUpTopic(history: ChatMessage[]): EnglishTopic | null {
  const previousText = history
    .slice(-4)
    .map((message) => message.content)
    .join('\n');
  if (!previousText.trim()) return null;
  return detectEnglishTopic(previousText);
}

function followUpReply(topic: EnglishTopic, text: string): string {
  const lower = text.toLowerCase();
  if (topic === 'debounce') {
    if (/\bcancel\b|\babort\b|\bflush\b/.test(lower)) return debounceReply(true);
    return [
      'The debounce pattern relies on a **closure** to keep the timer between calls:',
      '',
      '- Each call to the returned function clears the previous timer and schedules a new one.',
      '- The closure keeps `timer` private, so callers cannot corrupt it.',
      '- `fn.apply(this, args)` preserves both the receiver and the latest arguments.',
      '',
      'Want an abortable version? Ask me to "add cancel" and I will include `cancel()` and `flush()`.',
    ].join('\n');
  }
  if (topic === 'react') {
    return [
      'The key detail is cleanup: the function returned from `useEffect` calls `controller.abort()`.',
      '',
      '- When `query` changes or the component unmounts, React runs the cleanup before the next effect.',
      '- Aborting rejects `fetch` with an `AbortError`, which we ignore so stale errors never reach the UI.',
      '- Always set loading state in `finally` so a cancelled request does not leave a spinner stuck.',
    ].join('\n');
  }
  if (topic === 'sql') {
    return [
      'The query works in two stages:',
      '',
      '1. `first_seen` computes each user’s earliest signup with `MIN(created_at)` grouped by `user_id`.',
      '2. The outer query counts those rows per calendar day with `COUNT(*) AS new_users`.',
      '',
      'For a rolling 7-day report, add `WHERE first_at >= CURRENT_DATE - INTERVAL \'7 days\'` before grouping.',
    ].join('\n');
  }
  if (topic === 'python') {
    return [
      'Quick sort picks a `pivot` and partitions the list into `left` (< pivot), `middle` (== pivot), and `right` (> pivot).',
      '',
      '- Recursion sorts each partition; concatenating them yields the sorted list.',
      '- Using a three-way partition handles duplicates efficiently.',
    ].join('\n');
  }
  if (topic === 'event-loop') {
    return [
      'Think of the event loop as a loop that picks one macrotask, runs it to completion, then drains **all** microtasks before painting or picking the next macrotask.',
      '',
      '- Promises and `queueMicrotask` enqueue microtasks.',
      '- `setTimeout`, I/O callbacks, and UI events are macrotasks.',
    ].join('\n');
  }
  if (topic === 'docker') {
    return [
      'The multi-stage build keeps the final image small:',
      '',
      '- Stage 1 (`build`) installs all dependencies and compiles the app.',
      '- Stage 2 copies only `node_modules` (production), `dist`, and `package.json`, then runs as the non-root `node` user.',
    ].join('\n');
  }
  if (topic === 'express') {
    return [
      'Add validation and structured errors at the route boundary:',
      '',
      '- Reject missing fields with `400` and a machine-readable error code.',
      '- Wrap async handlers with `try/catch` and forward failures to a central error middleware.',
    ].join('\n');
  }
  return [
    `Here is a deeper look at "${excerptOf(text)}":`,
    '',
    '- Start from the smallest reproducible example and verify one assumption at a time.',
    '- Keep pure logic separate from I/O so it is easy to test.',
    '- Add tests for the happy path and at least one failure path.',
    '',
    'Ask a more specific follow-up (for example "show the TypeScript version" or "add tests") and I will tailor the answer.',
  ].join('\n');
}

export function generateEnglishMockReply(messages: ChatMessage[]): string {
  const lastUserIndex = messages.map((message) => message.role).lastIndexOf('user');
  if (lastUserIndex < 0) return greetingReply();
  const text = messages[lastUserIndex].content.trim();
  const history = messages.slice(0, lastUserIndex);
  const lower = text.toLowerCase();

  if (/^(hi|hello|hey|hiya|good (morning|afternoon|evening))[!.,\s]*$/i.test(text)) {
    return greetingReply();
  }
  if (/\b(what can you do|who are you|what do you do|capabilities|how do i use (you|this))\b/i.test(lower)) {
    return capabilitiesReply();
  }

  const followUp = /\b(more detail|more details|explain more|elaborate|why|how does it work|in more detail|go deeper|continue|add cancel|cancel|flush|next step|example)\b/i.test(
    lower,
  );
  if (followUp && history.length > 0) {
    const topic = followUpTopic(history);
    if (topic) return followUpReply(topic, text);
  }

  const topic = detectEnglishTopic(text);
  if (topic !== 'general') return replyForTopic(topic, text);

  if (followUp && history.length > 0) {
    return followUpReply('general', text);
  }
  return generalReply(text);
}

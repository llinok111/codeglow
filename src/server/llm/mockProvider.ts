import type { ChatMessage, LLMProvider } from './types.js';
import { generateEnglishMockReply } from './mockProviderEn.js';

type Topic =
  | 'debounce'
  | 'throttle'
  | 'react-fetch'
  | 'sql'
  | 'python'
  | 'regex'
  | 'git'
  | 'css'
  | 'express'
  | 'js-array'
  | 'promise'
  | 'event-loop'
  | 'algorithm'
  | 'docker'
  | 'typescript'
  | 'test'
  | 'debug'
  | 'general';

const FENCE = '```';

function block(lang: string, code: string): string {
  return `${FENCE}${lang}\n${code}\n${FENCE}`;
}

function excerptOf(text: string, max = 28): string {
  const cleaned = text.replace(/[`*_#[\]<>]/g, '').replace(/\s+/g, ' ').trim();
  return cleaned.length > max ? `${cleaned.slice(0, max)}…` : cleaned;
}

function stripForMatching(text: string): string {
  return text.toLowerCase();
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

// 使用示例
const onSearch = debounce((keyword: string) => {
  console.log('搜索：', keyword);
}, 400);

onSearch('rea');
onSearch('react'); // 只有最后一次会在 400ms 后执行`;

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
    if (timer) {
      clearTimeout(timer);
      invoke();
    }
  };

  return debounced;
}

// 组件卸载或切换条件时取消等待中的调用
const search = debounce((value: string) => fetch('/api/search?q=' + encodeURIComponent(value)), 300);
search('react');
search.cancel();`;

const THROTTLE_CODE = `export function throttle<T extends (...args: any[]) => void>(fn: T, interval = 300) {
  let last = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;

  return function (this: unknown, ...args: Parameters<T>) {
    const now = Date.now();
    const remaining = interval - (now - last);

    if (remaining <= 0) {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      last = now;
      fn.apply(this, args);
    } else if (!timer) {
      timer = setTimeout(() => {
        last = Date.now();
        timer = null;
        fn.apply(this, args);
      }, remaining);
    }
  };
}

// 滚动监听：每 200ms 最多执行一次
window.addEventListener('scroll', throttle(() => {
  console.log('scrollY =', window.scrollY);
}, 200));`;

const REACT_FETCH_CODE = `import { useEffect, useState } from 'react';

interface FetchState<T> {
  data: T | null;
  loading: boolean;
  error: string | null;
}

export function useFetch<T>(url: string): FetchState<T> {
  const [state, setState] = useState<FetchState<T>>({ data: null, loading: true, error: null });

  useEffect(() => {
    const controller = new AbortController();
    setState({ data: null, loading: true, error: null });

    fetch(url, { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error('请求失败：' + res.status);
        return (await res.json()) as T;
      })
      .then((data) => setState({ data, loading: false, error: null }))
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setState({
          data: null,
          loading: false,
          error: err instanceof Error ? err.message : '未知错误',
        });
      });

    return () => controller.abort();
  }, [url]);

  return state;
}

// 在组件中使用
// const { data, loading, error } = useFetch<User[]>('/api/users');`;

const SQL_CODE = `WITH first_seen AS (
  SELECT user_id, DATE(MIN(created_at)) AS signup_date
  FROM events
  WHERE event_name = 'user_created'
  GROUP BY user_id
)
SELECT signup_date, COUNT(*) AS new_users
FROM first_seen
WHERE signup_date >= DATE('now', '-6 days')
GROUP BY signup_date
ORDER BY signup_date;`;

const PYTHON_GROUP_CODE = `from collections import defaultdict
from typing import Any

def group_by(items: list[dict[str, Any]], key: str) -> dict[str, list[dict[str, Any]]]:
    groups: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for item in items:
        groups[str(item[key])].append(item)
    return dict(groups)

if __name__ == '__main__':
    records = [
        {'name': 'Ada', 'team': 'platform'},
        {'name': 'Linus', 'team': 'kernel'},
        {'name': 'Grace', 'team': 'platform'},
    ]
    print(group_by(records, 'team'))`;

const PYTHON_SORT_CODE = `def quick_sort(nums: list[int]) -> list[int]:
    if len(nums) <= 1:
        return nums[:]
    pivot = nums[len(nums) // 2]
    left = [x for x in nums if x < pivot]
    middle = [x for x in nums if x == pivot]
    right = [x for x in nums if x > pivot]
    return quick_sort(left) + middle + quick_sort(right)

if __name__ == '__main__':
    print(quick_sort([5, 2, 9, 1, 5, 6]))  # [1, 2, 5, 5, 6, 9]`;

const PYTHON_REQUESTS_CODE = `import requests

def fetch_json(url: str, timeout: float = 5.0) -> dict:
    response = requests.get(url, timeout=timeout, headers={'User-Agent': 'codeglow-demo/1.0'})
    response.raise_for_status()
    return response.json()

if __name__ == '__main__':
    data = fetch_json('https://httpbin.org/get')
    print(data.get('headers'))`;

const REGEX_CODE = `const EMAIL_RE = /^[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}$/;

export function isEmail(input: string): boolean {
  return EMAIL_RE.test(input.trim());
}

// 从文本中提取版本号，例如 v1.2.3
const VERSION_RE = /v(\\d+)\\.(\\d+)\\.(\\d+)/g;

export function extractVersions(text: string): string[] {
  return Array.from(text.matchAll(VERSION_RE), (match) => match[0]);
}

console.log(isEmail('dev@example.com')); // true
console.log(extractVersions('升级到 v2.4.1 后，v2.5.0 也发布了')); // ['v2.4.1', 'v2.5.0']`;

const GIT_CODE = `# 查看当前状态与最近提交
git status
git log --oneline -5

# 撤销最近一次提交，但保留改动在工作区
git reset --soft HEAD~1

# 只把某个文件从暂存区撤下
git restore --staged path/to/file.ts

# 新建并切换到功能分支
git switch -c feature/ad-slot

# 拉取远端主干并以合并方式同步（不改写历史）
git fetch origin main
git merge origin/main`;

const CSS_CODE = `/* 1. Flex 水平垂直居中 */
.center {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 100vh;
}

/* 2. 自适应卡片网格：窄屏 1 列，宽屏自动多列 */
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: 16px;
  max-width: 1120px;
  margin-inline: auto;
  padding-inline: 16px;
}

/* 3. 标题字号随视口平滑缩放 */
.title {
  font-size: clamp(1.5rem, 2.5vw + 0.75rem, 2.75rem);
  line-height: 1.2;
}`;

const EXPRESS_CODE = `import express from 'express';

const app = express();
app.use(express.json({ limit: '64kb' }));

app.get('/api/todos', async (_req, res) => {
  const todos = await db.listTodos();
  res.json({ todos });
});

app.post('/api/todos', async (req, res) => {
  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
  if (!title) {
    res.status(400).json({ error: 'title 不能为空' });
    return;
  }
  const todo = await db.createTodo(title);
  res.status(201).json({ todo });
});

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: '服务器内部错误' });
});

app.listen(3000, '127.0.0.1', () => {
  console.log('API 已启动：http://127.0.0.1:3000');
});`;

const ARRAY_CODE = `const users = [
  { id: 3, name: 'Ada', role: 'admin' },
  { id: 1, name: 'Linus', role: 'member' },
  { id: 3, name: 'Ada', role: 'admin' },
];

// 按 id 去重（保留最后一次出现）
const unique = Array.from(new Map(users.map((user) => [user.id, user])).values());

// 按角色分组（现代浏览器 / Node 21+ 支持 Object.groupBy）
const byRole = Object.groupBy(users, (user) => user.role);

// 排序（不修改原数组）
const sorted = [...users].sort((a, b) => a.id - b.id);

console.log(unique.length, byRole, sorted.map((user) => user.id));`;

const PROMISE_CODE = `async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;

  async function run() {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await worker(items[index], index);
    }
  }

  const runners = Array.from({ length: Math.min(limit, items.length) }, () => run());
  await Promise.all(runners);
  return results;
}

// 一次最多并发 3 个请求，结果顺序与输入一致
const pages = await mapWithConcurrency([1, 2, 3, 4, 5], 3, async (page) => {
  const res = await fetch('/api/items?page=' + page);
  return res.json();
});`;

const EVENT_LOOP_CODE = `console.log('1 同步代码');

setTimeout(() => console.log('2 宏任务 timeout'), 0);

Promise.resolve().then(() => console.log('3 微任务 then'));

queueMicrotask(() => console.log('4 微任务 queueMicrotask'));

console.log('5 同步代码结束');

// 输出顺序：
// 1 同步代码
// 5 同步代码结束
// 3 微任务 then
// 4 微任务 queueMicrotask
// 2 宏任务 timeout`;

const ALGORITHM_CODE = `export function lowerBound(nums: number[], target: number): number {
  let lo = 0;
  let hi = nums.length;

  while (lo < hi) {
    const mid = lo + ((hi - lo) >> 1);
    if (nums[mid] < target) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo;
}

// 有序数组中第一个 >= target 的下标
console.log(lowerBound([1, 3, 5, 7, 9], 6)); // 3
console.log(lowerBound([1, 3, 5, 7, 9], 5)); // 2`;

const TWO_SUM_CODE = `export function twoSum(nums: number[], target: number): [number, number] | null {
  const seen = new Map<number, number>();

  for (let i = 0; i < nums.length; i += 1) {
    const need = target - nums[i];
    if (seen.has(need)) return [seen.get(need)!, i];
    seen.set(nums[i], i);
  }
  return null;
}

console.log(twoSum([2, 7, 11, 15], 9)); // [0, 1]`;

const DOCKER_CODE = `# 多阶段构建：先编译，再拷贝产物到精简运行镜像
FROM node:24-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:24-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
RUN npm ci --omit=dev
COPY --from=build /app/dist ./dist
EXPOSE 8787
CMD ["node", "dist/server/index.js"]`;

const TS_CODE = `type Result<T, E = Error> =
  | { ok: true; value: T }
  | { ok: false; error: E };

async function safeJson<T>(res: Response): Promise<Result<T, string>> {
  try {
    return { ok: true, value: (await res.json()) as T };
  } catch {
    return { ok: false, error: '响应不是合法 JSON' };
  }
}

// 使用后可借助判别字段收窄类型
async function main() {
  const response = await fetch('/api/user');
  const result = await safeJson<{ id: string }>(response);

  if (result.ok) {
    console.log(result.value.id);
  } else {
    console.error(result.error);
  }
}`;

const TEST_CODE = `import { describe, expect, it, vi } from 'vitest';
import { debounce } from '../src/debounce';

describe('debounce', () => {
  it('在等待时间结束后只执行最后一次调用', () => {
    vi.useFakeTimers();
    const fn = vi.fn();
    const debounced = debounce(fn, 200);

    debounced('a');
    debounced('b');
    vi.advanceTimersByTime(199);
    expect(fn).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledWith('b');
    vi.useRealTimers();
  });
});`;

const DEBUG_CODE = `try {
  const data = JSON.parse(raw);
  console.log('解析成功', data);
} catch (error) {
  console.error('JSON 解析失败', {
    raw: raw.slice(0, 200),
    error: error instanceof Error ? error.message : error,
  });
}`;

interface TopicTemplate {
  label: string;
  reply: (text: string) => string;
}

const TOPIC_TEMPLATES: Record<Exclude<Topic, 'general' | 'debug'>, TopicTemplate> = {
  debounce: {
    label: '防抖（debounce）',
    reply: () => [
      '### 思路',
      '防抖会在事件停止触发 `wait` 毫秒后才执行一次回调，常用于搜索框联想、窗口 resize 等高频场景。每次触发都会清除上一次的定时器，只保留最后一次调用的参数和 `this`。',
      '',
      block('typescript', DEBOUNCE_CODE),
      '',
      '### 使用建议',
      '- 搜索框建议设置 `300–400ms`；输入框实时校验可以更短。',
      '- React 组件里在 `useEffect` 的清理函数中调用取消方法，避免卸载后仍触发回调。',
      '- 需要「取消等待」或「立即执行」时，可以继续让我加上 `cancel()` / `flush()`。',
    ].join('\n'),
  },
  throttle: {
    label: '节流（throttle）',
    reply: () => [
      '### 思路',
      '节流保证回调在固定时间窗口内最多执行一次，适合滚动监听、拖拽、按钮防连点等场景。下面这个实现同时支持首次立即执行和窗口结束后的尾调用。',
      '',
      block('typescript', THROTTLE_CODE),
      '',
      '### 和防抖的区别',
      '- **防抖**：等到安静下来再执行，适合「最终结果」类场景（搜索联想、表单校验）。',
      '- **节流**：按固定频率执行，适合「过程反馈」类场景（滚动进度、拖拽位置）。',
    ].join('\n'),
  },
  'react-fetch': {
    label: 'React 数据请求',
    reply: () => [
      '### 推荐做法',
      '在 `useEffect` 中发起请求，并用 `AbortController` 在依赖变化或组件卸载时取消上一次请求，避免竞态条件（旧请求覆盖新结果）和内存泄漏。',
      '',
      block('tsx', REACT_FETCH_CODE),
      '',
      '### 关键点',
      '- `AbortController` 的 `signal` 传给 `fetch`，清理函数里调用 `abort()`。',
      '- 主动取消会抛出 `AbortError`，需要忽略它，避免把取消当成错误展示。',
      '- 生产项目可以进一步使用 TanStack Query / SWR，内置缓存、重试与去重。',
    ].join('\n'),
  },
  sql: {
    label: 'SQL 查询',
    reply: (text) => [
      '### 示例：统计最近 7 天每日新增用户',
      '下面以 SQLite / PostgreSQL 通用写法为例，先用 CTE 取每个用户的首次创建时间，再按日期聚合。',
      '',
      block('sql', SQL_CODE),
      '',
      '### 说明',
      '- 如果原始表里每个用户只有一条注册记录，可以直接 `GROUP BY DATE(created_at)`，不需要 CTE。',
      '- 建议在 `(event_name, created_at)` 上建立联合索引，避免全表扫描。',
      '- MySQL 中把 `DATE(\'now\', \'-6 days\')` 换成 `CURDATE() - INTERVAL 6 DAY` 即可' +
        (stripForMatching(text).includes('mysql') ? '（你提到的 MySQL 写法也已在说明中给出）。' : '。'),
    ].join('\n'),
  },
  python: {
    label: 'Python 示例',
    reply: (text) => {
      const lower = stripForMatching(text);
      if (/排序|快排|sort/.test(lower)) {
        return [
          '### 示例：Python 快速排序',
          '下面用分治思路实现快速排序，返回新列表、不修改原数组。',
          '',
          block('python', PYTHON_SORT_CODE),
          '',
          '### 说明',
          '- 平均时间复杂度 `O(n log n)`，最坏情况 `O(n²)`；实际项目优先用内置的 `sorted()`（Timsort，稳定排序）。',
          '- 列表推导式让分区逻辑更直观，但会额外占用内存。',
        ].join('\n');
      }
      if (/爬虫|requests|请求|http/.test(lower)) {
        return [
          '### 示例：用 requests 请求 JSON 接口',
          '给请求加上超时和状态码检查，是写健壮爬虫/接口客户端的第一步。',
          '',
          block('python', PYTHON_REQUESTS_CODE),
          '',
          '### 说明',
          '- 记得设置 `timeout`，避免请求永久挂起。',
          '- 调用 `raise_for_status()` 让 4xx/5xx 直接抛出异常，便于统一重试。',
        ].join('\n');
      }
      return [
        '### 示例：按字段分组',
        '下面用 `defaultdict` 把字典列表按指定字段分组，并补充了类型标注，方便在编辑器中获得补全。',
        '',
        block('python', PYTHON_GROUP_CODE),
        '',
        '### 说明',
        '- 使用 `groups[str(item[key])]` 可以避免键类型不一致。',
        '- 需要保持原始顺序时，普通 `dict` + `setdefault` 也可以达到同样效果。',
      ].join('\n');
    },
  },
  regex: {
    label: '正则表达式',
    reply: () => [
      '### 示例：邮箱校验与版本号提取',
      '下面的正则都使用 JavaScript 语法，并避免灾难性回溯：字符类里用 `[^\\s@]` 限制范围，提取时用全局匹配配合 `matchAll`。',
      '',
      block('typescript', REGEX_CODE),
      '',
      '### 提醒',
      '- 邮箱格式的最终校验应交给后端或邮件验证，前端正则只做基础格式提示。',
      '- 带 `g` 标志的正则在复用 `test()` 时会受 `lastIndex` 影响，建议每次新建或先重置 `lastIndex = 0`。',
    ].join('\n'),
  },
  git: {
    label: 'Git 常用操作',
    reply: () => [
      '### 常用命令速查',
      '下面覆盖了撤销提交、撤出暂存区、创建功能分支以及同步主干等高频操作。',
      '',
      block('bash', GIT_CODE),
      '',
      '### 注意',
      '- `git reset --soft HEAD~1` 只撤销提交，改动仍在工作区；不要对已推送的共享分支使用 `reset`。',
      '- 已推送到远端的提交需要撤销时，优先使用 `git revert <commit>` 生成反向提交。',
    ].join('\n'),
  },
  css: {
    label: 'CSS 布局',
    reply: () => [
      '### 常用布局片段',
      '下面三个片段分别覆盖居中、自适应网格和流式字号，可以直接复制到项目中使用。',
      '',
      block('css', CSS_CODE),
      '',
      '### 提示',
      '- `minmax(240px, 1fr)` 配合 `auto-fit` 可以在窄屏自动降为单列，无需额外媒体查询。',
      '- `clamp()` 让标题在手机和桌面之间平滑缩放。',
    ].join('\n'),
  },
  express: {
    label: 'Node.js / Express 接口',
    reply: () => [
      '### 示例：最小可用的 Express REST 接口',
      '包含 JSON 解析、入参校验、统一错误处理，并绑定到 `127.0.0.1` 避免暴露到局域网。',
      '',
      block('typescript', EXPRESS_CODE),
      '',
      '### 建议',
      '- 把 `db` 操作替换成你的真实数据层，并在路由里使用 `try/catch` 或异步错误中间件。',
      '- 对外提供写接口时记得加鉴权与请求体大小限制。',
    ].join('\n'),
  },
  'js-array': {
    label: 'JavaScript 数组处理',
    reply: () => [
      '### 常用数组操作',
      '去重、分组、排序是日常开发里最高频的三个数组操作，下面给出不修改原数组的写法。',
      '',
      block('javascript', ARRAY_CODE),
      '',
      '### 说明',
      '- `new Map(...)` 去重会保留最后一次出现的对象；按某个字段去重时把 `user.id` 换成对应字段即可。',
      '- 旧环境不支持 `Object.groupBy` 时，可以用 `reduce` 手动分组。',
    ].join('\n'),
  },
  promise: {
    label: 'Promise 与异步并发',
    reply: () => [
      '### 示例：限制并发的异步任务池',
      '直接 `Promise.all` 发起上百个请求可能打满连接或触发限流。下面的 `mapWithConcurrency` 可以限制同时进行的任务数，并保持结果顺序。',
      '',
      block('typescript', PROMISE_CODE),
      '',
      '### 补充',
      '- 如果某个任务失败不影响其他任务，把 `await worker(...)` 换成 `Promise.allSettled` 收集结果。',
      '- `Promise.all` 会在第一个 reject 时整体失败；`Promise.allSettled` 永远等到全部结束。',
    ].join('\n'),
  },
  'event-loop': {
    label: 'JavaScript 事件循环',
    reply: () => [
      '### 一句话理解',
      'JavaScript 是单线程的：同步代码先执行完，然后清空所有**微任务**（Promise.then、queueMicrotask、MutationObserver），再取一个**宏任务**（setTimeout、I/O、UI 事件），如此循环。',
      '',
      block('javascript', EVENT_LOOP_CODE),
      '',
      '### 关键规则',
      '- 每个宏任务执行完后，都会把微任务队列清空，再进入下一个宏任务。',
      '- 因此 `setTimeout(fn, 0)` 不会立即执行，至少要等当前同步代码和微任务结束。',
      '- 不要在微任务里无限递归，否则会阻塞渲染和宏任务。',
    ].join('\n'),
  },
  algorithm: {
    label: '算法题',
    reply: (text) => {
      const lower = stripForMatching(text);
      if (/两数之和|two\s*sum/.test(lower)) {
        return [
          '### 思路：哈希表一次遍历',
          '遍历数组时，用 `Map` 记录「数值 → 下标」，对每个元素检查 `target - nums[i]` 是否已经出现。',
          '',
          block('typescript', TWO_SUM_CODE),
          '',
          '### 复杂度',
          '- 时间复杂度 `O(n)`，空间复杂度 `O(n)`。',
        ].join('\n');
      }
      return [
        '### 示例：二分查找边界（lowerBound）',
        '`lowerBound` 返回有序数组中第一个大于等于 `target` 的下标，是二分查找最通用的模板，稍加修改就能解决插入位置、区间计数等问题。',
        '',
        block('typescript', ALGORITHM_CODE),
        '',
        '### 复杂度',
        '- 时间复杂度 `O(log n)`，空间复杂度 `O(1)`。',
        '- 注意中点写成 `lo + ((hi - lo) >> 1)`，避免 `lo + hi` 溢出。',
      ].join('\n');
    },
  },
  docker: {
    label: 'Docker 镜像构建',
    reply: () => [
      '### 示例：Node.js 多阶段 Dockerfile',
      '构建阶段安装全部依赖并编译，运行阶段只保留生产依赖和构建产物，镜像更小、攻击面更低。',
      '',
      block('dockerfile', DOCKER_CODE),
      '',
      '### 提示',
      '- 复制 `package*.json` 后再 `npm ci`，可以充分利用 Docker 层缓存。',
      '- 配合 `.dockerignore` 排除 `node_modules`、`.git` 和本地数据库文件。',
    ].join('\n'),
  },
  typescript: {
    label: 'TypeScript 类型设计',
    reply: () => [
      '### 示例：用可辨识联合处理结果类型',
      '与其到处 `try/catch` 或返回 `T | null`，不如定义一个带 `ok` 判别字段的 `Result` 类型，让调用方在类型层面被强制处理失败分支。',
      '',
      block('typescript', TS_CODE),
      '',
      '### 要点',
      '- 可辨识联合（discriminated union）配合 `strictNullChecks` 可以在 `if (result.ok)` 分支自动收窄类型。',
      '- 泛型参数 `T` 由调用方指定，`E` 默认是 `Error`，需要时可以替换成业务错误码。',
    ].join('\n'),
  },
  test: {
    label: '单元测试',
    reply: () => [
      '### 示例：用 Vitest 测试防抖函数',
      '使用 `vi.useFakeTimers()` 控制时间，验证等待期间不执行、计时结束后只执行最后一次调用。',
      '',
      block('typescript', TEST_CODE),
      '',
      '### 建议',
      '- 测试里始终成对调用 `vi.useFakeTimers()` 和 `vi.useRealTimers()`，避免影响其他用例。',
      '- 除了正常路径，再补一个「连续触发」和「取消」的用例。',
    ].join('\n'),
  },
};

function detectTopic(text: string): Topic | null {
  const lower = stripForMatching(text);
  if (/防抖|\bdebounce\b/.test(lower)) return 'debounce';
  if (/节流|\bthrottle\b/.test(lower)) return 'throttle';
  if (/事件循环|event\s*loop/.test(lower)) return 'event-loop';
  if (/react|useeffect|usestate|自定义\s*hook|组件/.test(lower)) return 'react-fetch';
  if (/sql|数据库|select\s|group\s+by|join\s|索引|mysql|sqlite|postgres/.test(lower)) return 'sql';
  if (/python|pandas|django|flask/.test(lower)) return 'python';
  if (/正则|regex/.test(lower)) return 'regex';
  if (/\bgit\b|rebase|merge|分支|commit/.test(lower)) return 'git';
  if (/css|flex|grid|居中|布局|样式|tailwind/.test(lower)) return 'css';
  if (/express|node\.?js|后端接口|rest\s*api|中间件/.test(lower)) return 'express';
  if (/二分|算法|时间复杂度|两数之和|two\s*sum|快排|排序/.test(lower)) return 'algorithm';
  if (/数组|去重|groupby|group\s*by/.test(lower)) return 'js-array';
  if (/promise|async|await|异步|并发/.test(lower)) return 'promise';
  if (/docker|容器|dockerfile/.test(lower)) return 'docker';
  if (/typescript|\bts\b|泛型|类型体操|interface/.test(lower)) return 'typescript';
  if (/单元测试|vitest|jest|写测试|测试用例/.test(lower)) return 'test';
  if (/报错|异常|bug|不生效|失败|崩溃|error/i.test(lower)) return 'debug';
  return null;
}

function detectStrongTopic(text: string): Exclude<Topic, 'general' | 'debug'> | null {
  const topic = detectTopic(text);
  if (!topic || topic === 'general' || topic === 'debug') return null;
  return topic;
}

function debugReply(): string {
  return [
    '### 排查思路',
    '没有看到完整报错和代码前，我先给你一套通用的定位流程，通常能覆盖 80% 的问题：',
    '',
    '1. **读完整报错**：关注错误类型、文件名行号，以及调用栈里第一处属于业务代码的位置。',
    '2. **最小复现**：把输入和调用链缩到最短，确认问题是数据、逻辑还是环境导致。',
    '3. **检查边界**：空值、`undefined`、异步时序、类型转换、依赖版本都是高频原因。',
    '4. **加日志/断点**：在关键分支输出实际值，对比预期。',
    '',
    block('typescript', DEBUG_CODE),
    '',
    '### 我还需要什么',
    '把完整报错信息、相关代码片段和运行环境（Node 版本 / 浏览器）发给我，我可以进一步给出具体修复方案。',
  ].join('\n');
}

function followUpReply(topic: Exclude<Topic, 'general' | 'debug'>, text: string): string {
  const template = TOPIC_TEMPLATES[topic];
  const lower = stripForMatching(text);

  if (topic === 'debounce' && /取消|cancel|flush|立即/.test(lower)) {
    return [
      '### 加上取消与立即执行',
      '给防抖函数增加 `cancel()` 和 `flush()`：前者丢弃等待中的调用，后者立刻执行最后一次待执行的回调。',
      '',
      block('typescript', DEBOUNCE_CANCEL_CODE),
      '',
      '### 行为说明',
      '- `cancel()`：清除定时器并丢弃暂存的参数，常见于组件卸载或输入被清空的场景。',
      '- `flush()`：如果当前有等待中的调用，立即执行它，适合「输入后立刻点搜索」的交互。',
    ].join('\n');
  }

  if (topic === 'debounce') {
    return [
      '### 再解释一下防抖的核心',
      '上面的实现依赖三个关键点：',
      '',
      '- **闭包保存状态**：`timer` 存在闭包作用域里，同一份防抖函数的所有调用共享同一个定时器。',
      '- **清除旧定时器**：每次触发先 `clearTimeout(timer)`，所以只有最后一次调用会真正执行。',
      '- **保留 this 与参数**：返回的是普通 `function` 而不是箭头函数，并通过 `fn.apply(this, args)` 转发，方法调用时 `this` 不会丢失。',
      '',
      block('typescript', `const debounced = debounce(function (this: { name: string }, value: string) {\n  console.log(this.name, value);\n}, 300);\n\nconst input = { name: 'search', run: debounced };\ninput.run('react'); // 300ms 后输出：search react`),
      '',
      '如果你愿意，我可以继续帮你加 `cancel()` / `flush()`，或者改成 React Hook 版本。',
    ].join('\n');
  }

  const extras: Record<string, string> = {
    throttle: '节流的核心是记录上一次执行时间 `last`：距离上次执行不足 `interval` 时，用定时器把最后一次调用延后补上，从而兼顾首调用与尾调用。',
    'react-fetch': '请求 Hook 的关键在 `useEffect` 的清理函数：依赖变化时调用 `controller.abort()`，旧请求被取消后就不会覆盖新数据，也不会在组件卸载后调用 `setState`。',
    sql: 'SQL 的性能关键在索引与过滤条件：尽量让 `WHERE` 命中联合索引的最左前缀，并只 `SELECT` 需要的列；统计类查询在数据量大时可以改为预聚合表。',
    python: 'Python 示例里用到了类型标注和 `defaultdict`：类型标注不会影响运行，但能让编辑器准确推断；`defaultdict(list)` 在访问不存在的键时会自动创建空列表，省去手写初始化。',
    regex: '正则里 `^` / `$` 表示整串边界，`[^\\s@]` 表示排除空白和 @ 的字符类；`matchAll` 需要带 `g` 标志，并返回迭代器，用 `Array.from` 转成数组最方便。',
    git: '日常同步推荐 `git fetch` + `git merge`，不改写已有提交历史；只有本地尚未推送的提交才适合用 `reset` 调整。',
    css: 'CSS 布局优先用 Flex 处理一维排列、Grid 处理二维网格；`auto-fit` + `minmax` 能自动换行，通常比写多个媒体查询更简洁。',
    express: 'Express 接口要把「参数校验 → 业务逻辑 → 响应」分开：校验失败立即返回 400，异步错误交给统一错误中间件处理。',
    'js-array': '数组方法优先选择不改变原数组的写法（`map` / `filter` / `toSorted` / 展开运算符），可以减少共享状态带来的隐蔽 bug。',
    promise: '控制并发时，`while` 循环里用共享的 `next` 指针领取任务，每个 runner 完成一个再领下一个，因此不会超过 `limit` 个同时进行。',
    'event-loop': '记住执行顺序：同步代码 → 清空微任务队列 → 取一个宏任务 → 再清空微任务队列。Promise 回调属于微任务，`setTimeout` 属于宏任务。',
    algorithm: '二分查找的难点在边界：统一使用左闭右开区间 `[lo, hi)`，循环条件 `lo < hi`，根据判定收缩区间，最后 `lo` 就是答案。',
    docker: '多阶段构建让编译工具链只存在于构建阶段，运行镜像只包含 `dist` 和生产依赖；配合 `.dockerignore` 还能避免把本地文件打进构建上下文。',
    typescript: '可辨识联合的精髓是每个分支都有一个字面量类型的公共字段（这里是 `ok`），TypeScript 据此在分支里自动收窄其余字段的类型。',
    test: '测试防抖函数时不要用真实的 `setTimeout` 等待，使用假定时器让测试瞬间完成且结果稳定。',
  };

  return [
    `### 关于「${template.label}」的补充说明`,
    extras[topic] ?? '可以结合上面的示例，从输入、状态变化和输出三个角度逐步验证每一步是否符合预期。',
    '',
    '如果你想在这个基础上继续改，可以直接告诉我目标，例如「加取消功能」「改成 React Hook」「加上错误处理」或「补一条单元测试」。',
  ].join('\n');
}

function previousTopic(history: ChatMessage[]): Exclude<Topic, 'general' | 'debug'> | null {
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const message = history[i];
    if (message.role !== 'user') continue;
    const topic = detectStrongTopic(message.content);
    if (topic) return topic;
  }
  return null;
}

function greetingReply(): string {
  return [
    '你好，我是**码光 AI 编程助手** 👋 我可以帮你写代码、解释报错、优化实现或设计接口。',
    '',
    '当前运行在**本地 Mock 模式**，不需要任何 API Key 也能演示完整的多轮对话。你可以试试：',
    '',
    '- 「用 TypeScript 写一个防抖函数」',
    '- 「React 里如何优雅地请求接口？」',
    '- 「写一条 SQL 统计每日新增用户」',
    '- 「解释一下 JavaScript 事件循环」',
  ].join('\n');
}

function capabilitiesReply(): string {
  return [
    '### 我能做什么',
    '- **写代码**：TypeScript / JavaScript / React / Python / SQL / CSS / Docker 等常见片段。',
    '- **讲原理**：防抖节流、事件循环、异步并发、类型设计等。',
    '- **查问题**：根据报错信息和代码给出排查步骤。',
    '',
    '### 当前运行模式',
    '默认使用本地 Mock 规则引擎，零配置即可体验；在 `.env` 中设置 `LLM_PROVIDER=openai`、`OPENAI_API_KEY` 后，可切换到任意 OpenAI 兼容接口。',
    '',
    block('bash', '# 可选：切换到真实大模型（任意 OpenAI 兼容接口）\nLLM_PROVIDER=openai\nOPENAI_API_KEY=sk-your-key\nOPENAI_BASE_URL=https://api.openai.com/v1\nOPENAI_MODEL=gpt-4o-mini'),
  ].join('\n');
}

function generalReply(text: string): string {
  const excerpt = excerptOf(text);
  const code = `export interface TaskOptions {
  retries?: number;
  baseDelayMs?: number;
}

export async function runTask<T>(task: () => Promise<T>, options: TaskOptions = {}): Promise<T> {
  const retries = options.retries ?? 2;
  const baseDelayMs = options.baseDelayMs ?? 200;
  let lastError: unknown;

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      return await task();
    } catch (error) {
      lastError = error;
      if (attempt < retries) {
        await new Promise((resolve) => setTimeout(resolve, baseDelayMs * (attempt + 1)));
      }
    }
  }

  throw lastError;
}`;
  return [
    `我目前运行在**本地 Mock 模式**，还没有针对「${excerpt}」的专用模板，但可以先给你一个可直接改造的 TypeScript 骨架：`,
    '',
    block('typescript', code),
    '',
    '### 建议的下一步',
    '- 把需求拆成输入、处理、输出三部分，先写最小可运行版本，再补边界情况与测试。',
    '- 也可以换一个更具体的问法，例如「用 TypeScript 写一个带重试的请求函数」或「用 Python 对字典列表排序」。',
    '- 如果需要针对任意问题的完整回答，可以在 `.env` 中配置 `LLM_PROVIDER=openai` 与 `OPENAI_API_KEY`，接入任意 OpenAI 兼容接口。',
  ].join('\n');
}

export function generateMockReply(messages: ChatMessage[]): string {
  const lastUserIndex = messages.map((m) => m.role).lastIndexOf('user');
  if (lastUserIndex < 0) return greetingReply();
  const text = messages[lastUserIndex].content.trim();
  if (!/[\u3400-\u9fff]/.test(text)) {
    return generateEnglishMockReply(messages);
  }
  const history = messages.slice(0, lastUserIndex);
  const lower = stripForMatching(text);

  if (/^(你好|您好|hi|hello|hey|嗨|哈喽)[!！。.~\s]*$/i.test(text)) {
    return greetingReply();
  }
  if (/你能做什么|你会什么|有什么功能|怎么使用|使用说明|你是谁/.test(lower)) {
    return capabilitiesReply();
  }

  const topic = detectTopic(text);
  if (topic && topic !== 'general' && topic !== 'debug') {
    return TOPIC_TEMPLATES[topic].reply(text);
  }
  if (topic === 'debug') {
    const previous = previousTopic(history);
    const followUp = /继续|详细|解释|为什么|怎么用|优化|再加|加上|取消|举例|看不懂|能再|再写/.test(lower);
    if (previous && followUp) return followUpReply(previous, text);
    return debugReply();
  }

  const previous = previousTopic(history);
  const followUp = /继续|详细|解释|为什么|怎么用|优化|改进|再加|加上|加个|取消|扩展|还有|然后|举例|看不懂|能再|再写|改一下|调整|展开|深入/.test(lower);
  if (previous && followUp) {
    return followUpReply(previous, text);
  }

  return generalReply(text);
}

export class MockLLMProvider implements LLMProvider {
  readonly name = 'mock';
  readonly model: string;

  constructor(model = 'codeglow-mock-rules-v1') {
    this.model = model;
  }

  async complete(messages: ChatMessage[]): Promise<string> {
    return generateMockReply(messages);
  }
}

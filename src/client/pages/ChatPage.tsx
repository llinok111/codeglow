import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { AdSlot } from '../components/AdSlot.js';
import { ConsentBanner } from '../components/ConsentBanner.js';
import { ThemeSwitch } from '../components/ThemeSwitch.js';
import {
  IconAlert,
  IconArrowUpRight,
  IconChart,
  IconCheck,
  IconCode,
  IconCopy,
  IconLayers,
  IconMegaphone,
  IconMenu,
  IconPanelLeft,
  IconPlus,
  IconRegenerate,
  IconSend,
  IconSettings,
  IconSparkles,
  IconTrash,
  LogoMark,
} from '../components/Icons.js';
import { copyToClipboard, Markdown } from '../components/Markdown.js';
import { api, ApiError } from '../lib/api.js';
import { buildChatPayload, retryHistory, truncateChars } from '../lib/chat.js';
import { mergeChatSessions, sessionIndex, sessionsDiffer } from '../lib/chatSessions.js';
import { formatShortDate } from '../lib/format.js';
import { LanguageSwitch, useI18n } from '../lib/i18n.js';
import { usePrivacy } from '../lib/privacy.js';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: number;
}

interface ChatSession {
  id: string;
  title: string;
  messages: ChatMessage[];
  createdAt: number;
  updatedAt: number;
}

const SESSIONS_KEY = 'cg_chat_sessions_v1';
const CURRENT_KEY = 'cg_chat_current_v1';
const SIDEBAR_COLLAPSED_KEY = 'cg_sidebar_collapsed_v1';

function newId(): string {
  return typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `id-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function parseSessions(raw: string | null): ChatSession[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is ChatSession => {
        if (typeof item !== 'object' || item === null) return false;
        const s = item as Partial<ChatSession>;
        return (
          typeof s.id === 'string' &&
          typeof s.title === 'string' &&
          Array.isArray(s.messages) &&
          typeof s.createdAt === 'number' &&
          typeof s.updatedAt === 'number' &&
          s.messages.every(
            (m) =>
              typeof m === 'object' &&
              m !== null &&
              typeof m.id === 'string' &&
              (m.role === 'user' || m.role === 'assistant') &&
              typeof m.content === 'string',
          )
        );
      })
      .slice(0, 60);
  } catch {
    return [];
  }
}

function loadSessions(): ChatSession[] {
  try {
    return parseSessions(window.localStorage.getItem(SESSIONS_KEY));
  } catch {
    return [];
  }
}

function writeSessions(sessions: ChatSession[]): void {
  try {
    window.localStorage.setItem(SESSIONS_KEY, JSON.stringify(sessions.slice(0, 60)));
  } catch {
    // ignore quota / privacy-mode errors; chat still works in memory
  }
}

function loadCurrentId(): string | null {
  try {
    return window.localStorage.getItem(CURRENT_KEY);
  } catch {
    return null;
  }
}

function loadSidebarCollapsed(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1';
  } catch {
    return false;
  }
}

function makeTitle(text: string, fallback: string): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  return cleaned ? truncateChars(cleaned, 22) : fallback;
}

function previewOf(content: string | undefined, emptyLabel: string, codeLabel: string): string {
  if (!content) return emptyLabel;
  const cleaned = content
    .replace(/```[\s\S]*?```/g, ` ${codeLabel} `)
    .replace(/[#*`>_~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned ? truncateChars(cleaned, 34) : emptyLabel;
}

function chatErrorMessage(err: unknown, t: (en: string, zh: string) => string): string {
  if (err instanceof ApiError) {
    if (err.code === 'NETWORK_ERROR') {
      return t('Network error. Please check your connection and try again.', '网络异常，请检查网络连接后重试。');
    }
    if (err.code === 'RATE_LIMITED') {
      return t('Too many requests. Please wait a moment and try again.', '请求过于频繁，请稍等片刻再试。');
    }
    if (err.code === 'LLM_ERROR') {
      return t('The model service is unavailable right now. Please try again.', '模型服务暂时不可用，请稍后重试。');
    }
    return err.message;
  }
  return t('Sending failed. Please try again.', '发送失败，请稍后重试。');
}

function formatTime(timestamp: number): string {
  const date = new Date(timestamp);
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function recentUserMessages(messages: ChatMessage[]): string[] {
  return messages
    .filter((message) => message.role === 'user')
    .slice(-3)
    .map((message) => message.content);
}

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

type HistoryGroupKey = 'today' | 'yesterday' | 'week' | 'earlier';

function groupHistory(sessions: ChatSession[]): Array<{ key: HistoryGroupKey; items: ChatSession[] }> {
  const today = startOfDay(new Date());
  const yesterday = today - 24 * 60 * 60 * 1000;
  const weekAgo = today - 7 * 24 * 60 * 60 * 1000;
  const groups: Record<HistoryGroupKey, ChatSession[]> = { today: [], yesterday: [], week: [], earlier: [] };
  for (const session of sessions) {
    if (session.updatedAt >= today) groups.today.push(session);
    else if (session.updatedAt >= yesterday) groups.yesterday.push(session);
    else if (session.updatedAt >= weekAgo) groups.week.push(session);
    else groups.earlier.push(session);
  }
  return (['today', 'yesterday', 'week', 'earlier'] as HistoryGroupKey[])
    .filter((key) => groups[key].length > 0)
    .map((key) => ({ key, items: groups[key] }));
}

export function ChatPage() {
  const { t, lang } = useI18n();
  const { effectivePersonalization, syncContext } = usePrivacy();
  const [sessions, setSessions] = useState<ChatSession[]>(() => loadSessions());
  const [currentId, setCurrentId] = useState<string | null>(() => loadCurrentId());
  const [input, setInput] = useState('');
  const [loadingIds, setLoadingIds] = useState<string[]>([]);
  const [error, setError] = useState<{ sessionId: string; message: string } | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => loadSidebarCollapsed());
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [llmInfo, setLlmInfo] = useState<{ provider: string; model: string } | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const sidebarRef = useRef<HTMLElement | null>(null);
  const menuBtnRef = useRef<HTMLButtonElement | null>(null);
  const confirmTimerRef = useRef<number | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const syncedKeys = useRef<Set<string>>(new Set());
  const sessionsRef = useRef(sessions);
  sessionsRef.current = sessions;
  const knownSessionsRef = useRef<Record<string, number> | null>(null);
  if (knownSessionsRef.current === null) knownSessionsRef.current = sessionIndex(sessions);

  const currentSession = useMemo(
    () => sessions.find((session) => session.id === currentId) ?? null,
    [sessions, currentId],
  );
  const activeId = currentSession?.id ?? null;
  const messages = currentSession?.messages ?? [];
  const currentLoading = activeId !== null && loadingIds.includes(activeId);
  const currentError = error && error.sessionId === activeId ? error.message : null;
  const history = useMemo(() => [...sessions].sort((a, b) => b.updatedAt - a.updatedAt), [sessions]);
  const historyGroups = useMemo(() => groupHistory(history), [history]);

  const suggestions = useMemo(
    () =>
      lang === 'zh'
        ? [
            {
              icon: <IconCode size={18} />,
              title: '写一个防抖函数',
              desc: '用 TypeScript 写一个防抖函数',
              prompt: '用 TypeScript 写一个防抖函数',
            },
            {
              icon: <IconLayers size={18} />,
              title: 'React 请求数据',
              desc: 'React 里如何优雅地请求接口？',
              prompt: 'React 里如何优雅地请求接口？',
            },
            {
              icon: <IconChart size={18} />,
              title: 'SQL 统计新增用户',
              desc: '写一条 SQL 统计每日新增用户',
              prompt: '写一条 SQL 统计每日新增用户',
            },
            {
              icon: <IconSparkles size={18} />,
              title: '理解事件循环',
              desc: '解释一下 JavaScript 事件循环',
              prompt: '解释一下 JavaScript 事件循环',
            },
          ]
        : [
            {
              icon: <IconCode size={18} />,
              title: 'Write a debounce function',
              desc: 'TypeScript utility with clearTimeout',
              prompt: 'Write a debounce function in TypeScript',
            },
            {
              icon: <IconLayers size={18} />,
              title: 'Fetch data in React',
              desc: 'Clean useEffect + AbortController pattern',
              prompt: 'How do I fetch data in React cleanly?',
            },
            {
              icon: <IconChart size={18} />,
              title: 'SQL: daily new users',
              desc: 'Write a SQL query for daily signups',
              prompt: 'Write a SQL query to count daily new users',
            },
            {
              icon: <IconSparkles size={18} />,
              title: 'Understand the event loop',
              desc: 'Macrotasks, microtasks, and ordering',
              prompt: 'Explain the JavaScript event loop',
            },
          ],
    [lang],
  );

  useEffect(() => {
    // Merge with what other tabs persisted before writing, so two open tabs never overwrite
    // each other's conversations while deletions still propagate.
    let raw: string | null;
    try {
      raw = window.localStorage.getItem(SESSIONS_KEY);
    } catch {
      return;
    }
    const stored = parseSessions(raw);
    const known = raw === null ? {} : knownSessionsRef.current ?? {};
    const { merged } = mergeChatSessions(sessions, stored, known);
    const capped = merged.slice(0, 60);
    knownSessionsRef.current = sessionIndex(capped);
    const json = JSON.stringify(capped);
    if (raw !== json) writeSessions(capped);
    if (sessionsDiffer(sessions, capped)) setSessions(capped);
  }, [sessions]);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== SESSIONS_KEY || event.newValue === null) return;
      const remote = parseSessions(event.newValue);
      const current = sessionsRef.current;
      const { merged } = mergeChatSessions(current, remote, knownSessionsRef.current ?? {});
      const capped = merged.slice(0, 60);
      knownSessionsRef.current = sessionIndex(capped);
      if (sessionsDiffer(current, capped)) setSessions(capped);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, sidebarCollapsed ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  }, [sidebarCollapsed]);

  useEffect(() => {
    try {
      if (currentId && sessions.some((session) => session.id === currentId)) {
        window.localStorage.setItem(CURRENT_KEY, currentId);
      } else {
        window.localStorage.removeItem(CURRENT_KEY);
      }
    } catch {
      // ignore storage errors
    }
  }, [currentId, sessions]);

  useEffect(() => {
    const baseTitle = t('CodeGlow — AI Coding Assistant', 'CodeGlow · AI 编程助手');
    document.title = currentSession ? `${currentSession.title} · CodeGlow` : baseTitle;
    return () => {
      document.title = baseTitle;
    };
  }, [currentSession, t]);

  useEffect(() => {
    api<{ llm: { provider: string; model: string } }>('/api/health')
      .then((data) => setLlmInfo(data.llm))
      .catch(() => {
        // keep default label
      });
  }, []);

  useEffect(() => {
    if (window.innerWidth > 960) textareaRef.current?.focus();
    return () => {
      if (confirmTimerRef.current !== null) window.clearTimeout(confirmTimerRef.current);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const element = textareaRef.current;
    if (!element) return;
    element.style.height = 'auto';
    element.style.height = `${Math.min(element.scrollHeight, 168)}px`;
  }, [input]);

  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    if (messages.length === 0) {
      element.scrollTo({ top: 0 });
      return;
    }
    element.scrollTo({ top: element.scrollHeight, behavior: 'smooth' });
  }, [messages.length, currentLoading, currentError, activeId]);

  useEffect(() => {
    if (!sidebarOpen) return;
    const sidebar = sidebarRef.current;
    if (!sidebar) return;
    const getFocusable = () =>
      Array.from(
        sidebar.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => el.offsetParent !== null);
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setSidebarOpen(false);
        return;
      }
      if (event.key !== 'Tab') return;
      const items = getFocusable();
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (event.shiftKey) {
        if (!active || active === first || !sidebar.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (!active || active === last || !sidebar.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    const timer = window.setTimeout(() => {
      const closeButton = sidebar.querySelector<HTMLElement>('.sidebar-mobile-close');
      (closeButton ?? getFocusable()[0])?.focus();
    }, 0);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      window.clearTimeout(timer);
      const menuButton = menuBtnRef.current;
      if (menuButton && document.body.contains(menuButton) && window.innerWidth <= 960) {
        menuButton.focus();
      }
    };
  }, [sidebarOpen]);

  const syncTopicsIfOptedIn = useCallback(
    (sessionId: string, sessionMessages: ChatMessage[]) => {
      if (!effectivePersonalization) return;
      const userMessages = sessionMessages.filter((message) => message.role === 'user');
      if (userMessages.length === 0) return;
      const lastUser = userMessages[userMessages.length - 1];
      // Dedupe by the latest user turn (not by total message count) so the assistant reply
      // and mount/opt-in effects never upload the same turn twice.
      const key = `${sessionId}:${userMessages.length}:${lastUser.id}`;
      if (syncedKeys.current.has(key)) return;
      syncedKeys.current.add(key);
      void syncContext(recentUserMessages(sessionMessages));
    },
    [effectivePersonalization, syncContext],
  );

  // If the visitor opts in while a conversation already exists, extract topics from the recent messages.
  // Skip while a reply is in flight: requestReply uploads the turn once the assistant has answered.
  useEffect(() => {
    if (!effectivePersonalization || !currentSession || currentLoading) return;
    if (currentSession.messages.length === 0) return;
    syncTopicsIfOptedIn(currentSession.id, currentSession.messages);
  }, [effectivePersonalization, currentSession, currentLoading, syncTopicsIfOptedIn]);

  const requestReply = useCallback(
    async (sessionId: string, historyMessages: ChatMessage[]) => {
      setLoadingIds((prev) => (prev.includes(sessionId) ? prev : [...prev, sessionId]));
      setError((prev) => (prev && prev.sessionId === sessionId ? null : prev));
      try {
        const payload = buildChatPayload(historyMessages);
        const res = await api<{ reply: string; provider: string; model: string }>('/api/chat', {
          method: 'POST',
          body: { messages: payload },
        });
        const assistantMessage: ChatMessage = {
          id: newId(),
          role: 'assistant',
          content: res.reply,
          createdAt: Date.now(),
        };
        const nextMessages = [...historyMessages, assistantMessage];
        setSessions((prev) =>
          prev.map((session) =>
            session.id === sessionId
              ? {
                  ...session,
                  messages: nextMessages,
                  updatedAt: Date.now(),
                }
              : session,
          ),
        );
        if (res.provider === 'openai') setLlmInfo({ provider: res.provider, model: res.model });
        // Only after an assistant reply, and only when the visitor explicitly opted in,
        // send the last up to 3 user messages for server-side topic extraction (never stored raw).
        syncTopicsIfOptedIn(sessionId, nextMessages);
      } catch (err) {
        setError({ sessionId, message: chatErrorMessage(err, t) });
      } finally {
        setLoadingIds((prev) => prev.filter((id) => id !== sessionId));
      }
    },
    [syncTopicsIfOptedIn, t],
  );

  const sendMessage = useCallback(
    (rawText?: string) => {
      const text = (rawText ?? input).trim();
      if (!text || currentLoading) return;
      const now = Date.now();
      const existing = currentSession;
      const sessionId = existing?.id ?? newId();
      const userMessage: ChatMessage = { id: newId(), role: 'user', content: text, createdAt: now };
      const nextMessages = [...(existing?.messages ?? []), userMessage];
      const title =
        existing && existing.messages.length > 0
          ? existing.title
          : makeTitle(text, t('New chat', '新对话'));
      const nextSession: ChatSession = existing
        ? { ...existing, title, messages: nextMessages, updatedAt: now }
        : { id: sessionId, title, messages: nextMessages, createdAt: now, updatedAt: now };

      setSessions((prev) => {
        const exists = prev.some((session) => session.id === sessionId);
        return exists
          ? prev.map((session) => (session.id === sessionId ? nextSession : session))
          : [nextSession, ...prev];
      });
      setCurrentId(sessionId);
      setInput('');
      setConfirmClear(false);
      void requestReply(sessionId, nextMessages);
    },
    [currentLoading, currentSession, input, requestReply, t],
  );

  const retryLast = useCallback(() => {
    if (!currentSession || currentLoading) return;
    void requestReply(currentSession.id, retryHistory(currentSession.messages));
  }, [currentLoading, currentSession, requestReply]);

  const regenerateLast = useCallback(() => {
    if (!currentSession || currentLoading) return;
    const list = currentSession.messages;
    const last = list[list.length - 1];
    if (!last || last.role !== 'assistant') return;
    void requestReply(currentSession.id, list.slice(0, -1));
  }, [currentLoading, currentSession, requestReply]);

  const handleCopyMessage = useCallback(async (message: ChatMessage) => {
    const ok = await copyToClipboard(message.content);
    if (!ok) return;
    setCopiedId(message.id);
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopiedId(null), 1800);
  }, []);

  const handleNewChat = useCallback(() => {
    setCurrentId(null);
    setError(null);
    setConfirmClear(false);
    setSidebarOpen(false);
    setInput('');
    window.setTimeout(() => {
      if (window.innerWidth > 960) textareaRef.current?.focus();
    }, 30);
  }, []);

  const handleSelectSession = useCallback((id: string) => {
    setCurrentId(id);
    setConfirmClear(false);
    setSidebarOpen(false);
  }, []);

  const handleDeleteSession = useCallback(
    (id: string) => {
      setSessions((prev) => prev.filter((session) => session.id !== id));
      if (currentId === id) {
        setCurrentId(null);
        setError(null);
        setConfirmClear(false);
      }
    },
    [currentId],
  );

  const handleClearClick = useCallback(() => {
    if (!currentSession) return;
    if (!confirmClear) {
      setConfirmClear(true);
      if (confirmTimerRef.current !== null) window.clearTimeout(confirmTimerRef.current);
      confirmTimerRef.current = window.setTimeout(() => setConfirmClear(false), 3200);
      return;
    }
    if (confirmTimerRef.current !== null) window.clearTimeout(confirmTimerRef.current);
    setConfirmClear(false);
    setSessions((prev) => prev.filter((session) => session.id !== currentSession.id));
    setCurrentId(null);
    setError(null);
  }, [confirmClear, currentSession]);

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) {
      event.preventDefault();
      if (!currentLoading) sendMessage();
    }
  };

  const brandTitle = t('CodeGlow', '码光');
  const brandSub = t('AI coding assistant', 'AI 编程助手');
  const providerLabel =
    !llmInfo || llmInfo.provider === 'mock'
      ? t('Local mock', '本地 Mock')
      : `${t('Model', '模型')} · ${llmInfo.model}`;
  const groupLabels: Record<HistoryGroupKey, string> = {
    today: t('Today', '今天'),
    yesterday: t('Yesterday', '昨天'),
    week: t('Previous 7 days', '更早 7 天'),
    earlier: t('Earlier', '更早'),
  };
  const lastMessage = messages[messages.length - 1];

  return (
    <div className={`chat-shell${sidebarCollapsed ? ' is-collapsed' : ''}`}>
      <aside
        ref={sidebarRef}
        className={`sidebar${sidebarOpen ? ' is-open' : ''}`}
        aria-label={t('Conversation sidebar', '会话侧栏')}
        role={sidebarOpen ? 'dialog' : undefined}
        aria-modal={sidebarOpen ? true : undefined}
      >
        <div className="sidebar-head">
          <a className="brand" href="/" aria-label={t('CodeGlow home', '码光首页')}>
            <LogoMark size={30} />
            <span className="brand-text">
              <strong>{brandTitle}</strong>
              <small>{brandSub}</small>
            </span>
          </a>
          <button
            type="button"
            className="sidebar-collapse-btn"
            onClick={() => setSidebarCollapsed((value) => !value)}
            aria-expanded={!sidebarCollapsed}
            aria-label={sidebarCollapsed ? t('Expand sidebar', '展开侧栏') : t('Collapse sidebar', '折叠侧栏')}
            title={sidebarCollapsed ? t('Expand sidebar', '展开侧栏') : t('Collapse sidebar', '折叠侧栏')}
            data-testid="sidebar-collapse"
          >
            <IconPanelLeft size={16} />
          </button>
          <button
            type="button"
            className="sidebar-mobile-close"
            onClick={() => setSidebarOpen(false)}
            aria-label={t('Close sidebar', '关闭侧栏')}
          >
            ×
          </button>
        </div>

        <button type="button" className="new-chat-btn" onClick={handleNewChat} data-testid="new-chat">
          <IconPlus size={16} />
          <span className="new-chat-label">{t('New chat', '新对话')}</span>
        </button>

        <div className="sidebar-section-label">
          <span>{t('History', '会话历史')}</span>
          <span className="sidebar-count">{sessions.length}</span>
        </div>

        <div className="history-list" data-testid="history-list">
          {history.length === 0 ? (
            <div className="history-empty">
              {t(
                'No conversations yet. Your first message is saved on this device.',
                '还没有历史会话。发送第一条消息后会自动保存在本机。',
              )}
            </div>
          ) : (
            historyGroups.map((group) => (
              <div className="history-group" key={group.key}>
                <div className="history-group-label">{groupLabels[group.key]}</div>
                {group.items.map((session) => {
                  const active = session.id === activeId;
                  const last = session.messages[session.messages.length - 1];
                  const initial = Array.from(session.title.trim())[0] ?? '#';
                  return (
                    <div key={session.id} className={`history-item${active ? ' is-active' : ''}`}>
                      <button
                        type="button"
                        className="history-main"
                        onClick={() => handleSelectSession(session.id)}
                        aria-current={active ? 'true' : undefined}
                        title={session.title}
                      >
                        <span className="history-initial" aria-hidden="true">
                          {initial.toUpperCase()}
                        </span>
                        <span className="history-title">{session.title}</span>
                        <span className="history-preview">
                          {previewOf(
                            last?.content,
                            t('Empty conversation', '空会话'),
                            t('[code]', '[代码]'),
                          )}
                        </span>
                        <span className="history-time">
                          {formatShortDate(new Date(session.updatedAt).toISOString(), lang)}
                        </span>
                      </button>
                      <button
                        type="button"
                        className="history-delete"
                        onClick={() => handleDeleteSession(session.id)}
                        aria-label={t(`Delete conversation: ${session.title}`, `删除会话：${session.title}`)}
                        title={t('Delete conversation', '删除会话')}
                      >
                        <IconTrash size={14} />
                      </button>
                    </div>
                  );
                })}
              </div>
            ))
          )}
        </div>

        <div className="sidebar-footer">
          <a className="side-link" href="/advertise" title={t('Advertise with us', '广告合作')}>
            <span className="side-link-icon">
              <IconMegaphone size={16} />
            </span>
            <span className="side-link-text">
              <strong>{t('Advertise with us', '广告合作')}</strong>
              <small>{t('Place your product above the composer', '在输入框上方展示你的产品')}</small>
            </span>
            <IconArrowUpRight size={14} className="side-link-arrow" />
          </a>
          <a className="side-link" href="/admin" title={t('Admin console', '管理后台')}>
            <span className="side-link-icon">
              <IconChart size={16} />
            </span>
            <span className="side-link-text">
              <strong>{t('Admin console', '管理后台')}</strong>
              <small>{t('Review orders · view performance', '审核订单 · 查看投放数据')}</small>
            </span>
            <IconArrowUpRight size={14} className="side-link-arrow" />
          </a>
          <a className="side-link" href="/privacy-settings" title={t('Privacy settings', '隐私设置')}>
            <span className="side-link-icon">
              <IconSettings size={16} />
            </span>
            <span className="side-link-text">
              <strong>{t('Privacy settings', '隐私设置')}</strong>
              <small>{t('Personalized ads & ad data', '个性化广告与广告数据')}</small>
            </span>
            <IconArrowUpRight size={14} className="side-link-arrow" />
          </a>
          <ThemeSwitch />
          <div className="sidebar-note">
            <span className="note-dot" />
            {t('Ads never affect AI answers.', '广告不影响 AI 回答。')}
          </div>
          <div className="sidebar-legal-links">
            <a href="/privacy">{t('Privacy Policy', '隐私政策')}</a>
            <span aria-hidden="true">·</span>
            <a href="/terms">{t('Terms of Service', '服务条款')}</a>
          </div>
        </div>
      </aside>

      {sidebarOpen ? (
        <button
          type="button"
          className="sidebar-overlay"
          onClick={() => setSidebarOpen(false)}
          aria-label={t('Close sidebar overlay', '关闭侧栏遮罩')}
          tabIndex={-1}
        />
      ) : null}

      <main className="chat-main">
        <header className="chat-header">
          <div className="chat-header-left">
            <button
              ref={menuBtnRef}
              type="button"
              className="icon-btn mobile-menu"
              onClick={() => setSidebarOpen(true)}
              aria-label={t('Open conversation sidebar', '打开会话侧栏')}
              aria-expanded={sidebarOpen}
            >
              <IconMenu size={20} />
            </button>
            <div className="chat-title-wrap">
              <div className="chat-title" data-testid="chat-title">
                {currentSession ? currentSession.title : t('New chat', '新对话')}
              </div>
              <div className="chat-subtitle">{t('AI coding assistant', 'AI 编程助手')}</div>
            </div>
          </div>
          <div className="chat-header-actions">
            <span
              className="mode-pill"
              title={t('Current model provider', '当前模型提供方')}
              aria-label={`${t('Current model provider', '当前模型提供方')}: ${providerLabel}`}
            >
              <span className="mode-dot" />
              <span className="mode-label">{providerLabel}</span>
            </span>
            <LanguageSwitch />
            <button
              type="button"
              className={`ghost-btn clear-chat-btn${confirmClear ? ' is-confirming' : ''}`}
              onClick={handleClearClick}
              disabled={!currentSession}
              aria-label={confirmClear ? t('Confirm clear chat', '确认清空对话') : t('Clear chat', '清空对话')}
              title={t('Clear chat', '清空对话')}
              data-testid="clear-chat"
            >
              <IconTrash size={15} className="clear-icon" />
              <span className="clear-label">
                {confirmClear ? t('Clear?', '确认？') : t('Clear chat', '清空对话')}
              </span>
            </button>
          </div>
        </header>

        <div className="messages-scroll" ref={scrollRef} data-testid="messages-scroll">
          {messages.length === 0 && !currentLoading ? (
            <div className="welcome" data-testid="welcome">
              <div className="welcome-eyebrow">
                <IconSparkles size={14} />
                {t('AI pair programming · Private by default', 'AI 结对编程 · 对话保存在本机')}
              </div>
              <h1>{t('What are you building today?', '今天想写点什么？')}</h1>
              <p className="welcome-lead">
                {t(
                  'Describe your problem and CodeGlow will reply with clear reasoning and runnable, language-tagged code samples.',
                  '描述你的编程问题，码光会给出清晰的思路和带语言标签的代码示例。',
                )}
              </p>
              <div className="suggestions">
                {suggestions.map((item) => (
                  <button
                    key={item.prompt}
                    type="button"
                    className="suggestion-card"
                    onClick={() => sendMessage(item.prompt)}
                    data-testid="suggestion-card"
                  >
                    <span className="suggestion-icon">{item.icon}</span>
                    <span className="suggestion-text">
                      <strong>{item.title}</strong>
                      <small>{item.desc}</small>
                    </span>
                    <IconArrowUpRight size={15} className="suggestion-arrow" />
                  </button>
                ))}
              </div>
              <div className="welcome-tips">
                <span>{t('Multi-turn follow-ups', '支持多轮追问')}</span>
                <i />
                <span>{t('One-click code copy', '代码块一键复制')}</span>
                <i />
                <span>{t('Chats stay in your browser', '会话保存在本机浏览器')}</span>
              </div>
            </div>
          ) : (
            <div className="messages-inner">
              <h1 className="sr-only">{currentSession?.title ?? t('New chat', '新对话')}</h1>
              {messages.map((message) =>
                message.role === 'user' ? (
                  <div className="msg-row msg-user" key={message.id}>
                    <div className="msg-user-bubble">{message.content}</div>
                  </div>
                ) : (
                  <div className="msg-row msg-assistant" key={message.id} data-testid="assistant-message">
                    <div className="assistant-avatar" aria-hidden="true">
                      {t('C', '码')}
                    </div>
                    <div className="assistant-main">
                      <div className="assistant-meta">
                        <span className="assistant-name">{t('CodeGlow', '码光')}</span>
                        <span className="assistant-tag" title={t('AI-generated', 'AI 生成')}>
                          {t('AI assistant', 'AI 助手')}
                        </span>
                        <span className="msg-time">{formatTime(message.createdAt)}</span>
                      </div>
                      <div className="assistant-bubble">
                        <Markdown content={message.content} />
                      </div>
                      <div className="msg-actions" data-testid="msg-actions">
                        <button
                          type="button"
                          className="msg-action-btn"
                          onClick={() => void handleCopyMessage(message)}
                          aria-label={copiedId === message.id ? t('Copied', '已复制') : t('Copy response', '复制回答')}
                          data-testid="msg-copy"
                        >
                          {copiedId === message.id ? <IconCheck size={13} /> : <IconCopy size={13} />}
                          <span aria-live="polite">
                            {copiedId === message.id ? t('Copied', '已复制') : t('Copy', '复制')}
                          </span>
                        </button>
                        {message.id === lastMessage?.id && !currentLoading ? (
                          <button
                            type="button"
                            className="msg-action-btn"
                            onClick={regenerateLast}
                            aria-label={t('Regenerate response', '重新生成回答')}
                            data-testid="msg-regenerate"
                          >
                            <IconRegenerate size={13} />
                            <span>{t('Regenerate', '重新生成')}</span>
                          </button>
                        ) : null}
                      </div>
                    </div>
                  </div>
                ),
              )}

              {currentLoading ? (
                <div className="msg-row msg-assistant" data-testid="typing-indicator">
                  <div className="assistant-avatar" aria-hidden="true">
                    {t('C', '码')}
                  </div>
                  <div className="assistant-main">
                    <div className="assistant-meta">
                      <span className="assistant-name">{t('CodeGlow', '码光')}</span>
                      <span className="assistant-tag">{t('AI assistant', 'AI 助手')}</span>
                    </div>
                    <div className="assistant-bubble typing-bubble">
                      <span className="typing-dots" aria-hidden="true">
                        <i />
                        <i />
                        <i />
                      </span>
                      {t('Thinking…', '正在思考…')}
                    </div>
                  </div>
                </div>
              ) : null}

              {currentError ? (
                <div className="chat-error" role="alert" data-testid="chat-error">
                  <span className="chat-error-icon">
                    <IconAlert size={18} />
                  </span>
                  <div className="chat-error-body">
                    <strong>{t('Couldn’t generate a reply', '回答没有生成成功')}</strong>
                    <p>{currentError}</p>
                  </div>
                  <button type="button" className="chat-error-retry" onClick={retryLast}>
                    {t('Retry', '重试')}
                  </button>
                </div>
              ) : null}
            </div>
          )}
        </div>

        <div className="composer-dock">
          <div className="dock-inner">
            <AdSlot />
            <form
              className="composer"
              onSubmit={(event) => {
                event.preventDefault();
                sendMessage();
              }}
            >
              <textarea
                ref={textareaRef}
                className="composer-input"
                value={input}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={t(
                  'Ask a coding question…',
                  '描述你的编程问题，例如：用 TypeScript 写一个防抖函数…',
                )}
                rows={1}
                maxLength={4000}
                aria-label={t('Ask a coding question', '输入编程问题')}
                data-testid="composer-input"
              />
              <div className="composer-bar">
                <span className="composer-hint">
                  <kbd>Enter</kbd> {t('to send', '发送')} · <kbd>Shift</kbd> + <kbd>Enter</kbd>{' '}
                  {t('for a new line', '换行')}
                </span>
                <span className="composer-count">{input.length > 0 ? `${input.length}/4000` : ''}</span>
                <button
                  type="submit"
                  className="send-btn"
                  disabled={!input.trim() || currentLoading}
                  data-testid="send-button"
                >
                  {currentLoading ? <span className="spinner spinner-sm" aria-hidden="true" /> : <IconSend size={15} />}
                  <span>{currentLoading ? t('Generating…', '生成中') : t('Send', '发送')}</span>
                </button>
              </div>
            </form>
            <p className="dock-disclaimer">
              <span className="dock-disclaimer-line">
                {t(
                  'AI responses may be inaccurate — verify important details.',
                  'AI 回答由模型生成，可能存在错误，请核实重要信息。',
                )}
              </span>{' '}
              <span className="dock-disclaimer-line">
                {t(
                  'Ads are separate from AI answers and never change AI responses.',
                  '广告与 AI 回答相互独立，绝不会改变 AI 的回答。',
                )}{' '}
                <span className="dock-legal-links">
                  <a href="/privacy">{t('Privacy Policy', '隐私政策')}</a>
                  <span aria-hidden="true"> · </span>
                  <a href="/terms">{t('Terms', '服务条款')}</a>
                  <span aria-hidden="true"> · </span>
                  <a href="/privacy-settings">{t('Ad privacy settings', '广告隐私设置')}</a>
                </span>
              </span>
            </p>
          </div>
        </div>
      </main>
      <ConsentBanner />
    </div>
  );
}

import { useCallback, useEffect, useRef, useState } from 'react';
import { canReuseCachedAd, minIntervalRetryDelay, paidRefreshDelay } from '../lib/adRefresh.js';
import { api } from '../lib/api.js';
import { safeHttpUrl } from '../lib/format.js';
import { useI18n } from '../lib/i18n.js';
import { AD_PAYLOAD_CACHE_KEY, CONSENT_VERSION, getAdSessionId, usePrivacy } from '../lib/privacy.js';
import { topicLabels } from '../lib/topics.js';
import { IconClose, IconExternal, IconInfo } from './Icons.js';

interface ServeAd {
  creative_id: string | null;
  campaign_id: string | null;
  advertiser_id: string | null;
  advertiser_name: string;
  title: string;
  description: string;
  cta_text: string;
  icon_url: string | null;
  image_url: string | null;
  avatar_text: string;
  is_house: boolean;
  billing_model: 'cpm' | 'cpc' | 'flat' | null;
}

interface ServePayload {
  type: 'paid' | 'house' | 'none';
  ad: ServeAd | null;
  impression_token: string | null;
  impression_url: string | null;
  click_url: string | null;
  reason: string;
  personalized?: boolean;
  why?: string;
  matched_topics?: string[];
  privacy_note?: string;
  next_eligible_at?: number;
  retry_after_ms?: number;
}

type Phase = 'loading' | 'ready' | 'empty' | 'hidden';

const AD_DISMISSED_KEY = 'cg_ad_dismissed_v1';
const REPORTED_TOKENS_KEY = 'cg_ad_reported_tokens_v1';
const VISIBLE_MS = 1000;
const WHY_PANEL_ID = 'ad-why-panel';

function sessionGet(key: string): string | null {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function sessionSet(key: string, value: string): void {
  try {
    window.sessionStorage.setItem(key, value);
  } catch {
    // sessionStorage can be unavailable in hardened browsers; keep in-memory state only
  }
}

function sessionRemove(key: string): void {
  try {
    window.sessionStorage.removeItem(key);
  } catch {
    // ignore storage errors
  }
}

interface CachedAdEntry {
  payload: ServePayload;
  nextEligibleAt: number;
  savedAt: number;
}

function loadCachedAd(): CachedAdEntry | null {
  const raw = sessionGet(AD_PAYLOAD_CACHE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<CachedAdEntry>;
    const payload = parsed?.payload as ServePayload | undefined;
    if (
      !payload ||
      payload.type !== 'paid' ||
      !payload.ad ||
      !payload.impression_token ||
      !payload.click_url ||
      typeof parsed?.nextEligibleAt !== 'number'
    ) {
      return null;
    }
    return {
      payload,
      nextEligibleAt: parsed.nextEligibleAt,
      savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : 0,
    };
  } catch {
    return null;
  }
}

function loadReportedTokens(): Set<string> {
  const raw = sessionGet(REPORTED_TOKENS_KEY);
  if (!raw) return new Set();
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((item): item is string => typeof item === 'string').slice(-20));
  } catch {
    return new Set();
  }
}

function currentDevice(): 'desktop' | 'mobile' {
  try {
    return window.matchMedia('(max-width: 640px)').matches ? 'mobile' : 'desktop';
  } catch {
    return window.innerWidth <= 640 ? 'mobile' : 'desktop';
  }
}

function isDesktopViewport(): boolean {
  try {
    return window.matchMedia('(min-width: 641px)').matches;
  } catch {
    return window.innerWidth > 640;
  }
}

function AdSkeleton({ label }: { label: string }) {
  return (
    <div className="ad-card ad-card-skeleton" aria-busy="true" aria-label={label} data-testid="ad-skeleton">
      <div className="ad-main">
        <div className="sk sk-avatar" />
        <div className="ad-body">
          <div className="ad-meta">
            <span className="sk sk-badge" />
            <span className="sk sk-line" style={{ width: 92 }} />
          </div>
          <div className="sk sk-line sk-title" />
          <div className="sk sk-line sk-desc" />
        </div>
      </div>
      <div className="ad-actions">
        <span className="sk sk-cta" />
      </div>
      <div className="ad-footer ad-footer-skeleton">
        <span className="sk sk-line" style={{ width: 230, maxWidth: '70%' }} />
      </div>
    </div>
  );
}

export function AdSlot() {
  const { t, lang } = useI18n();
  const { adRefreshKey, adRefreshReason, gpc, privacyReady, consent, effectivePersonalization } = usePrivacy();
  const initiallyDismissed = sessionGet(AD_DISMISSED_KEY) === '1';
  const cachedRef = useRef<CachedAdEntry | null | undefined>(undefined);
  if (cachedRef.current === undefined) {
    let entry: CachedAdEntry | null = null;
    if (!initiallyDismissed) {
      const candidate = loadCachedAd();
      if (
        candidate &&
        canReuseCachedAd({
          nextEligibleAt: candidate.nextEligibleAt,
          gpc,
          consentPresent: consent !== null && consent.version === CONSENT_VERSION,
          effectivePersonalization,
          personalized: candidate.payload.personalized === true,
          now: Date.now(),
        })
      ) {
        entry = candidate;
      }
    }
    cachedRef.current = entry;
  }
  const initialCache = cachedRef.current;
  const [dismissed, setDismissed] = useState(initiallyDismissed);
  const [phase, setPhase] = useState<Phase>(initiallyDismissed ? 'hidden' : initialCache ? 'ready' : 'loading');
  const [payload, setPayload] = useState<ServePayload | null>(initialCache ? initialCache.payload : null);
  const [whyOpen, setWhyOpen] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [thumbFailed, setThumbFailed] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const cardRef = useRef<HTMLElement | null>(null);
  const whyBtnRef = useRef<HTMLButtonElement | null>(null);
  const whyCloseRef = useRef<HTMLButtonElement | null>(null);
  const whyPanelRef = useRef<HTMLDivElement | null>(null);
  const reportedTokens = useRef<Set<string>>(loadReportedTokens());
  const payloadRef = useRef<ServePayload | null>(initialCache ? initialCache.payload : null);
  const cooldownUntilRef = useRef(initialCache ? initialCache.nextEligibleAt : 0);
  const lastServedKeyRef = useRef(-1);
  const retryTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (dismissed) {
      setPhase('hidden');
      return;
    }
    if (!privacyReady) return;
    let cancelled = false;
    const clearRetryTimer = () => {
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
    };
    const scheduleRetry = (delayMs: number) => {
      clearRetryTimer();
      retryTimerRef.current = window.setTimeout(() => {
        retryTimerRef.current = null;
        if (!cancelled) setRetryNonce((value) => value + 1);
      }, delayMs);
    };
    const refreshPending = adRefreshKey !== lastServedKeyRef.current;
    const gateReason = gpc ? 'consent' : adRefreshReason;
    const deferMs = paidRefreshDelay({
      refreshPending,
      reason: gateReason,
      currentType: payloadRef.current?.type ?? null,
      cooldownUntil: cooldownUntilRef.current,
      now: Date.now(),
    });
    if (deferMs !== null) {
      // A paid ad is already on screen and the server's min-interval cooldown is still
      // running: keep it visible and refresh once the cooldown has elapsed.
      scheduleRetry(deferMs);
      return clearRetryTimer;
    }
    const sessionId = getAdSessionId();
    const query = new URLSearchParams({
      placement: 'chat_top_banner',
      session_id: sessionId,
      device: currentDevice(),
      lang,
    });
    if (gpc) query.set('gpc', '1');
    // Privacy boundary: the serve request only carries placement, a random tab-session id,
    // device class, and language. Conversation text is never attached to this request.
    api<ServePayload>(`/api/ads/serve?${query.toString()}`)
      .then((result) => {
        if (cancelled) return;
        if (result.type === 'paid' && typeof result.next_eligible_at === 'number') {
          cooldownUntilRef.current = result.next_eligible_at;
        } else if (result.reason === 'min_interval' && typeof result.retry_after_ms === 'number') {
          cooldownUntilRef.current = Date.now() + result.retry_after_ms;
        }
        const retryDelay = minIntervalRetryDelay({
          refreshPending,
          reason: gateReason,
          currentType: payloadRef.current?.type ?? null,
          responseReason: result.reason,
          retryAfterMs: result.retry_after_ms,
        });
        if (retryDelay !== null) {
          scheduleRetry(retryDelay);
          return;
        }
        lastServedKeyRef.current = adRefreshKey;
        if (result.ad && result.impression_token && result.click_url) {
          payloadRef.current = result;
          setPayload(result);
          setPhase('ready');
          if (result.type === 'paid') {
            const entry: CachedAdEntry = {
              payload: result,
              nextEligibleAt: result.next_eligible_at ?? 0,
              savedAt: Date.now(),
            };
            sessionSet(AD_PAYLOAD_CACHE_KEY, JSON.stringify(entry));
          } else {
            sessionRemove(AD_PAYLOAD_CACHE_KEY);
          }
        } else {
          payloadRef.current = null;
          setPayload(null);
          setPhase('empty');
          sessionRemove(AD_PAYLOAD_CACHE_KEY);
        }
      })
      .catch(() => {
        if (!cancelled) setPhase('empty');
      });
    return () => {
      cancelled = true;
      clearRetryTimer();
    };
    // `lang` is intentionally not a dependency: creatives are not localized server-side, so a
    // UI language switch must not re-request an ad (it would consume the frequency cap, or be
    // answered with a house(min_interval) fallback that replaces the visible paid ad).
  }, [dismissed, privacyReady, adRefreshKey, adRefreshReason, gpc, retryNonce]);

  useEffect(() => {
    if (phase !== 'ready' || !payload?.ad || !payload.impression_token) return;
    const token = payload.impression_token;
    if (reportedTokens.current.has(token)) return;
    const element = cardRef.current;
    if (!element) return;

    let timer: number | null = null;
    let reported = false;

    const clearTimer = () => {
      if (timer !== null) {
        window.clearTimeout(timer);
        timer = null;
      }
    };

    const reportImpression = () => {
      if (reported) return;
      reported = true;
      reportedTokens.current.add(token);
      sessionSet(REPORTED_TOKENS_KEY, JSON.stringify([...reportedTokens.current].slice(-20)));
      void fetch('/api/ads/impression', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
        keepalive: true,
      }).catch(() => {
        // Impression tracking is best-effort; never disturb reading or chatting.
      });
    };

    const startTimer = () => {
      if (timer === null && !reported) {
        timer = window.setTimeout(reportImpression, VISIBLE_MS);
      }
    };

    if (typeof IntersectionObserver === 'undefined') {
      startTimer();
      return () => clearTimer();
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.5) startTimer();
          else clearTimer();
        }
      },
      { threshold: [0, 0.5, 1] },
    );
    observer.observe(element);
    return () => {
      clearTimer();
      observer.disconnect();
    };
  }, [phase, payload]);

  const closeWhy = useCallback((returnFocus: boolean) => {
    setWhyOpen(false);
    if (returnFocus) {
      window.setTimeout(() => whyBtnRef.current?.focus(), 0);
    }
  }, []);

  useEffect(() => {
    if (!whyOpen) return;
    const desktop = isDesktopViewport();
    if (desktop) {
      window.setTimeout(() => whyCloseRef.current?.focus(), 0);
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        closeWhy(true);
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (whyPanelRef.current?.contains(target)) return;
      if (whyBtnRef.current?.contains(target)) return;
      closeWhy(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, [whyOpen, closeWhy]);

  useEffect(() => {
    if (phase !== 'ready') setWhyOpen(false);
  }, [phase]);

  const handleDismiss = useCallback(() => {
    sessionSet(AD_DISMISSED_KEY, '1');
    sessionRemove(AD_PAYLOAD_CACHE_KEY);
    setDismissed(true);
    setPhase('hidden');
    payloadRef.current = null;
    setPayload(null);
  }, []);

  if (dismissed || phase === 'hidden' || phase === 'empty') return null;

  if (phase === 'loading') {
    return (
      <section className="ad-region" aria-label={t('Advertisement', '广告位')} data-testid="ad-region">
        <AdSkeleton label={t('Loading advertisement', '广告加载中')} />
      </section>
    );
  }

  if (!payload || !payload.ad || !payload.click_url) return null;
  const ad = payload.ad;
  const iconUrl = !avatarFailed ? safeHttpUrl(ad.icon_url) : null;
  const thumbUrl = !thumbFailed ? safeHttpUrl(ad.image_url) : null;
  const personalized = payload.personalized === true && !ad.is_house;
  const matchedTopics = payload.matched_topics ?? [];
  const matchedLabel = topicLabels(matchedTopics, lang).join(', ');
  const whyReason = ad.is_house
    ? t('Platform house ad — shown when no paid ad matches.', '平台自营推广——没有匹配的付费广告时展示。')
    : personalized
      ? matchedTopics.length > 0
        ? t(`Personalized — Matched topics: ${matchedLabel}`, `个性化——匹配主题：${matchedLabel}`)
        : payload.why ?? t('Personalized with your consent.', '经你同意展示的个性化广告。')
      : t(
          'Non-personalized — shown based on placement and language only.',
          '非个性化——仅根据广告位与语言展示。',
        );
  const whyData = ad.is_house
    ? t('No conversation content is used.', '不使用任何对话内容。')
    : personalized
      ? t(
          'Topic tags from recent chats (expire after 24 hours). We never store your chat messages for ads.',
          '来自近期对话的主题标签（24 小时后过期）。我们不会为广告存储聊天原文。',
        )
      : t('No conversation content is used.', '不使用任何对话内容。');
  const whyShortFull = ad.is_house
    ? t('Platform house · no conversation data', '平台自营 · 不使用对话数据')
    : personalized
      ? t(`Matched topic${matchedTopics.length > 1 ? 's' : ''}: ${matchedLabel}`, `匹配主题：${matchedLabel}`)
      : t('Non-personalized · placement & language only', '非个性化 · 仅按广告位与语言展示');
  const whyShortCompact = ad.is_house
    ? t('Platform house', '平台自营')
    : personalized
      ? t(`Matched: ${matchedLabel}`, `匹配：${matchedLabel}`)
      : t('Non-personalized', '非个性化');

  return (
    <section className="ad-region" role="complementary" aria-label={t('Advertisement', '广告位')} data-testid="ad-region">
      <article
        ref={cardRef}
        className={`ad-card${ad.is_house ? ' ad-card-house' : ''}`}
        data-testid="ad-card"
        data-ad-type={payload.type}
        data-personalized={personalized ? 'true' : 'false'}
        data-campaign-id={ad.campaign_id ?? 'house'}
        aria-label={t(`Advertisement from ${ad.advertiser_name}: ${ad.title}`, `广告：${ad.advertiser_name} - ${ad.title}`)}
      >
        <div className="ad-main">
          <div className="ad-avatar" aria-hidden="true">
            {iconUrl ? (
              <img src={iconUrl} alt="" onError={() => setAvatarFailed(true)} />
            ) : (
              <span>{ad.avatar_text}</span>
            )}
          </div>
          <div className="ad-body">
            <div className="ad-meta">
              <span className="ad-badge" aria-label={t('Advertisement', '广告')}>
                {t('Ad', '广告')}
              </span>
              <span className="ad-advertiser">{ad.advertiser_name}</span>
            </div>
            <div className="ad-title" title={ad.title}>
              {ad.title}
            </div>
            <p className="ad-desc" title={ad.description}>
              {ad.description}
            </p>
          </div>
          {thumbUrl ? (
            <img className="ad-thumb" src={thumbUrl} alt="" onError={() => setThumbFailed(true)} />
          ) : null}
        </div>
        <div className="ad-actions">
          <a
            className="ad-cta"
            href={payload.click_url}
            target="_blank"
            rel="noopener noreferrer sponsored"
            data-testid="ad-cta"
          >
            <span className="ad-cta-label">{ad.cta_text}</span>
            <IconExternal size={12} />
          </a>
        </div>
        <button
          type="button"
          className="ad-close"
          onClick={handleDismiss}
          aria-label={t('Close ad (hidden for this session)', '关闭广告（本会话内不再显示）')}
          title={t('Close ad (hidden for this session)', '关闭广告（本会话内不再显示）')}
          data-testid="ad-close"
        >
          <IconClose size={14} />
        </button>
        <div className="ad-footer">
          <button
            ref={whyBtnRef}
            type="button"
            className="ad-why-btn"
            onClick={() => setWhyOpen((value) => !value)}
            aria-expanded={whyOpen}
            aria-controls={WHY_PANEL_ID}
            data-testid="ad-why-toggle"
          >
            <IconInfo size={12} />
            {t('Why this ad?', '为什么看到这个广告？')}
          </button>
          <span className="ad-why-short">
            <span className="ad-why-short-full">{whyShortFull}</span>
            <span className="ad-why-short-compact">{whyShortCompact}</span>
          </span>
        </div>
        {whyOpen ? (
          <div
            ref={whyPanelRef}
            id={WHY_PANEL_ID}
            className="ad-why-panel"
            role="dialog"
            aria-label={t('Why this ad?', '为什么看到这个广告？')}
            data-testid="ad-why-text"
          >
            <div className="ad-why-head">
              <strong>{t('Why this ad?', '为什么看到这个广告？')}</strong>
              <button
                ref={whyCloseRef}
                type="button"
                className="ad-why-close"
                onClick={() => closeWhy(true)}
                aria-label={t('Close ad explanation', '关闭广告说明')}
              >
                <IconClose size={13} />
              </button>
            </div>
            <dl className="ad-why-list">
              <div>
                <dt>{t('Advertiser', '广告主')}</dt>
                <dd>{ad.advertiser_name}</dd>
              </div>
              <div>
                <dt>{t('Paid for by', '付款方')}</dt>
                <dd>{ad.advertiser_name}</dd>
              </div>
              <div>
                <dt>{t('Placement', '广告位')}</dt>
                <dd>{t('Above the chat composer · desktop & mobile', '聊天输入框上方 · 桌面端与移动端')}</dd>
              </div>
              <div>
                <dt>{t('Why shown', '展示原因')}</dt>
                <dd>{whyReason}</dd>
              </div>
              <div>
                <dt>{t('Data used', '数据使用')}</dt>
                <dd>{whyData}</dd>
              </div>
            </dl>
            <p className="ad-why-separate">
              {t(
                'Ads are separate from AI answers and never change AI responses.',
                '广告与 AI 回答相互独立，绝不会改变 AI 的回答。',
              )}
            </p>
            <a className="ad-why-link" href="/privacy-settings" data-testid="ad-why-settings-link">
              {t('Change ad preferences', '更改广告偏好')} →
            </a>
          </div>
        ) : null}
      </article>
    </section>
  );
}

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { BillingModel, CampaignStatus } from '../../server/types.js';
import {
  IconAlert,
  IconChart,
  IconCheck,
  IconCheckCircle,
  IconChevronRight,
  IconClick,
  IconClock,
  IconClose,
  IconExternal,
  IconEye,
  IconInfo,
  IconLayers,
  IconLink,
  IconLock,
  IconLogout,
  IconPause,
  IconPlay,
  IconRefresh,
  IconSearch,
  IconShield,
  IconWallet,
  IconXCircle,
  LogoMark,
} from '../components/Icons.js';
import { SubpageShell } from '../components/SubpageShell.js';
import { api, ApiError } from '../lib/api.js';
import {
  billingLong,
  billingShort,
  deviceLabels,
  formatDateTime,
  formatMoney,
  formatNumber,
  formatPercent,
  formatShortDate,
  getInitial,
  safeHttpUrl,
  statusMeta,
  unitPriceLabel,
} from '../lib/format.js';
import { LanguageSwitch, useI18n } from '../lib/i18n.js';
import { topicLabels } from '../lib/topics.js';

interface CampaignView {
  id: string;
  name: string;
  objective: string;
  status: CampaignStatus;
  placement: string;
  target_devices: string[];
  topics: string[];
  topic_labels: string[];
  billing_model: BillingModel;
  weight: number;
  advertiser: { id: string; name: string; contact: string };
  creative: {
    id: string;
    title: string;
    description: string;
    cta_text: string;
    landing_url: string;
    icon_url: string | null;
    image_url: string | null;
    review_status: 'pending' | 'approved' | 'rejected';
    review_note: string;
    updated_at: string;
  };
  budget_micros: number;
  spent_micros: number;
  unit_price_micros: number;
  remaining_micros: number | null;
  contract_micros: number | null;
  budget_progress: number;
  revenue_micros: number;
  start_at: string;
  end_at: string;
  start_date: string;
  end_date: string;
  flight_days: number;
  in_flight: boolean;
  stats: { impressions: number; clicks: number; ctr: number; cost_micros: number };
  estimates: { estimated_impressions: number; estimated_clicks: number };
  review_note: string;
  created_at: string;
  updated_at: string;
}

interface Overview {
  summary: {
    total_requests: number;
    paid_serves: number;
    house_serves: number;
    unfilled_requests: number;
    fill_rate: number;
    paid_impressions: number;
    house_impressions: number;
    total_impressions: number;
    personalized_impressions: number;
    non_personalized_impressions: number;
    paid_clicks: number;
    house_clicks: number;
    total_clicks: number;
    ctr: number;
    revenue_micros: number;
    usage_revenue_micros: number;
    flat_contract_revenue_micros: number;
    pending_review_count: number;
    active_campaigns: number;
    total_campaigns: number;
  };
  campaigns: CampaignView[];
  house_ad: {
    id: string;
    advertiser_name: string;
    title: string;
    description: string;
    cta_text: string;
    landing_url: string;
    enabled: boolean;
    weight: number;
  } | null;
  server_time: string;
}

type FilterValue = 'all' | CampaignStatus;

const ADMIN_TOKEN_KEY = 'cg_admin_token_v1';

function getStoredToken(): string | null {
  try {
    return window.sessionStorage.getItem(ADMIN_TOKEN_KEY);
  } catch {
    return null;
  }
}

function storeToken(token: string | null): void {
  try {
    if (token) window.sessionStorage.setItem(ADMIN_TOKEN_KEY, token);
    else window.sessionStorage.removeItem(ADMIN_TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
}

interface ToastState {
  key: number;
  type: 'success' | 'error';
  text: string;
}

export function AdminPage() {
  const { t, lang } = useI18n();
  const [token, setToken] = useState<string | null>(() => getStoredToken());
  const [tokenInput, setTokenInput] = useState('');
  const [loginError, setLoginError] = useState('');
  const [loggingIn, setLoggingIn] = useState(false);

  const [overview, setOverview] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState('');

  const [filter, setFilter] = useState<FilterValue>('all');
  const [search, setSearch] = useState('');
  const [actionId, setActionId] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const [reviewTarget, setReviewTarget] = useState<CampaignView | null>(null);
  const [reviewNote, setReviewNote] = useState('');
  const [autoActivate, setAutoActivate] = useState(true);
  const [reviewError, setReviewError] = useState('');
  const [reviewSubmitting, setReviewSubmitting] = useState<'approve' | 'reject' | null>(null);
  const reviewTriggerRef = useRef<HTMLElement | null>(null);

  const filters: Array<{ value: FilterValue; label: string }> = useMemo(
    () => [
      { value: 'all', label: t('All', '全部') },
      { value: 'pending_review', label: t('Pending review', '待审核') },
      { value: 'active', label: t('Active', '投放中') },
      { value: 'paused', label: t('Paused', '已暂停') },
      { value: 'rejected', label: t('Rejected', '已驳回') },
      { value: 'exhausted', label: t('Exhausted', '预算耗尽') },
    ],
    [t],
  );

  useEffect(() => {
    const base = t('Ad Admin · CodeGlow', '广告管理后台 · 码光');
    document.title = base;
    return () => {
      document.title = t('CodeGlow — AI Coding Assistant', '码光 · AI 编程助手');
    };
  }, [t]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const showToast = useCallback((type: 'success' | 'error', text: string) => {
    setToast({ key: Date.now(), type, text });
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 4600);
  }, []);

  const handleAuthFailure = useCallback((message: string) => {
    storeToken(null);
    setToken(null);
    setOverview(null);
    setTokenInput('');
    setLoginError(message);
  }, []);

  const loadOverview = useCallback(
    async (mode: 'initial' | 'refresh' | 'silent' = 'initial') => {
      if (!token) return;
      if (mode === 'initial') setLoading(true);
      if (mode === 'refresh') setRefreshing(true);
      try {
        const data = await api<Overview>('/api/admin/overview', { token });
        setOverview(data);
        setLoadError('');
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          handleAuthFailure(t('Session expired. Please enter the admin token again.', '登录已过期，请重新输入管理员令牌'));
          return;
        }
        const message = err instanceof ApiError ? err.message : t('Failed to load data', '加载数据失败');
        if (mode === 'silent') showToast('error', message);
        else setLoadError(message);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [handleAuthFailure, showToast, t, token],
  );

  useEffect(() => {
    if (token) void loadOverview('initial');
  }, [token, loadOverview]);

  useEffect(() => {
    if (!reviewTarget) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !reviewSubmitting) setReviewTarget(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [reviewTarget, reviewSubmitting]);

  const handleLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const candidate = tokenInput.trim();
    if (!candidate) {
      setLoginError(t('Enter the admin token', '请输入管理员令牌'));
      return;
    }
    setLoggingIn(true);
    setLoginError('');
    try {
      await api<{ ok: boolean }>('/api/admin/login', { method: 'POST', body: { token: candidate } });
      storeToken(candidate);
      setToken(candidate);
      setTokenInput('');
    } catch (err) {
      setLoginError(err instanceof ApiError ? err.message : t('Login failed. Please try again.', '登录失败，请稍后重试'));
    } finally {
      setLoggingIn(false);
    }
  };

  const handleLogout = () => {
    storeToken(null);
    setToken(null);
    setOverview(null);
    setTokenInput('');
    setLoginError('');
    setFilter('all');
    setSearch('');
    setReviewTarget(null);
  };

  const handleActivate = async (campaign: CampaignView) => {
    if (!token || actionId) return;
    setActionId(campaign.id);
    try {
      await api(`/api/admin/campaigns/${campaign.id}/activate`, { method: 'POST', token });
      showToast(
        'success',
        t(`"${campaign.name}" is active and entered the delivery queue`, `「${campaign.name}」已激活，进入投放队列`),
      );
      await loadOverview('silent');
    } catch (err) {
      showToast('error', err instanceof ApiError ? err.message : t('Activation failed', '激活失败'));
    } finally {
      setActionId(null);
    }
  };

  const handlePause = async (campaign: CampaignView) => {
    if (!token || actionId) return;
    setActionId(campaign.id);
    try {
      await api(`/api/admin/campaigns/${campaign.id}/pause`, { method: 'POST', token });
      showToast(
        'success',
        t(`Paused "${campaign.name}"; it will no longer be served`, `已暂停「${campaign.name}」，不会再参与投放`),
      );
      await loadOverview('silent');
    } catch (err) {
      showToast('error', err instanceof ApiError ? err.message : t('Pause failed', '暂停失败'));
    } finally {
      setActionId(null);
    }
  };

  const openReview = (campaign: CampaignView) => {
    reviewTriggerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setReviewTarget(campaign);
    // Start with an empty note; a previous rejection reason stays visible in the modal's
    // "Previous review note" box and must not silently become the new approval note.
    setReviewNote('');
    setAutoActivate(true);
    setReviewError('');
    setReviewSubmitting(null);
  };

  const closeReview = () => {
    if (reviewSubmitting) return;
    setReviewTarget(null);
    setReviewError('');
  };

  useEffect(() => {
    if (reviewTarget) return;
    const trigger = reviewTriggerRef.current;
    reviewTriggerRef.current = null;
    if (trigger && document.body.contains(trigger)) trigger.focus();
  }, [reviewTarget]);

  const submitReview = async (decision: 'approve' | 'reject') => {
    if (!token || !reviewTarget || reviewSubmitting) return;
    const note = reviewNote.trim();
    if (decision === 'reject' && !note) {
      setReviewError(
        t(
          'A rejection reason is required so the advertiser can revise and resubmit.',
          '驳回申请时必须填写原因，方便广告主修改后重新提交。',
        ),
      );
      return;
    }
    setReviewSubmitting(decision);
    setReviewError('');
    try {
      const res = await api<{ campaign: CampaignView; activated: boolean; notice: string | null }>(
        `/api/admin/campaigns/${reviewTarget.id}/review`,
        {
          method: 'POST',
          token,
          body: {
            decision,
            note,
            auto_activate: decision === 'approve' ? autoActivate : false,
          },
        },
      );
      const name = reviewTarget.name;
      setReviewTarget(null);
      if (decision === 'reject') {
        showToast('success', t(`Rejected "${name}"; the reason was recorded`, `已驳回「${name}」，原因已记录`));
      } else if (res.activated) {
        showToast('success', t(`Approved — "${name}" is now live`, `审核通过，「${name}」已激活上线`));
      } else {
        showToast(
          'success',
          t(
            `Approved and kept in pending review${res.notice ? `: ${res.notice}` : ''}`,
            `审核通过，已保留为待审核${res.notice ? `：${res.notice}` : ''}`,
          ),
        );
      }
      await loadOverview('silent');
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setReviewTarget(null);
        handleAuthFailure(t('Session expired. Please enter the admin token again.', '登录已过期，请重新输入管理员令牌'));
        return;
      }
      if (err instanceof ApiError && err.fields.note) setReviewError(err.fields.note);
      else setReviewError(err instanceof ApiError ? err.message : t('Review submission failed. Please try again.', '审核提交失败，请稍后重试'));
    } finally {
      setReviewSubmitting(null);
    }
  };

  const counts = useMemo(() => {
    const result: Record<string, number> = { all: overview?.campaigns.length ?? 0 };
    for (const campaign of overview?.campaigns ?? []) {
      result[campaign.status] = (result[campaign.status] ?? 0) + 1;
    }
    return result;
  }, [overview]);

  const filteredCampaigns = useMemo(() => {
    const list = overview?.campaigns ?? [];
    const keyword = search.trim().toLowerCase();
    return list.filter((campaign) => {
      if (filter !== 'all' && campaign.status !== filter) return false;
      if (!keyword) return true;
      return [campaign.name, campaign.advertiser.name, campaign.advertiser.contact, campaign.creative.title, campaign.id]
        .join(' ')
        .toLowerCase()
        .includes(keyword);
    });
  }, [filter, overview, search]);

  const brandTitle = t('CodeGlow', '码光');
  const brandSub = t('AI Coding Assistant', 'CodeGlow');

  if (!token) {
    return (
      <div className="admin-login-page">
        <header className="login-nav">
          <a className="brand" href="/" aria-label={t('CodeGlow home', '码光首页')}>
            <LogoMark size={30} />
            <span className="brand-text">
              <strong>{brandTitle}</strong>
              <small>{brandSub}</small>
            </span>
          </a>
          <div className="login-nav-right">
            <LanguageSwitch />
            <a className="login-back" href="/">
              {t('Back to chat', '返回聊天工作台')}
            </a>
          </div>
        </header>
        <main className="login-card" data-testid="admin-login">
          <div className="login-icon">
            <IconShield size={26} />
          </div>
          <span className="login-kicker">CodeGlow Ad Server · Admin</span>
          <h1>{t('Ad admin console', '广告管理后台')}</h1>
          <p>
            {t(
              'Review direct-sold ad applications, manage delivery status, and monitor impressions, clicks, fill rate, and revenue.',
              '审核直客广告申请、管理投放状态，查看曝光、点击、填充率与收入。',
            )}
          </p>
          <form onSubmit={handleLogin} className="login-form">
            <label htmlFor="admin-token">{t('Admin token', '管理员令牌')}</label>
            <div className="input-affix login-input">
              <span>
                <IconLock size={16} />
              </span>
              <input
                id="admin-token"
                name="token"
                type="password"
                value={tokenInput}
                onChange={(event) => {
                  setTokenInput(event.target.value);
                  setLoginError('');
                }}
                placeholder={t('Enter ADMIN_TOKEN', '请输入 ADMIN_TOKEN')}
                autoComplete="current-password"
                autoFocus
              />
            </div>
            {loginError ? (
              <div className="login-error" role="alert">
                <IconAlert size={15} />
                {loginError}
              </div>
            ) : null}
            <button type="submit" className="submit-btn login-submit" disabled={loggingIn}>
              {loggingIn ? (
                <>
                  <span className="spinner spinner-sm" aria-hidden="true" />
                  {t('Verifying…', '正在验证…')}
                </>
              ) : (
                <>
                  {t('Sign in to admin', '进入管理后台')}
                  <IconChevronRight size={17} />
                </>
              )}
            </button>
          </form>
          <div className="login-demo-hint">
            <strong>{t('Local demo account', '本地演示账号')}</strong>
            <span>
              {t('Token:', '令牌：')}
              <code>capo-admin-2026</code>
            </span>
            <small>
              {t(
                'If you set a custom ADMIN_TOKEN (required in production), use your own token.',
                '若已通过环境变量 ADMIN_TOKEN 自定义（生产环境必须修改），请使用你的令牌。',
              )}
            </small>
          </div>
          <div className="login-links">
            <a href="/advertise">{t('Advertise', '广告合作申请页')}</a>
            <span>·</span>
            <a href="/">{t('Chat workspace', '聊天工作台')}</a>
            <span>·</span>
            <a href="/privacy-settings">{t('Privacy settings', '隐私设置')}</a>
          </div>
          <div className="login-legal-links">
            <a href="/privacy">{t('Privacy Policy', '隐私政策')}</a>
            <span>·</span>
            <a href="/terms">{t('Terms of Service', '服务条款')}</a>
          </div>
        </main>
      </div>
    );
  }

  const summary = overview?.summary;
  const funnel = summary
    ? [
        {
          label: t('Ad requests', '广告请求'),
          value: summary.total_requests,
          ratio: 1,
          note: t('All /serve requests', '所有 /serve 请求'),
        },
        {
          label: t('Paid fills', '付费填充'),
          value: summary.paid_serves,
          ratio: summary.total_requests > 0 ? summary.paid_serves / summary.total_requests : 0,
          note: t(`Fill rate ${formatPercent(summary.fill_rate, 1)}`, `填充率 ${formatPercent(summary.fill_rate, 1)}`),
        },
        {
          label: t('Valid impressions', '有效曝光'),
          value: summary.paid_impressions,
          ratio: summary.total_requests > 0 ? summary.paid_impressions / summary.total_requests : 0,
          note: t('Visible ≥1s, deduplicated', '可见 ≥1 秒并去重上报'),
        },
        {
          label: t('Valid clicks', '有效点击'),
          value: summary.paid_clicks,
          ratio: summary.total_requests > 0 ? summary.paid_clicks / summary.total_requests : 0,
          note: `CTR ${formatPercent(summary.ctr, 2)}`,
        },
      ]
    : [];

  const personalizedTotal = (summary?.personalized_impressions ?? 0) + (summary?.non_personalized_impressions ?? 0);
  const personalizedShare =
    personalizedTotal > 0 && summary ? summary.personalized_impressions / personalizedTotal : 0;

  return (
    <SubpageShell
      active="admin"
      nav="compact"
      tagline={t('Ad Operations', '广告运营')}
      className="admin-page"
      footer={false}
      beforeActions={
        <>
          <button
            type="button"
            className="topbar-icon-btn"
            onClick={() => void loadOverview('refresh')}
            disabled={refreshing || loading}
            title={t('Refresh data', '刷新数据')}
            aria-label={t('Refresh data', '刷新数据')}
          >
            <IconRefresh size={16} className={refreshing ? 'spin' : undefined} />
          </button>
          <button type="button" className="topbar-logout" onClick={handleLogout}>
            <IconLogout size={15} />
            <span className="topbar-logout-label">{t('Sign out', '退出')}</span>
          </button>
        </>
      }
    >
      <main className="admin-main">
        {loading && !overview ? (
          <div className="admin-loading" data-testid="admin-loading" aria-busy="true" aria-label={t('Loading delivery data…', '正在加载投放数据…')}>
            <div className="kpi-grid">
              {[0, 1, 2, 3, 4, 5].map((index) => (
                <div className="kpi-card kpi-skeleton" key={index}>
                  <div className="skeleton-line skeleton-short" />
                  <div className="skeleton-line skeleton-value" />
                  <div className="skeleton-line skeleton-short" />
                </div>
              ))}
            </div>
            <div className="insight-grid insight-grid-skeleton">
              <div className="insight-card">
                <div className="skeleton-line skeleton-title" />
                <div className="skeleton-line skeleton-bar" />
                <div className="skeleton-line skeleton-bar" />
                <div className="skeleton-line skeleton-bar" />
              </div>
              <div className="insight-card">
                <div className="skeleton-line skeleton-title" />
                <div className="skeleton-line skeleton-bar" />
                <div className="skeleton-line skeleton-bar" />
              </div>
            </div>
            <span className="sr-only">{t('Loading delivery data…', '正在加载投放数据…')}</span>
          </div>
        ) : loadError && !overview ? (
          <div className="admin-error-card" role="alert">
            <IconAlert size={22} />
            <div>
              <strong>{t('Failed to load dashboard data', '看板数据加载失败')}</strong>
              <p>{loadError}</p>
            </div>
            <button type="button" className="btn-sm btn-primary" onClick={() => void loadOverview('initial')}>
              {t('Reload', '重新加载')}
            </button>
          </div>
        ) : overview && summary ? (
          <>
            <section className="admin-heading">
              <div>
                <span className="section-kicker">{t('Ad Operations', '广告运营')}</span>
                <h1>{t('Delivery overview', '投放总览')}</h1>
                <p>
                  {t('Monitor order review, delivery status, and billing in real time', '实时监控订单审核、投放状态与计费数据')}
                  <span className="admin-sync">
                    <span className="note-dot" />
                    {t('Updated', '更新于')} {formatShortDate(overview.server_time, lang)} · {t('local SQLite', '本地 SQLite')}
                  </span>
                </p>
              </div>
              <div className="admin-heading-actions">
                {summary.pending_review_count > 0 ? (
                  <button
                    type="button"
                    className="pending-callout"
                    onClick={() => {
                      setFilter('pending_review');
                      setSearch('');
                      document.getElementById('campaign-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    }}
                  >
                    <span className="pending-callout-dot" />
                    {t(
                      `${summary.pending_review_count} application${summary.pending_review_count > 1 ? 's' : ''} awaiting review`,
                      `有 ${summary.pending_review_count} 条申请等待审核`,
                    )}
                    <IconChevronRight size={15} />
                  </button>
                ) : (
                  <span className="pending-clear">
                    <IconCheckCircle size={15} />
                    {t('All applications processed', '所有申请均已处理')}
                  </span>
                )}
              </div>
            </section>

            <section className="kpi-grid" aria-label={t('Key metrics', '核心指标')}>
              <div className="kpi-card kpi-accent">
                <div className="kpi-top">
                  <span className="kpi-icon">
                    <IconEye size={18} />
                  </span>
                  <span className="kpi-label">{t('Total impressions', '总曝光')}</span>
                </div>
                <strong className="kpi-value" data-testid="kpi-impressions">
                  {formatNumber(summary.paid_impressions, lang)}
                </strong>
                <span className="kpi-sub">
                  {t(
                    `Paid impressions · ${formatNumber(summary.total_impressions, lang)} including house`,
                    `付费曝光 · 含 house 共 ${formatNumber(summary.total_impressions, lang)} 次`,
                  )}
                </span>
              </div>
              <div className="kpi-card kpi-success">
                <div className="kpi-top">
                  <span className="kpi-icon">
                    <IconClick size={18} />
                  </span>
                  <span className="kpi-label">{t('Total clicks', '总点击')}</span>
                </div>
                <strong className="kpi-value" data-testid="kpi-clicks">
                  {formatNumber(summary.paid_clicks, lang)}
                </strong>
                <span className="kpi-sub">
                  {t(
                    `Paid clicks · ${formatNumber(summary.house_clicks, lang)} house clicks`,
                    `付费点击 · house 点击 ${formatNumber(summary.house_clicks, lang)} 次`,
                  )}
                </span>
              </div>
              <div className="kpi-card kpi-accent">
                <div className="kpi-top">
                  <span className="kpi-icon">
                    <IconChart size={18} />
                  </span>
                  <span className="kpi-label">{t('Overall CTR', '整体 CTR')}</span>
                </div>
                <strong className="kpi-value" data-testid="kpi-ctr">
                  {formatPercent(summary.ctr, 2)}
                </strong>
                <span className="kpi-sub">{t('Paid clicks / paid impressions', '付费点击 / 付费曝光')}</span>
              </div>
              <div className="kpi-card kpi-accent">
                <div className="kpi-top">
                  <span className="kpi-icon">
                    <IconLayers size={18} />
                  </span>
                  <span className="kpi-label">{t('Overall fill rate', '整体填充率')}</span>
                </div>
                <strong className="kpi-value" data-testid="kpi-fill-rate">
                  {formatPercent(summary.fill_rate, 2)}
                </strong>
                <span className="kpi-sub">
                  {t(
                    `${formatNumber(summary.paid_serves, lang)} paid fills / ${formatNumber(summary.total_requests, lang)} requests`,
                    `${formatNumber(summary.paid_serves, lang)} 付费填充 / ${formatNumber(summary.total_requests, lang)} 次请求`,
                  )}
                </span>
              </div>
              <div className="kpi-card kpi-warning">
                <div className="kpi-top">
                  <span className="kpi-icon">
                    <IconWallet size={18} />
                  </span>
                  <span className="kpi-label">{t('Estimated revenue', '预估收入')}</span>
                </div>
                <strong className="kpi-value" data-testid="kpi-revenue">
                  {formatMoney(summary.revenue_micros)}
                </strong>
                <span className="kpi-sub">
                  {t(
                    `Usage ${formatMoney(summary.usage_revenue_micros)} + flat ${formatMoney(summary.flat_contract_revenue_micros)}`,
                    `消耗 ${formatMoney(summary.usage_revenue_micros)} + 包期 ${formatMoney(summary.flat_contract_revenue_micros)}`,
                  )}
                </span>
              </div>
              <div className={`kpi-card kpi-danger${summary.pending_review_count > 0 ? ' is-attention' : ''}`}>
                <div className="kpi-top">
                  <span className="kpi-icon">
                    <IconClock size={18} />
                  </span>
                  <span className="kpi-label">{t('Pending review', '待审核订单')}</span>
                </div>
                <strong className="kpi-value" data-testid="kpi-pending">
                  {summary.pending_review_count}
                </strong>
                <span className="kpi-sub">
                  {t(
                    `${summary.total_campaigns} campaigns · ${summary.active_campaigns} active`,
                    `共 ${summary.total_campaigns} 个活动 · ${summary.active_campaigns} 个投放中`,
                  )}
                </span>
              </div>
            </section>

            <section className="insight-grid insight-grid-3">
              <div className="insight-card funnel-card">
                <div className="insight-head">
                  <div>
                    <h2>{t('Delivery funnel', '投放漏斗')}</h2>
                    <p>{t('From ad request to valid click', '从广告请求到有效点击的转化路径')}</p>
                  </div>
                  <span className="insight-tag">{t('All time', '全部时间')}</span>
                </div>
                <div className="funnel-stages">
                  {funnel.map((stage, index) => (
                    <div className="funnel-stage" key={stage.label}>
                      <div className="funnel-stage-top">
                        <span className="funnel-index">0{index + 1}</span>
                        <span className="funnel-label">{stage.label}</span>
                        <strong>{formatNumber(stage.value, lang)}</strong>
                      </div>
                      <div className="funnel-bar">
                        <span style={{ width: `${Math.max(stage.ratio * 100, stage.value > 0 ? 1.5 : 0)}%` }} />
                      </div>
                      <div className="funnel-note">
                        <span>{stage.note}</span>
                        <span>{formatPercent(stage.ratio, 1)}</span>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="funnel-foot">
                  <span>
                    {t('Unfilled requests', '未填充请求')} {formatNumber(summary.unfilled_requests, lang)}
                  </span>
                  <span>
                    {t('House fallback', 'house 兜底展示')} {formatNumber(summary.house_serves, lang)} ({t('not billed', '不计费')})
                  </span>
                  <span>{t('Fill rate = paid fills / total requests', '填充率 = 付费填充 / 总请求')}</span>
                </div>
              </div>

              <div className="insight-card personalization-card">
                <div className="insight-head">
                  <div>
                    <h2>{t('Personalization', '个性化投放')}</h2>
                    <p>{t('Personalized vs non-personalized impressions', '个性化与非个性化曝光对比')}</p>
                  </div>
                  <span className="insight-tag">{formatPercent(personalizedShare, 1)}</span>
                </div>
                <div className="p13n-stats">
                  <div className="p13n-stat">
                    <small>{t('Personalized impressions', '个性化曝光')}</small>
                    <strong data-testid="kpi-personalized">{formatNumber(summary.personalized_impressions, lang)}</strong>
                    <span>{t('Opt-in + matched topic', '主动同意且主题命中')}</span>
                  </div>
                  <div className="p13n-stat">
                    <small>{t('Non-personalized impressions', '非个性化曝光')}</small>
                    <strong data-testid="kpi-non-personalized">
                      {formatNumber(summary.non_personalized_impressions, lang)}
                    </strong>
                    <span>{t('Placement & language only', '仅按广告位与语言')}</span>
                  </div>
                </div>
                <div className="funnel-foot">
                  <span>
                    {t(
                      'Personalized impressions only occur after explicit opt-in and a topic match.',
                      '个性化曝光仅在用户明确同意且主题匹配时产生。',
                    )}
                  </span>
                </div>
              </div>

              <div className="insight-card house-card">
                <div className="insight-head">
                  <div>
                    <h2>{t('Fallback House Ad', '兜底 House Ad')}</h2>
                    <p>{t('Shown when no paid ad matches or a cap is hit', '无可用付费广告或触发频控时展示')}</p>
                  </div>
                  <span className={`status-pill tone-${overview.house_ad?.enabled ? 'green' : 'gray'}`}>
                    {overview.house_ad?.enabled ? t('Enabled', '已启用') : t('Disabled', '未启用')}
                  </span>
                </div>
                {overview.house_ad ? (
                  <>
                    <div className="house-preview">
                      <div className="house-preview-top">
                        <span className="ad-badge">{t('Ad', '广告')}</span>
                        <span>{overview.house_ad.advertiser_name}</span>
                      </div>
                      <strong>{overview.house_ad.title}</strong>
                      <p>{overview.house_ad.description}</p>
                      <span className="house-cta">{overview.house_ad.cta_text} ↗</span>
                    </div>
                    <div className="house-meta">
                      <span>{t('Weight', '权重')} {overview.house_ad.weight}</span>
                      <span>{t('Never bills a campaign', '不扣减任何活动预算')}</span>
                      <span>{t('Counts in fill denominator', '计入请求填充分母')}</span>
                    </div>
                  </>
                ) : (
                  <p className="house-empty">
                    {t('No fallback house ad configured; unfilled slots stay blank.', '当前没有配置兜底 house ad，无填充时广告位自然留白。')}
                  </p>
                )}
              </div>
            </section>

            <section className="campaign-section" id="campaign-section">
              <div className="campaign-head">
                <div>
                  <h2>{t('Campaigns & orders', '活动与订单')}</h2>
                  <p>
                    {t(
                      `${overview.campaigns.length} campaigns, ${filteredCampaigns.length} shown`,
                      `共 ${overview.campaigns.length} 个活动，当前筛选显示 ${filteredCampaigns.length} 个`,
                    )}
                  </p>
                </div>
                <div className="campaign-tools">
                  <div className="search-box">
                    <IconSearch size={15} />
                    <input
                      type="search"
                      value={search}
                      onChange={(event) => setSearch(event.target.value)}
                      placeholder={t('Search campaigns, advertisers, or headlines…', '搜索活动、广告主或标题…')}
                      aria-label={t('Search campaigns', '搜索活动')}
                    />
                  </div>
                  <button
                    type="button"
                    className="refresh-btn"
                    onClick={() => void loadOverview('refresh')}
                    disabled={refreshing}
                  >
                    <IconRefresh size={15} className={refreshing ? 'spin' : undefined} />
                    {refreshing ? t('Refreshing', '刷新中') : t('Refresh data', '刷新数据')}
                  </button>
                </div>
              </div>

              <div className="filter-tabs" role="tablist" aria-label={t('Filter by status', '按状态筛选')}>
                {filters.map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    role="tab"
                    aria-selected={filter === item.value}
                    className={`filter-tab${filter === item.value ? ' is-active' : ''}`}
                    onClick={() => setFilter(item.value)}
                  >
                    {item.label}
                    <span className="filter-count">{counts[item.value] ?? 0}</span>
                  </button>
                ))}
              </div>

              {filteredCampaigns.length === 0 ? (
                <div className="campaign-empty">
                  <IconSearch size={22} />
                  <strong>{t('No matching campaigns', '没有符合条件的活动')}</strong>
                  <p>{t('Try another status filter or clear the search.', '试试切换筛选状态或清空搜索关键词。')}</p>
                  <button
                    type="button"
                    className="btn-sm btn-outline"
                    onClick={() => {
                      setFilter('all');
                      setSearch('');
                    }}
                  >
                    {t('Reset filters', '重置筛选')}
                  </button>
                </div>
              ) : (
                <div className="campaign-list">
                  {filteredCampaigns.map((campaign) => (
                    <CampaignCard
                      key={campaign.id}
                      campaign={campaign}
                      busy={actionId === campaign.id}
                      onReview={() => openReview(campaign)}
                      onActivate={() => void handleActivate(campaign)}
                      onPause={() => void handlePause(campaign)}
                    />
                  ))}
                </div>
              )}
            </section>

            <footer className="admin-foot">
              <span>
                {t(
                  'Billing: CPM is prorated per 1,000 impressions, CPC per click, flat plans count the contract value in estimated revenue.',
                  '计费口径：CPM 按千次曝光比例扣费，CPC 按点击扣费，包期按合同价计入预估收入。',
                )}
              </span>
              <span>
                {t('Amounts are shown in USD, two decimal places · Data stored in local SQLite', '金额以美元展示，保留两位小数 · 数据存储于本地 SQLite')}
              </span>
              <span className="admin-foot-links">
                <a href="/privacy">{t('Privacy Policy', '隐私政策')}</a>
                <a href="/terms">{t('Terms of Service', '服务条款')}</a>
                <a href="/privacy-settings">{t('Privacy settings', '隐私设置')}</a>
              </span>
            </footer>
          </>
        ) : null}
      </main>

      {reviewTarget ? (
        <ReviewModal
          campaign={reviewTarget}
          note={reviewNote}
          onNoteChange={(value) => {
            setReviewNote(value);
            if (reviewError) setReviewError('');
          }}
          autoActivate={autoActivate}
          onAutoActivateChange={setAutoActivate}
          error={reviewError}
          submitting={reviewSubmitting}
          onApprove={() => void submitReview('approve')}
          onReject={() => void submitReview('reject')}
          onClose={closeReview}
        />
      ) : null}

      {toast ? (
        <div className={`toast toast-${toast.type}`} role="status" data-testid="toast">
          {toast.type === 'success' ? <IconCheckCircle size={18} /> : <IconXCircle size={18} />}
          <span>{toast.text}</span>
        </div>
      ) : null}
    </SubpageShell>
  );
}

interface CampaignCardProps {
  campaign: CampaignView;
  busy: boolean;
  onReview: () => void;
  onActivate: () => void;
  onPause: () => void;
}

function CampaignCard({ campaign, busy, onReview, onActivate, onPause }: CampaignCardProps) {
  const { t, lang } = useI18n();
  const status = statusMeta(campaign.status, lang);
  const reviewMeta =
    campaign.creative.review_status === 'approved'
      ? { label: t('Creative approved', '素材已通过'), tone: 'green' as const }
      : campaign.creative.review_status === 'rejected'
        ? { label: t('Creative rejected', '素材已驳回'), tone: 'red' as const }
        : { label: t('Creative pending', '素材待审核'), tone: 'amber' as const };
  const isFlat = campaign.billing_model === 'flat';
  const progressPct = Math.round(campaign.budget_progress * 100);
  const landingHost = (() => {
    try {
      return new URL(campaign.creative.landing_url).hostname;
    } catch {
      return campaign.creative.landing_url;
    }
  })();
  const topics = campaign.topics ?? [];
  const topicsLabel = topics.length > 0 ? topicLabels(topics, lang).join(', ') : t('None (non-personalized only)', '无（仅非个性化）');

  return (
    <article
      className={`campaign-card campaign-status-${campaign.status}`}
      data-testid="campaign-card"
      data-campaign-id={campaign.id}
      data-status={campaign.status}
    >
      <div className="campaign-top">
        <div className="campaign-identity">
          <span className={`campaign-avatar avatar-tone-${campaign.status}`}>
            {getInitial(campaign.advertiser.name)}
          </span>
          <div className="campaign-id-text">
            <div className="campaign-name-row">
              <h3>{campaign.name}</h3>
              <span className={`status-pill tone-${status.tone}`}>{status.label}</span>
            </div>
            <div className="campaign-meta-row">
              <span className="campaign-advertiser">{campaign.advertiser.name}</span>
              <span className="dot-sep">·</span>
              <span>{campaign.advertiser.contact}</span>
              <span className="dot-sep">·</span>
              <span className="chip-soft">{campaign.objective}</span>
              <span className="campaign-id">#{campaign.id}</span>
            </div>
          </div>
        </div>
        <div className="campaign-tags">
          <span className="billing-pill">{billingShort(campaign.billing_model, lang)}</span>
          <span className={`review-pill tone-${reviewMeta.tone}`}>{reviewMeta.label}</span>
        </div>
      </div>

      <div className="campaign-body">
        <div className="campaign-col col-creative">
          <span className="col-label">{t('Creative', '广告素材')}</span>
          <strong className="creative-title">{campaign.creative.title || t('(no creative)', '（无素材）')}</strong>
          <p className="creative-desc">{campaign.creative.description}</p>
          <div className="creative-meta">
            <span className="creative-cta">{campaign.creative.cta_text} ↗</span>
            <span className="creative-host" title={campaign.creative.landing_url}>
              {landingHost}
            </span>
          </div>
        </div>

        <div className="campaign-col col-plan">
          <span className="col-label">{t('Campaign plan', '投放计划')}</span>
          <div className="plan-line">
            <span>{t('Billing', '计费')}</span>
            <strong>{billingLong(campaign.billing_model, lang)}</strong>
          </div>
          <div className="plan-line">
            <span>{t('Unit price', '单价')}</span>
            <strong>{unitPriceLabel(campaign.billing_model, campaign.unit_price_micros, lang)}</strong>
          </div>
          <div className="plan-line">
            <span>{t('Flight', '排期')}</span>
            <strong>
              {campaign.start_date} → {campaign.end_date}
            </strong>
          </div>
          <div className="plan-line">
            <span>{t('Topics', '主题定向')}</span>
            <strong data-testid="campaign-topics">{topicsLabel}</strong>
          </div>
          <div className="plan-chips">
            <span className={`mini-chip ${campaign.in_flight ? 'chip-green' : 'chip-gray'}`}>
              {t(`${campaign.flight_days} days · ${campaign.in_flight ? 'In flight' : 'Out of flight'}`, `${campaign.flight_days} 天 · ${campaign.in_flight ? '投放期内' : '不在投放期'}`)}
            </span>
            <span className="mini-chip chip-gray">{deviceLabels(campaign.target_devices, lang)}</span>
            <span className="mini-chip chip-gray">{t('Weight', '权重')} {campaign.weight}</span>
            {topics.length > 0 ? (
              <span className="mini-chip chip-purple">{t('Topic-targeted', '主题定向')}</span>
            ) : (
              <span className="mini-chip chip-gray">{t('Non-personalized', '非个性化')}</span>
            )}
          </div>
        </div>

        <div className="campaign-col col-stats">
          <span className="col-label">{t('Delivery data', '投放数据')}</span>
          <div className="stats-trio">
            <div>
              <small>{t('Impressions', '曝光')}</small>
              <strong>{formatNumber(campaign.stats.impressions, lang)}</strong>
            </div>
            <div>
              <small>{t('Clicks', '点击')}</small>
              <strong>{formatNumber(campaign.stats.clicks, lang)}</strong>
            </div>
            <div>
              <small>CTR</small>
              <strong>{formatPercent(campaign.stats.ctr, 2)}</strong>
            </div>
          </div>
          <div className="stats-estimate">
            {t(
              `Est. ${formatNumber(campaign.estimates.estimated_impressions, lang)} impressions / ${formatNumber(campaign.estimates.estimated_clicks, lang)} clicks`,
              `预估 ${formatNumber(campaign.estimates.estimated_impressions, lang)} 曝光 / ${formatNumber(campaign.estimates.estimated_clicks, lang)} 点击`,
            )}
          </div>
        </div>

        <div className="campaign-col col-budget">
          <span className="col-label">{isFlat ? t('Contract & revenue', '合同与收入') : t('Budget & spend', '预算与消耗')}</span>
          <div className="budget-top">
            <strong>
              {formatMoney(isFlat ? campaign.contract_micros ?? campaign.unit_price_micros : campaign.spent_micros)}
            </strong>
            <span>/ {formatMoney(campaign.budget_micros)}</span>
          </div>
          <div className="budget-bar" aria-label={t(`Budget progress ${progressPct}%`, `预算进度 ${progressPct}%`)}>
            <span
              className={`budget-fill fill-${campaign.status}`}
              style={{ width: `${Math.min(100, Math.max(campaign.budget_progress > 0 ? 2 : 0, progressPct))}%` }}
            />
          </div>
          <div className="budget-meta">
            <span>{isFlat ? t(`Contract / budget ${progressPct}%`, `合同额占预算 ${progressPct}%`) : t(`Spent ${progressPct}%`, `已消耗 ${progressPct}%`)}</span>
            <span>
              {isFlat
                ? campaign.status === 'active' || campaign.status === 'paused'
                  ? t('Flat price · counts as revenue', '包期固定价 · 计入收入')
                  : t('Not active · no revenue yet', '未激活 · 暂不计入收入')
                : t(`Remaining ${formatMoney(campaign.remaining_micros ?? 0)}`, `剩余 ${formatMoney(campaign.remaining_micros ?? 0)}`)}
            </span>
          </div>
          <div className="budget-revenue">
            <span>{t('Counts toward est. revenue', '计入预估收入')}</span>
            <strong>{formatMoney(campaign.revenue_micros)}</strong>
          </div>
        </div>
      </div>

      <div className="campaign-foot">
        <div className="campaign-note">
          {campaign.review_note ? (
            <>
              <IconShield size={14} />
              <span>
                {t('Review note:', '审核备注：')}<strong>{campaign.review_note}</strong>
              </span>
            </>
          ) : campaign.creative.review_note ? (
            <>
              <IconShield size={14} />
              <span>
                {t('Creative note:', '素材备注：')}<strong>{campaign.creative.review_note}</strong>
              </span>
            </>
          ) : (
            <>
              <IconClock size={14} />
              <span>{t('Submitted', '提交于')} {formatDateTime(campaign.created_at, lang)}</span>
            </>
          )}
        </div>
        <div className="campaign-actions">
          {campaign.status === 'pending_review' && campaign.creative.review_status === 'pending' ? (
            <button type="button" className="btn-sm btn-primary" onClick={onReview} data-testid="review-button">
              <IconShield size={14} />
              {t('Review creative', '审核素材')}
            </button>
          ) : null}
          {campaign.status === 'pending_review' && campaign.creative.review_status !== 'pending' ? (
            <button type="button" className="btn-sm btn-primary" onClick={onActivate} disabled={busy}>
              <IconPlay size={14} />
              {busy ? t('Working…', '处理中…') : t('Activate delivery', '激活投放')}
            </button>
          ) : null}
          {campaign.status === 'rejected' ? (
            <button type="button" className="btn-sm btn-primary" onClick={onReview}>
              <IconShield size={14} />
              {t('Re-review', '重新审核')}
            </button>
          ) : null}
          {campaign.status === 'paused' ? (
            <button type="button" className="btn-sm btn-primary" onClick={onActivate} disabled={busy}>
              <IconPlay size={14} />
              {busy ? t('Working…', '处理中…') : t('Activate delivery', '激活投放')}
            </button>
          ) : null}
          {campaign.status === 'active' ? (
            <button type="button" className="btn-sm btn-outline" onClick={onPause} disabled={busy}>
              <IconPause size={14} />
              {busy ? t('Working…', '处理中…') : t('Pause delivery', '暂停投放')}
            </button>
          ) : null}
          {campaign.status === 'exhausted' ? (
            <span className="row-ended">{t('Budget exhausted — auto-stopped', '预算已耗尽，自动停投')}</span>
          ) : null}
          {campaign.status === 'draft' ? <span className="row-ended">{t('Draft', '草稿待完善')}</span> : null}
        </div>
      </div>
    </article>
  );
}

interface ReviewModalProps {
  campaign: CampaignView;
  note: string;
  onNoteChange: (value: string) => void;
  autoActivate: boolean;
  onAutoActivateChange: (value: boolean) => void;
  error: string;
  submitting: 'approve' | 'reject' | null;
  onApprove: () => void;
  onReject: () => void;
  onClose: () => void;
}

function ReviewModal({
  campaign,
  note,
  onNoteChange,
  autoActivate,
  onAutoActivateChange,
  error,
  submitting,
  onApprove,
  onReject,
  onClose,
}: ReviewModalProps) {
  const { t, lang } = useI18n();
  const modalRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const modal = modalRef.current;
    if (!modal) return;
    const getFocusable = () =>
      Array.from(
        modal.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => el.offsetParent !== null);
    const timer = window.setTimeout(() => {
      const items = getFocusable();
      (items[0] ?? modal).focus();
    }, 0);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      const items = getFocusable();
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (event.shiftKey) {
        if (!active || active === first || !modal.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (!active || active === last || !modal.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    };
    modal.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timer);
      modal.removeEventListener('keydown', onKeyDown);
    };
  }, []);
  const landingHref = safeHttpUrl(campaign.creative.landing_url);
  const isRejectedBefore = campaign.status === 'rejected';
  const topics = campaign.topics ?? [];
  const topicsLabel = topics.length > 0 ? topicLabels(topics, lang).join(', ') : t('None (non-personalized only)', '无（仅非个性化）');

  return (
    <div
      className="modal-overlay"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={modalRef}
        className="review-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="review-title"
        data-testid="review-modal"
        tabIndex={-1}
      >
        <div className="modal-head">
          <div>
            <span className="section-kicker">
              {t('Order review', '订单审核')} · #{campaign.id}
            </span>
            <h2 id="review-title">
              {isRejectedBefore ? t('Re-review ad application', '重新审核广告申请') : t('Review ad application', '审核广告申请')}
            </h2>
          </div>
          <button
            type="button"
            className="modal-close"
            onClick={onClose}
            disabled={Boolean(submitting)}
            aria-label={t('Close review dialog', '关闭审核弹窗')}
          >
            <IconClose size={18} />
          </button>
        </div>

        <div className="modal-body">
          <div className="review-left">
            <span className="col-label">{t('Creative preview (shown above the composer)', '素材预览（将展示在输入框上方）')}</span>
            <div className="ad-card ad-card-static review-ad-preview">
              <div className="ad-main">
                <div className="ad-avatar" aria-hidden="true">
                  <span>{getInitial(campaign.advertiser.name)}</span>
                </div>
                <div className="ad-body">
                  <div className="ad-meta">
                    <span className="ad-badge">{t('Ad', '广告')}</span>
                    <span className="ad-advertiser">{campaign.advertiser.name}</span>
                  </div>
                  <div className="ad-title">{campaign.creative.title}</div>
                  <p className="ad-desc">{campaign.creative.description}</p>
                </div>
              </div>
              <div className="ad-actions">
                <span className="ad-cta">
                  <span className="ad-cta-label">{campaign.creative.cta_text}</span>
                  <IconExternal size={12} />
                </span>
              </div>
              <div className="ad-footer">
                <span className="ad-why-static">
                  <IconInfo size={12} />
                  {t('Why this ad?', '为什么看到这个广告？')}
                </span>
                <span className="ad-why-short">
                  {topics.length > 0
                    ? t(`Matched topics: ${topicsLabel} (opted-in users only)`, `匹配主题：${topicsLabel}（仅同意用户）`)
                    : t('Non-personalized · placement & language only', '非个性化 · 仅按广告位与语言展示')}
                </span>
              </div>
            </div>

            <div className="review-landing">
              <span className="col-label">{t('Landing page URL', '落地页 URL')}</span>
              {landingHref ? (
                <a href={landingHref} target="_blank" rel="noopener noreferrer">
                  <IconLink size={14} />
                  <span>{campaign.creative.landing_url}</span>
                  <IconExternal size={13} />
                </a>
              ) : (
                <span className="landing-invalid">
                  <IconAlert size={14} /> {t('Invalid landing URL; cannot be served', '落地页地址不合法，无法投放')}
                </span>
              )}
            </div>

            <div className="review-info-grid">
              <div>
                <small>{t('Advertiser', '广告主')}</small>
                <strong>{campaign.advertiser.name}</strong>
                <span>{campaign.advertiser.contact}</span>
              </div>
              <div>
                <small>{t('Objective', '投放目标')}</small>
                <strong>{campaign.objective}</strong>
                <span>{t('Ads never enter AI answers', '广告不进入 AI 回答')}</span>
              </div>
              <div>
                <small>{t('Billing', '计费方式')}</small>
                <strong>{billingLong(campaign.billing_model, lang)}</strong>
                <span>{unitPriceLabel(campaign.billing_model, campaign.unit_price_micros, lang)}</span>
              </div>
              <div>
                <small>{t('Budget / contract', '预算 / 合同')}</small>
                <strong>{formatMoney(campaign.budget_micros)}</strong>
                <span>
                  {campaign.billing_model === 'flat'
                    ? t(`Flat contract ${formatMoney(campaign.unit_price_micros)}`, `包期合同价 ${formatMoney(campaign.unit_price_micros)}`)
                    : t(
                        `Est. ${formatNumber(campaign.estimates.estimated_impressions, lang)} impressions / ${formatNumber(campaign.estimates.estimated_clicks, lang)} clicks`,
                        `预估 ${formatNumber(campaign.estimates.estimated_impressions, lang)} 曝光 / ${formatNumber(campaign.estimates.estimated_clicks, lang)} 点击`,
                      )}
                </span>
              </div>
              <div>
                <small>{t('Flight', '投放排期')}</small>
                <strong>
                  {campaign.start_date} → {campaign.end_date}
                </strong>
                <span>
                  {t(
                    `${campaign.flight_days} days · ${campaign.in_flight ? 'currently in flight' : 'currently out of flight'}`,
                    `共 ${campaign.flight_days} 天 · ${campaign.in_flight ? '当前在投放期内' : '当前不在投放期内'}`,
                  )}
                </span>
              </div>
              <div>
                <small>{t('Placement', '投放位置')}</small>
                <strong>{t('Above the chat composer', '聊天输入框上方')}</strong>
                <span>
                  {deviceLabels(campaign.target_devices, lang)} · {t('Weight', '权重')} {campaign.weight}
                </span>
              </div>
              <div className="review-info-topics">
                <small>{t('Topic targeting', '主题定向')}</small>
                <strong data-testid="review-topics">{topicsLabel}</strong>
                <span>
                  {topics.length > 0
                    ? t('Shown only to opted-in users with matching chat topics', '仅展示给主动同意且对话主题匹配的用户')
                    : t('Shown to everyone as a non-personalized ad', '面向所有访客的非个性化广告')}
                </span>
              </div>
            </div>

            {campaign.creative.review_note || campaign.review_note ? (
              <div className="review-history-note">
                <strong>{t('Previous review note', '历史审核备注')}</strong>
                <span>{campaign.creative.review_note || campaign.review_note}</span>
              </div>
            ) : null}
          </div>

          <div className="review-right">
            <div className="review-decision">
              <span className="col-label">{t('Decision', '审核决定')}</span>
              <label className="review-note-label" htmlFor="review-note">
                {t('Review note / rejection reason', '审核备注 / 驳回原因')}
                <span>{note.length}/300</span>
              </label>
              <textarea
                id="review-note"
                className="review-note"
                rows={5}
                value={note}
                onChange={(event) => onNoteChange(event.target.value.slice(0, 300))}
                placeholder={t(
                  'Optional for approval; required for rejection — explain what the advertiser should fix.',
                  '通过时选填；驳回时必填，请说明具体原因，方便广告主修改后重新提交。',
                )}
                disabled={Boolean(submitting)}
                data-testid="review-note"
              />
              <label className={`review-check${submitting ? ' is-disabled' : ''}`}>
                <input
                  type="checkbox"
                  checked={autoActivate}
                  onChange={(event) => onAutoActivateChange(event.target.checked)}
                  disabled={Boolean(submitting)}
                />
                <span>
                  <strong>{t('Activate immediately after approval', '通过后立即激活投放')}</strong>
                  <small>
                    {t(
                      'Uncheck to approve the creative only and keep the campaign pending for manual activation.',
                      '取消勾选则仅通过素材审核，保留为待审核，之后可手动激活。',
                    )}
                  </small>
                </span>
              </label>

              {error ? (
                <div className="review-error" role="alert">
                  <IconAlert size={15} />
                  {error}
                </div>
              ) : null}

              <div className="review-guidelines">
                <strong>{t('Review checklist', '审核清单')}</strong>
                <ul>
                  <li>
                    <IconCheck size={13} />{' '}
                    {t('Headline and description are plain text with no exaggerated or misleading claims', '标题与描述为纯文本，无夸大或误导性承诺')}
                  </li>
                  <li>
                    <IconCheck size={13} /> {t('Landing page is http/https and reachable', '落地页为 http/https 地址且可正常访问')}
                  </li>
                  <li>
                    <IconCheck size={13} />{' '}
                    {t('Creative fits the developer audience and never interferes with AI answers', '素材内容与开发者场景相关，不干扰 AI 回答')}
                  </li>
                  <li>
                    <IconCheck size={13} />{' '}
                    {t('Topic targeting (if any) is relevant and compliant', '主题定向（如有）相关且合规')}
                  </li>
                </ul>
              </div>
            </div>

            <div className="review-actions">
              <button
                type="button"
                className="btn-approve"
                onClick={onApprove}
                disabled={Boolean(submitting)}
                data-testid="approve-button"
              >
                {submitting === 'approve' ? (
                  <span className="spinner spinner-sm" aria-hidden="true" />
                ) : (
                  <IconCheckCircle size={17} />
                )}
                {submitting === 'approve'
                  ? t('Approving…', '正在通过…')
                  : autoActivate
                    ? t('Approve & activate', '通过审核并激活')
                    : t('Approve', '通过审核')}
              </button>
              <button
                type="button"
                className="btn-reject"
                onClick={onReject}
                disabled={Boolean(submitting)}
                data-testid="reject-button"
              >
                {submitting === 'reject' ? (
                  <span className="spinner spinner-sm" aria-hidden="true" />
                ) : (
                  <IconXCircle size={17} />
                )}
                {submitting === 'reject' ? t('Rejecting…', '正在驳回…') : t('Reject application', '驳回申请')}
              </button>
              <button type="button" className="btn-cancel" onClick={onClose} disabled={Boolean(submitting)}>
                {t('Cancel', '取消')}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

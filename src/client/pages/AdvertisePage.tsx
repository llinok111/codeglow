import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  IconArrowUpRight,
  IconCheck,
  IconCheckCircle,
  IconClock,
  IconExternal,
  IconInfo,
  IconMegaphone,
  IconShield,
  IconSparkles,
} from '../components/Icons.js';
import { SubpageShell } from '../components/SubpageShell.js';
import { api, ApiError } from '../lib/api.js';
import {
  addDaysToDate,
  billingShort,
  clientTzOffsetMinutes,
  formatMoney,
  formatNumber,
  formatPercent,
  todayLocalDate,
} from '../lib/format.js';
import { useI18n } from '../lib/i18n.js';
import { TOPIC_OPTIONS, topicLabel } from '../lib/topics.js';

type BillingModel = 'cpm' | 'cpc' | 'flat';

interface Quote {
  billing_model: BillingModel;
  currency: string;
  flight_days: number;
  unit_price_micros: number;
  quote_micros: number;
  budget_micros: number | null;
  minimum_budget_micros: number;
  suggested_budget_micros: number | null;
  estimated_impressions: number;
  estimated_clicks: number;
  benchmark_ctr: number;
  valid: boolean;
  errors: Record<string, string>;
}

interface ApplicationCampaign {
  id: string;
  name: string;
  status: string;
  billing_model: BillingModel;
  budget_micros: number;
  unit_price_micros: number;
  start_date: string;
  end_date: string;
  flight_days: number;
  topics?: string[];
  advertiser: { id: string; name: string; contact: string };
  creative: {
    title: string;
    description: string;
    cta_text: string;
    landing_url: string;
    review_status: string;
  };
  estimates: { estimated_impressions: number; estimated_clicks: number };
}

interface FormState {
  advertiser_name: string;
  contact: string;
  objective: string;
  billing_model: BillingModel;
  budget: string;
  start_date: string;
  end_date: string;
  title: string;
  description: string;
  cta_text: string;
  landing_url: string;
  icon_url: string;
  topics: string[];
}

const MAX_TOPICS = 5;
const OBJECTIVES_EN = ['Sign-ups', 'Product trial', 'Brand awareness', 'App installs', 'Campaign promotion', 'Other'];
const OBJECTIVES_ZH = ['获取注册', '产品试用', '品牌曝光', '下载安装', '活动推广', '其他'];

export function AdvertisePage() {
  const { t, lang } = useI18n();

  const objectives = useMemo(() => (lang === 'zh' ? OBJECTIVES_ZH : OBJECTIVES_EN), [lang]);

  const billingOptions = useMemo(
    () => [
      {
        value: 'cpm' as const,
        name: 'CPM',
        price: t('$4.00 / 1,000 impressions', '$4.00 / 千次曝光'),
        hint: t('Billed per impression · best for brand awareness', '按曝光扣费，适合品牌曝光'),
      },
      {
        value: 'cpc' as const,
        name: 'CPC',
        price: t('$0.40 / click', '$0.40 / 次点击'),
        hint: t('Billed per click · best for sign-ups', '按点击扣费，适合获取注册'),
      },
      {
        value: 'flat' as const,
        name: t('Flat', '包期'),
        price: t('$399 / 30 days', '$399 / 30 天'),
        hint: t('Fixed contract price, prorated per day', '固定合同价，按天折算'),
      },
    ],
    [t],
  );

  const makeDefaultForm = useCallback((): FormState => {
    const today = todayLocalDate();
    return {
      advertiser_name: '',
      contact: '',
      objective: lang === 'zh' ? '获取注册' : 'Sign-ups',
      billing_model: 'cpm',
      budget: '500',
      start_date: today,
      end_date: addDaysToDate(today, 29),
      title: '',
      description: '',
      cta_text: lang === 'zh' ? '了解详情' : 'Learn more',
      landing_url: '',
      icon_url: '',
      topics: [],
    };
  }, [lang]);

  const [form, setForm] = useState<FormState>(makeDefaultForm);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [generalError, setGeneralError] = useState('');
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(true);
  const [quoteRequestError, setQuoteRequestError] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState<{ application: ApplicationCampaign; quote: Quote } | null>(null);
  const formRef = useRef<HTMLFormElement | null>(null);
  const successRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const base = t('Advertise with CodeGlow', '广告投放申请 · 码光');
    document.title = base;
    return () => {
      document.title = t('CodeGlow — AI Coding Assistant', '码光 · AI 编程助手');
    };
  }, [t]);

  useEffect(() => {
    // Keep the selected objective in sync with the UI language instead of leaving a stale
    // label from the other language in form state while the select shows the translated option.
    setForm((prev) => {
      const index = OBJECTIVES_EN.indexOf(prev.objective);
      const zhIndex = index >= 0 ? index : OBJECTIVES_ZH.indexOf(prev.objective);
      if (zhIndex < 0) return prev;
      const next = objectives[zhIndex];
      return next === prev.objective ? prev : { ...prev, objective: next };
    });
  }, [objectives]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setQuoteLoading(true);
      setQuoteRequestError(false);
      api<{ quote: Quote }>('/api/advertise/quote', {
        method: 'POST',
        body: {
          billing_model: form.billing_model,
          budget: form.budget.trim() === '' ? undefined : form.budget.trim(),
          start_date: form.start_date,
          end_date: form.end_date,
          tz_offset_minutes: clientTzOffsetMinutes(),
        },
        signal: controller.signal,
      })
        .then((res) => {
          setQuote(res.quote);
          setQuoteLoading(false);
        })
        .catch((err) => {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          setQuoteLoading(false);
          setQuoteRequestError(true);
        });
    }, 180);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [form.billing_model, form.budget, form.start_date, form.end_date]);

  const setField = useCallback(<K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
    setGeneralError('');
  }, []);

  const toggleTopic = (key: string) => {
    setForm((prev) => {
      const selected = prev.topics.includes(key);
      if (!selected && prev.topics.length >= MAX_TOPICS) return prev;
      return {
        ...prev,
        topics: selected ? prev.topics.filter((item) => item !== key) : [...prev.topics, key],
      };
    });
    setErrors((prev) => {
      if (!prev.topics) return prev;
      const next = { ...prev };
      delete next.topics;
      return next;
    });
    setGeneralError('');
  };

  const selectBilling = (model: BillingModel) => {
    setForm((prev) => {
      if (prev.billing_model === model) return prev;
      let budget = prev.budget;
      if (model === 'flat') budget = '399';
      else if (prev.billing_model === 'flat') budget = model === 'cpm' ? '500' : '300';
      return { ...prev, billing_model: model, budget };
    });
    setErrors((prev) => {
      const next = { ...prev };
      delete next.budget;
      delete next.billing_model;
      return next;
    });
    setGeneralError('');
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setGeneralError('');
    setErrors({});
    try {
      const res = await api<{ application: ApplicationCampaign; quote: Quote }>('/api/advertise/applications', {
        method: 'POST',
        body: {
          ...form,
          budget: form.budget.trim(),
          icon_url: form.icon_url.trim() || undefined,
          tz_offset_minutes: clientTzOffsetMinutes(),
        },
      });
      setSuccess(res);
      window.setTimeout(() => {
        successRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fields ?? {});
        setGeneralError(err.message);
        const firstField = Object.keys(err.fields ?? {})[0];
        if (firstField) {
          window.setTimeout(() => {
            const element = formRef.current?.querySelector<HTMLElement>(`[name="${firstField}"]`);
            element?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            element?.focus({ preventScroll: true });
          }, 60);
        }
      } else {
        setGeneralError(t('Submission failed. Please try again.', '提交失败，请稍后重试'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const resetForAnother = () => {
    setSuccess(null);
    setForm(makeDefaultForm());
    setErrors({});
    setGeneralError('');
    setQuote(null);
    window.setTimeout(() => {
      formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  const quoteErrors = useMemo(() => {
    if (!quote || quote.valid) return [];
    return Object.values(quote.errors);
  }, [quote]);

  const flatQuoteDollars =
    quote && quote.billing_model === 'flat' && quote.suggested_budget_micros
      ? String(Math.round(quote.suggested_budget_micros / 1_000_000))
      : null;

  const fieldError = (key: keyof FormState | string) =>
    errors[key] ? (
      <span className="field-error" role="alert">
        {errors[key]}
      </span>
    ) : null;

  const footer = (
    <footer className="subpage-footer">
      <span>{t('CodeGlow · AI coding assistant × direct-sold ad slot', '码光 CodeGlow · AI 编程助手 × 直客广告位')}</span>
      <span className="subpage-footer-links">
        {t(
          'Ads are separate from AI answers and never change AI responses.',
          '广告与 AI 回答相互独立，绝不会改变 AI 的回答。',
        )}
        <a href="/privacy">{t('Privacy Policy', '隐私政策')}</a>
        <a href="/terms">{t('Terms of Service', '服务条款')}</a>
        <a href="/privacy-settings">{t('Privacy settings', '隐私设置')}</a>
      </span>
    </footer>
  );

  return (
    <SubpageShell
      active="advertise"
      nav="compact"
      className="advertise-page"
      cta={
        <a className="nav-cta" href="#apply">
          {t('Book a slot', '立即投放')}
          <IconArrowUpRight size={15} />
        </a>
      }
      footer={footer}
    >
      <main className="advertise-layout">
        <section className="advertise-hero">
          <span className="eyebrow-pill">
            <IconMegaphone size={14} />
            {t('Direct-sold ad slot · Developer audience', '直客广告位 · 开发者受众')}
          </span>
          <h1>
            {t('Put your developer product', '让开发者产品，')}
            <br />
            {t('in front of ', '出现在工程师的')}
            <em>{t('engineers.', '输入框上方')}</em>
          </h1>
          <p className="hero-lead">
            {t(
              'CodeGlow turns the ad into a clearly labeled card directly above the chat composer: an always-visible Ad badge, never mixed into AI answers, and never changing AI responses. Direct bookings, human review, transparent billing.',
              '码光把广告做成对话输入框正上方的一张清晰卡片：醒目的「广告」标识、不打断心流、绝不混入 AI 回答，也绝不改变 AI 的回答。直客下单、人工审核、透明计费。',
            )}
          </p>

          <div className="slot-preview" aria-label={t('Ad slot preview', '广告位示意')}>
            <div className="slot-preview-head">
              <span className="slot-preview-dots">
                <i />
                <i />
                <i />
              </span>
              <span>{t('Ad slot preview · chat workspace', '广告位示意 · 聊天工作台')}</span>
            </div>
            <div className="slot-preview-body">
              <div className="fake-msg fake-msg-ai">
                <span className="fake-avatar">{t('C', '码')}</span>
                <div>
                  <i style={{ width: '46%' }} />
                  <i style={{ width: '78%' }} />
                  <i style={{ width: '62%' }} />
                </div>
              </div>
              <div className="fake-msg fake-msg-user">
                <i style={{ width: '38%' }} />
              </div>
              <div className="ad-card ad-card-static" aria-hidden="true">
                <div className="ad-main">
                  <div className="ad-avatar">
                    <span>N</span>
                  </div>
                  <div className="ad-body">
                    <div className="ad-meta">
                      <span className="ad-badge">{t('Ad', '广告')}</span>
                      <span className="ad-advertiser">Nimbus Cloud</span>
                    </div>
                    <div className="ad-title">Nimbus Cloud: 2 vCPU / 4 GB servers from $5/mo</div>
                    <p className="ad-desc">Elastic cloud servers for developers with usage-based billing.</p>
                  </div>
                </div>
                <div className="ad-actions">
                  <span className="ad-cta">
                    <span className="ad-cta-label">{t('Claim offer', '领取优惠')}</span>
                    <IconExternal size={12} />
                  </span>
                </div>
                <div className="ad-footer">
                  <span className="ad-why-static">
                    <IconInfo size={12} />
                    {t('Why this ad?', '为什么看到这个广告？')}
                  </span>
                  <span className="ad-why-short">
                    {t('Non-personalized · placement & language only', '非个性化 · 仅按广告位与语言展示')}
                  </span>
                </div>
              </div>
              <div className="fake-composer">
                <span>{t('Ask a coding question…', '描述你的编程问题…')}</span>
                <b>{t('Send', '发送')}</b>
              </div>
            </div>
            <div className="slot-preview-caption">
              {t(
                'The ad card is separate from the message stream and fixed directly above the composer',
                '广告卡片独立于消息流，固定在输入框正上方',
              )}
            </div>
          </div>

          <div className="trust-row">
            <div className="trust-item">
              <span className="trust-icon">
                <IconShield size={18} />
              </span>
              <div>
                <strong>{t('Non-personalized by default', '默认非个性化')}</strong>
                <small>{t('Placement and language only', '仅按广告位与语言匹配')}</small>
              </div>
            </div>
            <div className="trust-item">
              <span className="trust-icon">
                <IconCheckCircle size={18} />
              </span>
              <div>
                <strong>{t('Consent-gated personalization', '同意式个性化')}</strong>
                <small>{t('Topic targeting only after explicit opt-in', '仅对主动同意的用户按主题匹配')}</small>
              </div>
            </div>
            <div className="trust-item">
              <span className="trust-icon">
                <IconSparkles size={18} />
              </span>
              <div>
                <strong>{t('Human review, budget caps', '人工审核，预算可控')}</strong>
                <small>{t('Three billing models, auto stop on budget', '三种计费，预算耗尽自动停投')}</small>
              </div>
            </div>
          </div>

          <div className="rate-section">
            <div className="section-kicker">{t('Rate card (USD)', '参考刊例价（美元）')}</div>
            <div className="rate-grid">
              {billingOptions.map((option) => (
                <div className="rate-card" key={option.value}>
                  <span className="rate-name">{option.name}</span>
                  <strong>{option.price}</strong>
                  <p>{option.hint}</p>
                </div>
              ))}
            </div>
            <p className="rate-note">
              {t(
                'Estimates use a historical average CTR of 1.5%; actual results vary. Flat plans are prorated from $399 / 30 days and rounded up to the nearest dollar. Minimum budgets: $40 CPM, $25 CPC.',
                '预估效果按历史平均点击率 1.5% 估算，实际以投放数据为准；包期按 30 天 $399 折算并向上取整到美元。最低预算：CPM $40、CPC $25。',
              )}
            </p>
          </div>

          <ol className="process-steps">
            <li>
              <span>01</span>
              <div>
                <strong>{t('Submit an application', '提交申请')}</strong>
                <small>{t('Budget, schedule, creative, optional topics', '填写预算、排期、素材与可选主题')}</small>
              </div>
            </li>
            <li>
              <span>02</span>
              <div>
                <strong>{t('Human review', '人工审核')}</strong>
                <small>{t('Feedback within 1 business day', '1 个工作日内反馈结果')}</small>
              </div>
            </li>
            <li>
              <span>03</span>
              <div>
                <strong>{t('Go live', '激活上线')}</strong>
                <small>{t('Shown in the chat workspace once approved', '通过后展示在聊天页')}</small>
              </div>
            </li>
            <li>
              <span>04</span>
              <div>
                <strong>{t('Reporting & billing', '数据与结算')}</strong>
                <small>{t('Impressions and clicks in real time', '曝光点击实时可查')}</small>
              </div>
            </li>
          </ol>
        </section>

        <section className="advertise-form-wrap" id="apply" aria-label={t('Ad application form', '广告投放申请')}>
          {success ? (
            <div className="success-card" ref={successRef} data-testid="application-success">
              <div className="success-top">
                <span className="success-icon">
                  <IconCheck size={30} />
                </span>
                <span className="success-kicker">
                  {t('Application ID', '申请编号')} · {success.application.id}
                </span>
                <h2>{t('Submitted — pending review', '提交成功，等待审核')}</h2>
                <p>
                  {t(
                    `We received the ad application from "${success.application.advertiser.name}". Our team reviews the creative and landing page within 1 business day; once approved and activated, the ad appears above the chat composer.`,
                    `我们已收到「${success.application.advertiser.name}」的广告投放申请。运营人员会在 1 个工作日内完成素材与落地页审核，通过并激活后，广告将出现在聊天输入框上方。`,
                  )}
                </p>
              </div>

              <div className="success-summary">
                <div>
                  <small>{t('Advertiser', '广告主')}</small>
                  <strong>{success.application.advertiser.name}</strong>
                  <span>{success.application.advertiser.contact}</span>
                </div>
                <div>
                  <small>{t('Billing', '计费方式')}</small>
                  <strong>{billingShort(success.application.billing_model, lang)}</strong>
                  <span>
                    {success.application.billing_model === 'flat'
                      ? t('Flat contract price', '包期固定合同价')
                      : t('Charged within budget', '预算内自动扣费')}
                  </span>
                </div>
                <div>
                  <small>{t('Reference quote', '参考报价')}</small>
                  <strong>{formatMoney(success.quote.quote_micros)}</strong>
                  <span>
                    {success.quote.billing_model === 'flat'
                      ? t(`${success.quote.flight_days}-day flat plan`, `${success.quote.flight_days} 天包期`)
                      : t(`Budget ${formatMoney(success.application.budget_micros)}`, `预算 ${formatMoney(success.application.budget_micros)}`)}
                  </span>
                </div>
                <div>
                  <small>{t('Flight', '投放周期')}</small>
                  <strong className="success-period">
                    <span className="date-chip">{success.application.start_date}</span>
                    <span className="period-sep">{t('to', '至')}</span>
                    <span className="date-chip">{success.application.end_date}</span>
                  </strong>
                  <span>{t(`${success.application.flight_days} days total`, `共 ${success.application.flight_days} 天`)}</span>
                </div>
                <div>
                  <small>{t('Est. impressions', '预估曝光')}</small>
                  <strong>{formatNumber(success.quote.estimated_impressions, lang)}</strong>
                  <span>{t('Based on CPM estimate', '按 CPM 千次曝光估算')}</span>
                </div>
                <div>
                  <small>{t('Est. clicks', '预估点击')}</small>
                  <strong>{formatNumber(success.quote.estimated_clicks, lang)}</strong>
                  <span>{t(`At ${formatPercent(success.quote.benchmark_ctr, 1)} CTR`, `按 CTR ${formatPercent(success.quote.benchmark_ctr, 1)} 估算`)}</span>
                </div>
                <div>
                  <small>{t('Topic targeting', '主题定向')}</small>
                  <strong>
                    {success.application.topics && success.application.topics.length > 0
                      ? success.application.topics.map((key) => topicLabel(key, lang)).join(', ')
                      : t('None', '无')}
                  </strong>
                  <span>
                    {success.application.topics && success.application.topics.length > 0
                      ? t('Opted-in users only', '仅对同意个性化的用户投放')
                      : t('Non-personalized only', '仅非个性化投放')}
                  </span>
                </div>
              </div>

              <div className="success-creative">
                <div className="success-creative-head">
                  <span className="ad-badge">{t('Ad', '广告')}</span>
                  <span>{t('Creative preview (pending review)', '待审核素材预览')}</span>
                </div>
                <strong>{success.application.creative.title}</strong>
                <p>{success.application.creative.description}</p>
                <div className="success-creative-foot">
                  <span className="ad-cta ad-cta-static">
                    {success.application.creative.cta_text}
                    <IconExternal size={12} />
                  </span>
                  <span className="success-url">{success.application.creative.landing_url}</span>
                </div>
              </div>

              <ol className="success-timeline">
                <li className="is-done">
                  <span className="timeline-dot">
                    <IconCheck size={12} />
                  </span>
                  <strong>{t('Submitted', '已提交')}</strong>
                  <small>{t('Application entered the order pool', '申请信息已进入订单池')}</small>
                </li>
                <li className="is-current">
                  <span className="timeline-dot">
                    <IconClock size={12} />
                  </span>
                  <strong>{t('Creative review', '素材审核中')}</strong>
                  <small>{t('Waiting for admin approval', '等待管理员审核通过')}</small>
                </li>
                <li>
                  <span className="timeline-dot" />
                  <strong>{t('Activate', '激活上线')}</strong>
                  <small>{t('Delivery starts after approval', '通过后开始投放')}</small>
                </li>
                <li>
                  <span className="timeline-dot" />
                  <strong>{t('Delivery & billing', '投放与结算')}</strong>
                  <small>{t('Impressions and clicks appear in the dashboard', '曝光点击实时计入看板')}</small>
                </li>
              </ol>

              <div className="success-demo-note">
                <strong>{t('Demo tip', '演示提示')}</strong>
                <span>
                  {t(
                    'Open the Admin console, sign in with the admin token, and review this application (approval activates it automatically). Refresh the chat page to see your ad.',
                    '前往管理后台，使用管理员令牌审核这条申请（通过后自动激活）；回到聊天页刷新，即可看到你的广告。',
                  )}
                </span>
              </div>

              <div className="success-actions">
                <button type="button" className="btn-primary" onClick={resetForAnother}>
                  {t('Submit another application', '再提交一条申请')}
                </button>
                <a className="btn-secondary" href="/">
                  {t('Back to chat', '返回聊天工作台')}
                </a>
                <a className="btn-text" href="/admin">
                  {t('Open Admin console', '前往管理后台')}
                  <IconExternal size={13} />
                </a>
              </div>
            </div>
          ) : (
            <form className="apply-card" ref={formRef} onSubmit={handleSubmit} noValidate data-testid="advertise-form">
              <div className="apply-head">
                <div>
                  <span className="section-kicker">{t('Ad application', '广告投放申请')}</span>
                  <h2>{t('Book the composer-top ad slot', '预订输入框上方广告位')}</h2>
                </div>
                <span className="apply-badge">
                  <IconShield size={13} />
                  {t('Human review', '人工审核')}
                </span>
              </div>
              <p className="apply-sub">
                {t(
                  'Fill in the details below to submit an application. Status becomes "Pending review". No account and no online payment required.',
                  '填写以下信息提交申请，提交后状态为「待审核」。无需注册账号，也无需在线支付。',
                )}
              </p>

              {generalError ? (
                <div className="form-alert" role="alert">
                  {generalError}
                  {Object.keys(errors).length > 0
                    ? t(' Please check the highlighted fields.', '，请检查标红的字段。')
                    : ''}
                </div>
              ) : null}

              <fieldset className="form-section">
                <legend>
                  <span>01</span> {t('Advertiser', '广告主信息')}
                </legend>
                <div className="form-grid-2">
                  <div className="field">
                    <label htmlFor="advertiser_name">
                      {t('Advertiser name', '广告主名称')} <em>*</em>
                    </label>
                    <input
                      id="advertiser_name"
                      name="advertiser_name"
                      type="text"
                      value={form.advertiser_name}
                      onChange={(event) => setField('advertiser_name', event.target.value)}
                      placeholder={t('Company or product name', '公司、团队或产品名称')}
                      maxLength={40}
                      aria-invalid={Boolean(errors.advertiser_name)}
                    />
                    {fieldError('advertiser_name')}
                  </div>
                  <div className="field">
                    <label htmlFor="contact">
                      {t('Contact', '联系方式')} <em>*</em>
                    </label>
                    <input
                      id="contact"
                      name="contact"
                      type="text"
                      value={form.contact}
                      onChange={(event) => setField('contact', event.target.value)}
                      placeholder={t('Email or phone', '邮箱或手机号')}
                      maxLength={80}
                      aria-invalid={Boolean(errors.contact)}
                    />
                    {fieldError('contact')}
                  </div>
                </div>
                <div className="field">
                  <label htmlFor="objective">
                    {t('Campaign objective', '投放目标')} <em>*</em>
                  </label>
                  <select
                    id="objective"
                    name="objective"
                    value={form.objective}
                    onChange={(event) => setField('objective', event.target.value)}
                    aria-invalid={Boolean(errors.objective)}
                  >
                    {objectives.map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </select>
                  {fieldError('objective')}
                </div>
              </fieldset>

              <fieldset className="form-section">
                <legend>
                  <span>02</span> {t('Campaign plan', '投放计划')}
                </legend>
                <div className="field">
                  <label>
                    {t('Billing model', '计费方式')} <em>*</em>
                  </label>
                  <div className="billing-options" role="radiogroup" aria-label={t('Billing model', '计费方式')}>
                    {billingOptions.map((option) => {
                      const active = form.billing_model === option.value;
                      return (
                        <button
                          key={option.value}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          className={`billing-option${active ? ' is-active' : ''}`}
                          onClick={() => selectBilling(option.value)}
                          data-testid={`billing-${option.value}`}
                        >
                          <span className="billing-radio" aria-hidden="true" />
                          <strong>{option.name}</strong>
                          <span className="billing-price">{option.price}</span>
                          <small>{option.hint}</small>
                        </button>
                      );
                    })}
                  </div>
                  {fieldError('billing_model')}
                </div>

                <div className="form-grid-2">
                  <div className="field">
                    <label htmlFor="budget">
                      {t('Budget (USD)', '预算（美元）')} <em>*</em>
                    </label>
                    <div className="input-affix">
                      <span>$</span>
                      <input
                        id="budget"
                        name="budget"
                        type="text"
                        inputMode="decimal"
                        value={form.budget}
                        onChange={(event) => setField('budget', event.target.value)}
                        placeholder={t('e.g. 500', '例如 500')}
                        aria-invalid={Boolean(errors.budget)}
                      />
                    </div>
                    <span className="field-hint">
                      {form.billing_model === 'flat'
                        ? t(
                            'Flat budget cannot be lower than the prorated contract price',
                            '包期预算不能低于按天折算的合同价',
                          )
                        : t(
                            'Minimum budgets: $40 CPM / $25 CPC. Spending stops automatically when the budget runs out.',
                            'CPM / CPC 最低预算 $40 / $25，预算耗尽自动停投',
                          )}
                    </span>
                    {fieldError('budget')}
                  </div>
                  <div className="field">
                    <label htmlFor="start_date">
                      {t('Start date', '投放开始日期')} <em>*</em>
                    </label>
                    <input
                      id="start_date"
                      name="start_date"
                      type="date"
                      value={form.start_date}
                      onChange={(event) => setField('start_date', event.target.value)}
                      aria-invalid={Boolean(errors.start_date)}
                    />
                    {fieldError('start_date')}
                  </div>
                </div>
                <div className="form-grid-2">
                  <div className="field">
                    <label htmlFor="end_date">
                      {t('End date', '投放结束日期')} <em>*</em>
                    </label>
                    <input
                      id="end_date"
                      name="end_date"
                      type="date"
                      value={form.end_date}
                      min={form.start_date}
                      onChange={(event) => setField('end_date', event.target.value)}
                      aria-invalid={Boolean(errors.end_date)}
                    />
                    {fieldError('end_date')}
                  </div>
                  <div className="field field-static">
                    <label>{t('Placement', '投放位置')}</label>
                    <div className="static-value">
                      <span className="ad-badge">{t('Ad', '广告')}</span>
                      <span>{t('Above the chat composer', '聊天输入框上方')}</span>
                      <code className="mono-chip">chat_top_banner</code>
                    </div>
                    <span className="field-hint">
                      {t('Desktop + mobile · non-personalized by default', '桌面端 + 移动端 · 默认非个性化')}
                    </span>
                  </div>
                </div>

                <div className="field topic-field">
                  <div className="label-row">
                    <label>{t('Topic targeting (optional)', '主题定向（可选）')}</label>
                    <span className="char-count">
                      {form.topics.length}/{MAX_TOPICS}
                    </span>
                  </div>
                  <p className="field-hint topic-hint">
                    {t(
                      'Topic-targeted ads are shown only to users who opted in to personalized ads and whose recent chat topics match. Leave empty to run as a non-personalized ad (placement and language only). We never share conversation text with advertisers.',
                      '选择主题后，广告只会展示给主动同意个性化广告且最近对话主题匹配的用户；留空则仅按广告位与语言做非个性化投放。我们绝不会向广告主共享对话原文。',
                    )}
                  </p>
                  <div className="topic-grid" role="group" aria-label={t('Topic targeting', '主题定向')}>
                    {TOPIC_OPTIONS.map((topic) => {
                      const checked = form.topics.includes(topic.key);
                      const disabled = !checked && form.topics.length >= MAX_TOPICS;
                      return (
                        <label
                          key={topic.key}
                          className={`topic-check${checked ? ' is-checked' : ''}${disabled ? ' is-disabled' : ''}`}
                        >
                          <input
                            type="checkbox"
                            name="topics"
                            value={topic.key}
                            checked={checked}
                            disabled={disabled}
                            onChange={() => toggleTopic(topic.key)}
                            data-testid={`topic-${topic.key}`}
                          />
                          <span>{topicLabel(topic.key, lang)}</span>
                        </label>
                      );
                    })}
                  </div>
                  {fieldError('topics')}
                </div>

                <div className={`quote-panel${quote && !quote.valid ? ' has-errors' : ''}`} data-testid="quote-panel">
                  <div className="quote-head">
                    <span>{t('Reference quote & estimated results', '参考报价与预估效果')}</span>
                    {quoteLoading ? (
                      <span className="quote-status">
                        <span className="spinner spinner-xs" aria-hidden="true" /> {t('Calculating', '计算中')}
                      </span>
                    ) : quote && quote.valid ? (
                      <span className="quote-status is-ok">
                        <IconCheckCircle size={14} /> {t('Ready to submit', '方案可提交')}
                      </span>
                    ) : (
                      <span className="quote-status is-warn">{t('Adjust your plan', '请调整方案')}</span>
                    )}
                  </div>
                  {quoteRequestError ? (
                    <p className="quote-request-error">
                      {t('Quote service is temporarily unavailable; you can still submit.', '报价服务暂时不可用，仍可直接提交申请。')}
                    </p>
                  ) : null}
                  {quote ? (
                    <>
                      <div className="quote-grid">
                        <div className="quote-main">
                          <small>
                            {quote.billing_model === 'flat'
                              ? t('Flat contract price (reference)', '包期合同价（参考报价）')
                              : t('Reference quote (charged within budget)', '参考报价（预算内实扣）')}
                          </small>
                          <strong>{formatMoney(quote.quote_micros)}</strong>
                          <span>
                            {quote.billing_model === 'flat'
                              ? t(
                                  `Prorated for ${quote.flight_days || '—'} days · standard rate $399 / 30 days`,
                                  `按 ${quote.flight_days || '—'} 天折算 · 30 天标准价 $399`,
                                )
                              : t(
                                  `${billingShort(quote.billing_model, lang)} unit price ${formatMoney(quote.unit_price_micros)}`,
                                  `${billingShort(quote.billing_model, lang)} 单价 ${formatMoney(quote.unit_price_micros)}`,
                                )}
                          </span>
                        </div>
                        <div className="quote-stat">
                          <small>{t('Est. impressions', '预估曝光')}</small>
                          <strong>{formatNumber(quote.estimated_impressions, lang)}</strong>
                          <span>{t('impressions', '次')}</span>
                        </div>
                        <div className="quote-stat">
                          <small>{t('Est. clicks', '预估点击')}</small>
                          <strong>{formatNumber(quote.estimated_clicks, lang)}</strong>
                          <span>
                            {t('clicks', '次')} · {t('at', '按')} CTR {formatPercent(quote.benchmark_ctr, 1)}
                          </span>
                        </div>
                      </div>
                      {flatQuoteDollars && form.budget.trim() !== flatQuoteDollars ? (
                        <button
                          type="button"
                          className="quote-fill-btn"
                          onClick={() => setField('budget', flatQuoteDollars)}
                        >
                          {t(
                            `Fill flat reference quote $${formatNumber(Number(flatQuoteDollars), lang)}`,
                            `填入包期参考报价 $${formatNumber(Number(flatQuoteDollars), lang)}`,
                          )}
                        </button>
                      ) : null}
                      {quoteErrors.length > 0 ? (
                        <ul className="quote-errors">
                          {quoteErrors.map((message) => (
                            <li key={message}>{message}</li>
                          ))}
                        </ul>
                      ) : null}
                    </>
                  ) : (
                    <div className="quote-placeholder">
                      {t('Calculating a reference quote from your budget and schedule…', '正在根据预算与排期计算参考报价…')}
                    </div>
                  )}
                  <p className="quote-note">
                    {t(
                      'Estimates use a historical average CTR of 1.5%; actual results vary. Flat plans are not charged per impression or click.',
                      '预估曝光/点击基于历史平均 CTR 1.5% 估算，实际以投放数据为准；包期不按曝光或点击扣费。',
                    )}
                  </p>
                </div>
              </fieldset>

              <fieldset className="form-section">
                <legend>
                  <span>03</span> {t('Creative', '广告素材')}
                </legend>
                <div className="field">
                  <div className="label-row">
                    <label htmlFor="title">
                      {t('Ad headline', '广告标题')} <em>*</em>
                    </label>
                    <span className="char-count">{form.title.length}/40</span>
                  </div>
                  <input
                    id="title"
                    name="title"
                    type="text"
                    value={form.title}
                    onChange={(event) => setField('title', event.target.value)}
                    placeholder={t('e.g. Nimbus Cloud: 40% off new accounts', '例如：云杉云新客专享 3 折起')}
                    maxLength={40}
                    aria-invalid={Boolean(errors.title)}
                  />
                  {fieldError('title')}
                </div>
                <div className="field">
                  <div className="label-row">
                    <label htmlFor="description">
                      {t('Ad description', '广告描述')} <em>*</em>
                    </label>
                    <span className="char-count">{form.description.length}/120</span>
                  </div>
                  <textarea
                    id="description"
                    name="description"
                    rows={2}
                    value={form.description}
                    onChange={(event) => setField('description', event.target.value)}
                    placeholder={t(
                      'Audience, key benefit, or offer (6–120 characters)',
                      '补充目标人群、核心卖点或优惠信息（6–120 个字符）',
                    )}
                    maxLength={120}
                    aria-invalid={Boolean(errors.description)}
                  />
                  {fieldError('description')}
                </div>
                <div className="form-grid-2">
                  <div className="field">
                    <div className="label-row">
                      <label htmlFor="cta_text">
                        {t('CTA text', 'CTA 按钮文案')} <em>*</em>
                      </label>
                      <span className="char-count">{form.cta_text.length}/12</span>
                    </div>
                    <input
                      id="cta_text"
                      name="cta_text"
                      type="text"
                      value={form.cta_text}
                      onChange={(event) => setField('cta_text', event.target.value)}
                      placeholder={t('e.g. Learn more', '例如：了解详情')}
                      maxLength={12}
                      aria-invalid={Boolean(errors.cta_text)}
                    />
                    {fieldError('cta_text')}
                  </div>
                  <div className="field">
                    <label htmlFor="icon_url">{t('Icon URL (optional)', '图标 URL（可选）')}</label>
                    <input
                      id="icon_url"
                      name="icon_url"
                      type="url"
                      value={form.icon_url}
                      onChange={(event) => setField('icon_url', event.target.value)}
                      placeholder={t('https://… (optional)', 'https://…（可选）')}
                      aria-invalid={Boolean(errors.icon_url)}
                    />
                    {fieldError('icon_url')}
                  </div>
                </div>
                <div className="field">
                  <label htmlFor="landing_url">
                    {t('Landing page URL', '落地页 URL')} <em>*</em>
                  </label>
                  <input
                    id="landing_url"
                    name="landing_url"
                    type="url"
                    value={form.landing_url}
                    onChange={(event) => setField('landing_url', event.target.value)}
                    placeholder="https://example.com/your-landing-page"
                    aria-invalid={Boolean(errors.landing_url)}
                  />
                  <span className="field-hint">
                    {t(
                      'Only http:// or https:// URLs are accepted; clicks are tracked and redirected with a 302.',
                      '仅支持 http:// 或 https:// 地址；用户点击 CTA 后将通过点击跟踪链接 302 跳转。',
                    )}
                  </span>
                  {fieldError('landing_url')}
                </div>
                <div className="creative-note">
                  <IconShield size={15} />
                  {t(
                    'All ad copy is rendered as plain text. Submissions are reviewed manually and never shown until approved and activated.',
                    '所有广告文案均以纯文本展示；提交后由人工审核，审核通过并激活前不会展示。',
                  )}
                </div>
              </fieldset>

              <button type="submit" className="submit-btn" disabled={submitting} data-testid="submit-application">
                {submitting ? (
                  <>
                    <span className="spinner spinner-sm" aria-hidden="true" />
                    {t('Submitting…', '正在提交申请…')}
                  </>
                ) : (
                  <>
                    {t('Submit application', '提交投放申请')}
                    <IconArrowUpRight size={17} />
                  </>
                )}
              </button>
              <p className="apply-footnote">
                {t(
                  'By submitting you confirm the ad content is truthful and lawful, and agree that rejected applications may be returned for edits. This demo does not process real payments.',
                  '提交即表示你确认广告内容真实合法，并同意平台在审核不通过时退回修改。演示环境不会产生真实扣款。',
                )}
              </p>
            </form>
          )}
        </section>
      </main>
    </SubpageShell>
  );
}

import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../lib/i18n.js';
import { usePrivacy } from '../lib/privacy.js';
import { IconClose } from './Icons.js';

const HIDE_KEY = 'cg_consent_banner_hidden_v1';
const CHAT_RESERVE_GAP = 4;

function hiddenForVisit(): boolean {
  try {
    return window.sessionStorage.getItem(HIDE_KEY) === '1';
  } catch {
    return false;
  }
}

export function ConsentBanner() {
  const { t } = useI18n();
  const { consent, gpc, saveConsent } = usePrivacy();
  const [hidden, setHidden] = useState(() => hiddenForVisit());
  const [customizing, setCustomizing] = useState(false);
  const [personalization, setPersonalization] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const bannerRef = useRef<HTMLDivElement | null>(null);
  const customizePanelRef = useRef<HTMLDivElement | null>(null);
  const visible = consent === null && !gpc && !hidden;

  useEffect(() => {
    if (!visible) return;
    const root = document.documentElement;
    const banner = bannerRef.current;
    const header = document.querySelector<HTMLElement>('.chat-header');
    const dock = document.querySelector<HTMLElement>('.composer-dock');
    const messages = document.querySelector<HTMLElement>('.messages-scroll');
    const syncHeight = () => {
      const height = banner ? Math.ceil(banner.getBoundingClientRect().height) : 0;
      root.style.setProperty('--consent-banner-h', `${height}px`);
    };
    // The banner may never grow taller than the space left after the chat header, the
    // messages padding, and the composer dock (ad card + composer + disclaimer), so the
    // fixed banner always stops above the dock even when Customize is expanded.
    const syncReserve = () => {
      if (!header || !dock) {
        root.style.setProperty('--consent-banner-reserve', '16px');
        return;
      }
      const headerHeight = header.getBoundingClientRect().height;
      const dockHeight = dock.getBoundingClientRect().height;
      let messagesPadding = 0;
      if (messages) {
        const styles = window.getComputedStyle(messages);
        messagesPadding = (parseFloat(styles.paddingTop) || 0) + (parseFloat(styles.paddingBottom) || 0);
      }
      const reserve = Math.ceil(headerHeight + dockHeight + messagesPadding + CHAT_RESERVE_GAP);
      root.style.setProperty('--consent-banner-reserve', `${reserve}px`);
    };
    root.classList.add('has-consent-banner');
    syncReserve();
    syncHeight();
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        syncReserve();
        syncHeight();
      });
      for (const target of [banner, header, dock]) {
        if (target) observer.observe(target, { box: 'border-box' });
      }
    } else {
      window.addEventListener('resize', syncHeight);
    }
    window.addEventListener('resize', syncReserve);
    return () => {
      root.classList.remove('has-consent-banner');
      root.style.removeProperty('--consent-banner-h');
      root.style.removeProperty('--consent-banner-reserve');
      observer?.disconnect();
      window.removeEventListener('resize', syncHeight);
      window.removeEventListener('resize', syncReserve);
    };
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    const banner = bannerRef.current;
    if (!banner) return;
    if (!customizing) {
      banner.scrollTop = 0;
      return;
    }
    // On a short viewport the expanded banner scrolls internally; bring the Customize
    // panel (toggle + Save) to the top of the scroll area so the controls are visible.
    const panel = customizePanelRef.current;
    if (!panel) return;
    const bannerTop = banner.getBoundingClientRect().top;
    const panelOffset = panel.getBoundingClientRect().top - bannerTop + banner.scrollTop;
    const paddingTop = parseFloat(window.getComputedStyle(banner).paddingTop) || 0;
    banner.scrollTop = Math.max(0, panelOffset - paddingTop);
  }, [customizing, visible]);

  if (!visible) return null;

  const choose = async (choice: 'accept_all' | 'reject_non_essential' | 'custom', value: boolean) => {
    if (saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      const saved = await saveConsent(choice, value);
      if (!saved) {
        setSaveError(t('Could not save your choice. Please try again.', '保存失败，请稍后重试。'));
      }
    } finally {
      setSaving(false);
    }
  };

  const hideForVisit = () => {
    try {
      window.sessionStorage.setItem(HIDE_KEY, '1');
    } catch {
      // ignore storage errors
    }
    setHidden(true);
  };

  return (
    <div
      ref={bannerRef}
      className="consent-banner"
      role="dialog"
      aria-modal="false"
      aria-labelledby="consent-title"
      tabIndex={0}
      data-testid="consent-banner"
    >
      <div className="consent-inner">
        <button
          type="button"
          className="consent-close"
          onClick={hideForVisit}
          aria-label={t('Hide privacy banner for this visit', '本次访问隐藏隐私横幅')}
          title={t('Hide for this visit (does not save a choice)', '本次访问隐藏（不代表同意）')}
          data-testid="consent-hide"
        >
          <IconClose size={15} />
        </button>
        <span className="consent-kicker">{t('Your privacy choices', '你的隐私选择')}</span>
        <h2 id="consent-title">{t('We value your privacy', '我们重视你的隐私')}</h2>
        <p className="consent-lead">
          {t(
            'We show ads to keep CodeGlow free. Strictly necessary storage is always on for ad delivery, frequency capping, billing, and fraud prevention (no third parties). Personalized ads are off by default; with your consent we use topic tags from your chats — never chat text — to choose ads. Change anytime.',
            '我们通过展示广告让 CodeGlow 保持免费。严格必需的存储始终启用，用于广告投放、频次控制、计费与防欺诈（无第三方）。个性化广告默认关闭；经你同意后，我们会使用对话中提取的主题标签（不存储聊天原文）来选择广告，可随时更改。',
          )}
        </p>

        {customizing ? (
          <div ref={customizePanelRef} className="consent-customize" data-testid="consent-customize-panel">
            <div className="consent-purpose consent-purpose-locked">
              <div className="consent-purpose-head">
                <strong>{t('Strictly necessary', '严格必需')}</strong>
                <span className="consent-pill">{t('Always on', '始终启用')}</span>
              </div>
              <p>
                {t(
                  'Used for ad delivery, frequency capping, billing accuracy, and fraud prevention. No third-party cookies, pixels, or tracking.',
                  '用于广告投放、频次控制、计费准确与防欺诈。不使用第三方 Cookie、像素或追踪。',
                )}
              </p>
            </div>
            <label className="consent-purpose consent-toggle-row">
              <span>
                <strong>{t('Personalized ads', '个性化广告')}</strong>
                <small>
                  {t(
                    'Use topic tags from my conversations to choose ads. We extract tags such as "Databases" from your recent chats; we do not store your messages for ads. Topic tags expire after 24 hours and you can change this anytime.',
                    '使用对话中提取的主题标签选择广告（如“数据库”）。我们只保存主题标签，不保存聊天原文；主题标签 24 小时后过期，可随时更改。',
                  )}
                </small>
              </span>
              <input
                type="checkbox"
                checked={personalization}
                onChange={(event) => setPersonalization(event.target.checked)}
                disabled={saving}
                data-testid="consent-personalization-toggle"
                aria-label={t('Use my chat topics to personalize ads', '使用我的对话主题个性化广告')}
              />
            </label>
            <button
              type="button"
              className="consent-btn consent-save"
              onClick={() => void choose('custom', personalization)}
              disabled={saving}
              data-testid="consent-save"
            >
              {t('Save choices', '保存选择')}
            </button>
          </div>
        ) : null}

        {saveError ? (
          <div className="consent-error" role="alert" data-testid="consent-error">
            {saveError}
          </div>
        ) : null}

        <div className="consent-actions">
          <button
            type="button"
            className="consent-btn"
            onClick={() => void choose('accept_all', true)}
            disabled={saving}
            data-testid="consent-accept"
          >
            {t('Accept all', '全部接受')}
          </button>
          <button
            type="button"
            className="consent-btn"
            onClick={() => void choose('reject_non_essential', false)}
            disabled={saving}
            data-testid="consent-reject"
          >
            {t('Reject non-essential', '拒绝非必要')}
          </button>
          <button
            type="button"
            className="consent-btn"
            onClick={() => setCustomizing((value) => !value)}
            aria-expanded={customizing}
            disabled={saving}
            data-testid="consent-customize"
          >
            {t('Customize', '自定义')}
          </button>
        </div>

        <div className="consent-links">
          <a href="/privacy" data-testid="consent-privacy-link">
            {t('Privacy Policy', '隐私政策')}
          </a>
          <span aria-hidden="true">·</span>
          <a href="/terms" data-testid="consent-terms-link">
            {t('Terms of Service', '服务条款')}
          </a>
          <span aria-hidden="true">·</span>
          <a href="/privacy-settings">{t('Privacy settings', '隐私设置')}</a>
        </div>
      </div>
    </div>
  );
}

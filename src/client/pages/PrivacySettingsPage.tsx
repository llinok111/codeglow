import { useCallback, useEffect, useState } from 'react';
import { IconAlert, IconCheckCircle, IconShield } from '../components/Icons.js';
import { SubpageShell } from '../components/SubpageShell.js';
import { ThemeSwitch } from '../components/ThemeSwitch.js';
import { formatDateTime } from '../lib/format.js';
import { useI18n } from '../lib/i18n.js';
import {
  CONSENT_VERSION,
  fetchPrivacyState,
  getAdSessionId,
  usePrivacy,
  type PrivacyStateResponse,
} from '../lib/privacy.js';
import { topicLabels } from '../lib/topics.js';

export function PrivacySettingsPage() {
  const { t, lang } = useI18n();
  const { consent, gpc, effectivePersonalization, adRefreshKey, saveConsent, deleteData } = usePrivacy();

  const [serverState, setServerState] = useState<PrivacyStateResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [actionMessage, setActionMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const refreshState = useCallback(async () => {
    try {
      const state = await fetchPrivacyState(getAdSessionId());
      setServerState(state);
    } catch {
      setServerState(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    document.title = t('Privacy settings · CodeGlow', '隐私设置 · CodeGlow');
    return () => {
      document.title = t('CodeGlow — AI Coding Assistant', 'CodeGlow · AI 编程助手');
    };
  }, [t]);

  useEffect(() => {
    void refreshState();
  }, [refreshState, adRefreshKey]);

  const handleToggle = async (next: boolean) => {
    if (gpc || saving) return;
    setSaving(true);
    setActionMessage(null);
    try {
      const saved = await saveConsent('custom', next);
      if (!saved) {
        setActionMessage({
          type: 'error',
          text: t('Could not save your choice. Please try again.', '保存失败，请稍后重试。'),
        });
        await refreshState();
        return;
      }
      setActionMessage({
        type: 'success',
        text: next
          ? t(
              'Personalized ads are on. We will use up to five topic tags from your recent messages for up to 24 hours.',
              '已开启个性化广告：我们会从你最近的消息中提取至多 5 个主题标签，保存不超过 24 小时。',
            )
          : t(
              'Personalized ads are off. Your stored topic tags were deleted immediately.',
              '已关闭个性化广告，并立即删除了已保存的主题标签。',
            ),
      });
      await refreshState();
    } catch {
      setActionMessage({
        type: 'error',
        text: t('Could not save your choice. Please try again.', '保存失败，请稍后重试。'),
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDoNotSell = async () => {
    if (saving) return;
    setSaving(true);
    setActionMessage(null);
    try {
      const saved = await saveConsent('reject_non_essential', false);
      if (!saved) {
        setActionMessage({
          type: 'error',
          text: t('Could not save your choice. Please try again.', '保存失败，请稍后重试。'),
        });
        await refreshState();
        return;
      }
      setActionMessage({
        type: 'success',
        text: t(
          'We do not sell or share your personal information. Personalized ads are off and stored topic tags were deleted.',
          '我们不会出售或共享你的个人信息。已关闭个性化广告并删除已保存的主题标签。',
        ),
      });
      await refreshState();
    } catch {
      setActionMessage({
        type: 'error',
        text: t('Could not save your choice. Please try again.', '保存失败，请稍后重试。'),
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (saving) return;
    setSaving(true);
    setActionMessage(null);
    try {
      await deleteData();
      setServerState(null);
      setActionMessage({
        type: 'success',
        text: t(
          'Deleted: your consent record and stored topic tags were removed. The consent banner will appear again on your next visit.',
          '已删除：同意记录与已存主题标签均已清除，下次访问会重新出现同意横幅。',
        ),
      });
      await refreshState();
    } catch {
      setActionMessage({
        type: 'error',
        text: t('Could not delete your ad data. Please try again.', '删除广告数据失败，请稍后重试。'),
      });
    } finally {
      setSaving(false);
    }
  };

  const topics = serverState?.topics ?? [];
  const localConsent = consent;
  const effectiveStatus = gpc ? false : effectivePersonalization;
  const consentChoice = serverState?.consent?.choice ?? localConsent?.choice ?? null;
  const consentUpdatedAt =
    serverState?.consent?.updated_at ?? (localConsent ? new Date(localConsent.updatedAt).toISOString() : null);
  const choiceLabel =
    consentChoice === 'accept_all'
      ? t('Accept all', '全部接受')
      : consentChoice === 'reject_non_essential'
        ? t('Reject non-essential', '拒绝非必要')
        : consentChoice === 'custom'
          ? t('Customized', '自定义')
          : t('Not decided yet', '尚未选择');

  return (
    <SubpageShell active="settings" nav="compact" className="legal-page">
      <main className="legal-main" data-testid="privacy-settings-page">
        <div className="legal-hero">
          <span className="section-kicker">{t('Privacy', '隐私')}</span>
          <h1>{t('Privacy settings', '隐私设置')}</h1>
          <p className="legal-meta">
            {t(
              'Control personalized ads and the topic tags stored for ad delivery.',
              '控制个性化广告与用于投放的标签数据。',
            )}
          </p>
        </div>

        {actionMessage ? (
          <div
            className={`privacy-action-message tone-${actionMessage.type}`}
            role="status"
            data-testid="privacy-action-message"
          >
            {actionMessage.type === 'success' ? <IconCheckCircle size={17} /> : <IconAlert size={17} />}
            <span>{actionMessage.text}</span>
          </div>
        ) : null}

        <div className="privacy-settings-grid">
          <section className="settings-card">
            <div className="settings-card-head">
              <div>
                <h2>{t('Personalized ads', '个性化广告')}</h2>
                <p>
                  {t(
                    'When on, we extract up to 5 allowlisted topic tags from your last 3 user messages after an assistant reply and keep them for up to 24 hours. Raw messages are never stored for ads.',
                    '开启后，我们会在助手回复后从你最近 3 条用户消息中提取至多 5 个白名单主题标签，保存不超过 24 小时；对话原文绝不会为广告而存储。',
                  )}
                </p>
              </div>
              <label className={`switch${gpc ? ' is-disabled' : ''}`}>
                <input
                  type="checkbox"
                  role="switch"
                  aria-checked={effectiveStatus}
                  checked={effectiveStatus}
                  disabled={gpc || saving}
                  onChange={(event) => void handleToggle(event.target.checked)}
                  data-testid="personalization-toggle"
                  aria-label={t('Personalized ads', '个性化广告')}
                />
                <span className="switch-track" aria-hidden="true">
                  <span className="switch-thumb" />
                </span>
              </label>
            </div>

            <div className="settings-status-row">
              <span
                className={`status-pill tone-${effectiveStatus ? 'green' : 'gray'}`}
                data-testid="personalization-status"
              >
                {effectiveStatus ? t('Personalized ads: On', '个性化广告：已开启') : t('Personalized ads: Off', '个性化广告：已关闭')}
              </span>
              {gpc ? (
                <span className="gpc-note" data-testid="gpc-status">
                  <IconShield size={14} />
                  {t(
                    'Global Privacy Control detected — personalized ads are off.',
                    '检测到 Global Privacy Control 信号，个性化广告已强制关闭。',
                  )}
                </span>
              ) : (
                <span className="gpc-note" data-testid="gpc-status">
                  {t('Global Privacy Control: not detected', 'Global Privacy Control：未检测到')}
                </span>
              )}
            </div>
            {gpc ? (
              <p className="settings-hint">
                {t(
                  'To enable personalized ads, change your browser or extension GPC setting first. We honor GPC as a binding opt-out.',
                  '如需开启个性化广告，请先修改浏览器或扩展的 GPC 设置；我们将 GPC 视为具有约束力的退出信号。',
                )}
              </p>
            ) : null}

            <dl className="settings-meta">
              <div>
                <dt>{t('Current choice', '当前选择')}</dt>
                <dd>{choiceLabel}</dd>
              </div>
              <div>
                <dt>{t('Consent version', '同意版本')}</dt>
                <dd>{serverState?.consent?.consent_version ?? CONSENT_VERSION}</dd>
              </div>
              <div>
                <dt>{t('Last updated', '最近更新')}</dt>
                <dd>{consentUpdatedAt ? formatDateTime(consentUpdatedAt, lang) : t('Never', '尚未记录')}</dd>
              </div>
            </dl>
          </section>

          <section className="settings-card" data-testid="appearance-card">
            <div className="settings-card-head">
              <div>
                <h2>{t('Appearance', '外观')}</h2>
                <p>
                  {t(
                    'Choose light, dark, or match your system setting. Your preference is saved on this device.',
                    '选择浅色、深色或跟随系统设置，偏好保存在本机。',
                  )}
                </p>
              </div>
            </div>
            <div className="appearance-row">
              <ThemeSwitch variant="full" />
            </div>
          </section>

          <section className="settings-card">
            <div className="settings-card-head">
              <div>
                <h2>{t('Stored topic tags', '已存主题标签')}</h2>
                <p>
                  {t(
                    'These are the only ad-personalization signals kept for your current session. They expire automatically.',
                    '这是当前会话为广告个性化保留的唯一信号，到期会自动清除。',
                  )}
                </p>
              </div>
            </div>
            {loading ? (
              <p className="settings-hint">{t('Loading…', '加载中…')}</p>
            ) : topics.length > 0 ? (
              <div className="privacy-topic-tags" data-testid="privacy-topics">
                {topics.map((topic) => (
                  <span key={topic} className="topic-tag">
                    {topicLabels([topic], lang)[0] ?? topic}
                  </span>
                ))}
              </div>
            ) : (
              <p className="settings-hint" data-testid="privacy-topics">
                {t(
                  'No topic tags are stored for this session. Chat with personalized ads on to generate tags, or sensitive topics will suppress them.',
                  '当前会话没有保存任何主题标签。开启个性化广告并与助手对话后会生成标签；若涉及敏感话题则不会保存。',
                )}
              </p>
            )}
            {serverState?.topics_expires_at ? (
              <p className="settings-hint">
                {t(
                  `Expires at ${formatDateTime(serverState.topics_expires_at, lang)} (24-hour TTL).`,
                  `将于 ${formatDateTime(serverState.topics_expires_at, lang)} 过期（24 小时有效期）。`,
                )}
              </p>
            ) : null}
            <ul className="settings-list">
              <li>
                {t(
                  'Sensitive topics (health, religion, politics, race, sexual orientation, minors, gambling, and similar) discard all tags.',
                  '涉及敏感话题（健康、宗教、政治、种族、性取向、未成年人、赌博等）时会丢弃全部标签。',
                )}
              </li>
              <li>
                {t(
                  'Withdrawing consent deletes stored topic tags immediately.',
                  '撤回同意会立即删除已存主题标签。',
                )}
              </li>
              <li>
                {t(
                  'Only allowlisted topic keys and an expiry timestamp are stored — never message text.',
                  '只保存白名单主题键与过期时间，绝不保存消息原文。',
                )}
              </li>
            </ul>
          </section>

          <section className="settings-card">
            <div className="settings-card-head">
              <div>
                <h2>{t('Your privacy choices', '你的隐私权利')}</h2>
                <p>
                  {t(
                    'We do not sell or share your personal information. Use these controls at any time; they take effect immediately.',
                    '我们不会出售或共享你的个人信息。你可以随时使用以下控制，立即生效。',
                  )}
                </p>
              </div>
            </div>
            <div className="settings-actions">
              <button
                type="button"
                className="btn-sm btn-outline"
                onClick={() => void handleDoNotSell()}
                disabled={saving}
                data-testid="do-not-sell"
              >
                {t('Do Not Sell or Share My Personal Information', '不要出售或共享我的个人信息')}
              </button>
              <button
                type="button"
                className="btn-sm btn-danger-outline"
                onClick={() => void handleDelete()}
                disabled={saving}
                data-testid="delete-ad-data"
              >
                {t('Delete my ad data', '删除我的广告数据')}
              </button>
            </div>
            <p className="settings-hint">
              {t(
                'Delete my ad data removes your consent record and stored topic tags for this session. Your browser tab keeps a random session id only until it is closed.',
                '“删除我的广告数据”会删除当前会话的同意记录与已存主题标签；浏览器标签页只保留随机会话 ID，关闭即失效。',
              )}
            </p>
          </section>

          <section className="settings-card">
            <div className="settings-card-head">
              <div>
                <h2>{t('How ad data is used', '广告数据如何使用')}</h2>
                <p>
                  {t(
                    'Ads are served by our self-hosted server from manually reviewed direct advertisers. No third-party ad networks or tracking pixels are loaded.',
                    '广告由自建服务器从人工审核的直客素材中投放，不加载任何第三方广告网络或追踪像素。',
                  )}
                </p>
              </div>
            </div>
            <ul className="settings-list">
              <li>
                {t(
                  'Before you choose, no paid ads are shown — only a house ad or nothing.',
                  '在你做出选择前，只展示 house 自有推广或不展示付费广告。',
                )}
              </li>
              <li>
                {t(
                  'Ad events (impressions, clicks) are used for frequency capping, billing, and aggregate reporting.',
                  '曝光与点击等广告事件用于频控、计费与汇总统计。',
                )}
              </li>
              <li>
                {t(
                  'Non-personalized ads use only placement, language, device class, and frequency capping.',
                  '非个性化广告只使用广告位、语言、设备类型与频次控制。',
                )}
              </li>
              <li>
                {t(
                  'Operational logs never contain chat content, tokens, session identifiers, or query strings.',
                  '运行日志不包含对话内容、令牌、会话标识或查询参数。',
                )}
              </li>
            </ul>
            <div className="settings-policy-links">
              <a href="/privacy">{t('Read the Privacy Policy', '阅读隐私政策')}</a>
              <a href="/terms">{t('Terms of Service', '服务条款')}</a>
              <span className="policy-version">
                {t(`Policy version ${serverState?.consent?.consent_version ?? CONSENT_VERSION}`, `政策版本 ${serverState?.consent?.consent_version ?? CONSENT_VERSION}`)}
              </span>
            </div>
          </section>
        </div>
      </main>
    </SubpageShell>
  );
}

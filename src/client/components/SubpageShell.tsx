import type { ReactNode } from 'react';
import { LanguageSwitch, useI18n } from '../lib/i18n.js';
import { LogoMark } from './Icons.js';

export type SubpageActive = 'privacy' | 'terms' | 'settings' | 'advertise' | 'admin';

export function SubpageShell({
  children,
  active,
  nav = 'full',
  tagline,
  beforeActions,
  cta,
  footer,
  className,
}: {
  children: ReactNode;
  active?: SubpageActive;
  nav?: 'full' | 'compact';
  tagline?: string;
  beforeActions?: ReactNode;
  cta?: ReactNode;
  footer?: ReactNode | false;
  className?: string;
}) {
  const { t } = useI18n();
  const linkClass = (key: SubpageActive) => (active === key ? 'is-active' : undefined);
  return (
    <div className={`subpage${className ? ` ${className}` : ''}`}>
      <header className="subpage-nav">
        <a className="brand" href="/" aria-label={t('CodeGlow home', '码光首页')}>
          <LogoMark size={30} />
          <span className="brand-text">
            <strong>{t('CodeGlow', '码光')}</strong>
            <small>{t('AI coding assistant', 'AI 编程助手')}</small>
          </span>
        </a>
        {tagline ? (
          <>
            <span className="subpage-divider" aria-hidden="true" />
            <span className="subpage-tagline">{tagline}</span>
          </>
        ) : null}
        <nav className="subpage-links" aria-label={t('Main navigation', '主导航')}>
          <a href="/">{t('Chat', '聊天')}</a>
          <a href="/advertise" className={linkClass('advertise')}>
            {t('Advertise', '广告合作')}
          </a>
          <a href="/admin" className={linkClass('admin')}>
            {t('Admin', '管理后台')}
          </a>
          {nav === 'full' ? (
            <>
              <a href="/privacy" className={linkClass('privacy')}>
                {t('Privacy', '隐私')}
              </a>
              <a href="/terms" className={linkClass('terms')}>
                {t('Terms', '条款')}
              </a>
            </>
          ) : null}
        </nav>
        <div className="subpage-nav-actions">
          {beforeActions}
          <LanguageSwitch />
          {cta}
        </div>
      </header>

      {children}

      {footer === false ? null : footer ?? (
        <footer className="subpage-footer">
          <span>
            © {new Date().getFullYear()} [Company Name] · {t('CodeGlow AI coding assistant', 'CodeGlow AI 编程助手')}
          </span>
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
      )}
    </div>
  );
}

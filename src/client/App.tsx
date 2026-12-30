import { useEffect } from 'react';
import { LogoMark } from './components/Icons.js';
import { useI18n } from './lib/i18n.js';
import { AdminPage } from './pages/AdminPage.js';
import { AdvertisePage } from './pages/AdvertisePage.js';
import { ChatPage } from './pages/ChatPage.js';
import { PrivacyPolicyPage } from './pages/PrivacyPolicyPage.js';
import { PrivacySettingsPage } from './pages/PrivacySettingsPage.js';
import { TermsPage } from './pages/TermsPage.js';

function currentPath(): string {
  const raw = window.location.pathname.replace(/\/+$/, '');
  return raw === '' ? '/' : raw;
}

function NotFoundPage() {
  const { t } = useI18n();
  useEffect(() => {
    document.title = t('Page not found · CodeGlow', '页面不存在 · CodeGlow');
    return () => {
      document.title = t('CodeGlow — AI Coding Assistant', 'CodeGlow · AI 编程助手');
    };
  }, [t]);
  return (
    <div className="notfound-page">
      <div className="notfound-card">
        <LogoMark size={46} />
        <span className="section-kicker">404</span>
        <h1>{t('This page does not exist', '这个页面不存在')}</h1>
        <p>
          {t(
            'The address you visited has no matching page. Head back to the chat workspace, or check Advertise and Admin.',
            '你访问的地址没有对应的页面。可以回到聊天工作台，或查看广告合作与管理后台。',
          )}
        </p>
        <div className="notfound-actions">
          <a className="btn-primary" href="/">
            {t('Back to chat workspace', '返回聊天工作台')}
          </a>
          <a className="btn-secondary" href="/advertise">
            {t('Advertise', '广告合作')}
          </a>
          <a className="btn-secondary" href="/admin">
            {t('Admin', '管理后台')}
          </a>
        </div>
      </div>
    </div>
  );
}

export function App() {
  const path = currentPath();
  if (path === '/') return <ChatPage />;
  if (path === '/advertise') return <AdvertisePage />;
  if (path === '/admin') return <AdminPage />;
  if (path === '/privacy') {
    if (window.location.hash === '#settings') return <PrivacySettingsPage />;
    return <PrivacyPolicyPage />;
  }
  if (path === '/terms') return <TermsPage />;
  if (path === '/privacy-settings' || path === '/settings/privacy') return <PrivacySettingsPage />;
  return <NotFoundPage />;
}

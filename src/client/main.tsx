import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.js';
import { I18nProvider } from './lib/i18n.js';
import { PrivacyProvider } from './lib/privacy.js';
import { initTheme, ThemeProvider } from './lib/theme.js';
import './styles/main.css';

initTheme();

const container = document.getElementById('root');
if (!container) {
  throw new Error('Root element #root was not found');
}

createRoot(container).render(
  <StrictMode>
    <ThemeProvider>
      <I18nProvider>
        <PrivacyProvider>
          <App />
        </PrivacyProvider>
      </I18nProvider>
    </ThemeProvider>
  </StrictMode>,
);

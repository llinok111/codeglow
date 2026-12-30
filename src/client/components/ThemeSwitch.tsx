import type { ReactNode } from 'react';
import { useI18n } from '../lib/i18n.js';
import { useTheme, type ThemePref } from '../lib/theme.js';
import { IconMonitor, IconMoon, IconSun } from './Icons.js';

export function ThemeSwitch({ variant = 'compact' }: { variant?: 'compact' | 'full' }) {
  const { t } = useI18n();
  const { pref, setPref } = useTheme();

  const options: Array<{ value: ThemePref; label: string; icon: ReactNode }> = [
    { value: 'light', label: t('Light', '浅色'), icon: <IconSun size={14} /> },
    { value: 'dark', label: t('Dark', '深色'), icon: <IconMoon size={14} /> },
    { value: 'system', label: t('System', '跟随系统'), icon: <IconMonitor size={14} /> },
  ];

  return (
    <div
      className={`theme-switch theme-switch-${variant}`}
      role="group"
      aria-label={t('Appearance', '外观')}
      data-testid="theme-switch"
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className={pref === option.value ? 'is-active' : ''}
          onClick={() => setPref(option.value)}
          aria-pressed={pref === option.value}
          title={option.label}
          data-testid={`theme-${option.value}`}
        >
          {option.icon}
          <span>{option.label}</span>
        </button>
      ))}
    </div>
  );
}

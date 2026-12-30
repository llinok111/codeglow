import type { BillingModel, CampaignStatus } from '../../server/types.js';
import type { Lang } from './i18n.js';

function localeOf(lang: Lang): string {
  return lang === 'zh' ? 'zh-CN' : 'en-US';
}

export function formatNumber(value: number, lang: Lang = 'en'): string {
  if (!Number.isFinite(value)) return '0';
  return new Intl.NumberFormat(localeOf(lang)).format(Math.round(value));
}

export function formatMoney(micros: number | null | undefined): string {
  if (micros === null || micros === undefined || !Number.isFinite(micros)) return '—';
  const usd = micros / 1_000_000;
  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Math.abs(usd));
  return `${usd < 0 ? '-' : ''}$${formatted}`;
}

export function formatUsd(value: number | null | undefined, digits = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(Math.abs(value));
  return `${value < 0 ? '-' : ''}$${formatted}`;
}

export function formatPercent(ratio: number, digits = 2): string {
  if (!Number.isFinite(ratio)) return `${(0).toFixed(digits)}%`;
  return `${(ratio * 100).toFixed(digits)}%`;
}

export function billingShort(model: BillingModel, lang: Lang = 'en'): string {
  if (model === 'cpm') return 'CPM';
  if (model === 'cpc') return 'CPC';
  return lang === 'zh' ? '包期' : 'Flat';
}

export function billingLong(model: BillingModel, lang: Lang = 'en'): string {
  if (model === 'cpm') return lang === 'zh' ? 'CPM · 按千次曝光' : 'CPM · per 1,000 impressions';
  if (model === 'cpc') return lang === 'zh' ? 'CPC · 按点击' : 'CPC · per click';
  return lang === 'zh' ? '包期 · 固定合同价' : 'Flat · fixed contract price';
}

export function unitPriceLabel(model: BillingModel, unitPriceMicros: number, lang: Lang = 'en'): string {
  if (model === 'cpm') return `${formatMoney(unitPriceMicros)} / ${lang === 'zh' ? '千次曝光' : '1,000 impressions'}`;
  if (model === 'cpc') return `${formatMoney(unitPriceMicros)} / ${lang === 'zh' ? '次点击' : 'click'}`;
  return `${formatMoney(unitPriceMicros)} / ${lang === 'zh' ? '包期合同' : 'flat contract'}`;
}

export interface StatusMeta {
  label: string;
  tone: 'amber' | 'green' | 'slate' | 'red' | 'purple' | 'gray';
}

export function statusMeta(status: CampaignStatus, lang: Lang = 'en'): StatusMeta {
  const map: Record<CampaignStatus, StatusMeta> =
    lang === 'zh'
      ? {
          draft: { label: '草稿', tone: 'gray' },
          pending_review: { label: '待审核', tone: 'amber' },
          active: { label: '投放中', tone: 'green' },
          paused: { label: '已暂停', tone: 'slate' },
          rejected: { label: '已驳回', tone: 'red' },
          exhausted: { label: '预算耗尽', tone: 'purple' },
        }
      : {
          draft: { label: 'Draft', tone: 'gray' },
          pending_review: { label: 'Pending review', tone: 'amber' },
          active: { label: 'Active', tone: 'green' },
          paused: { label: 'Paused', tone: 'slate' },
          rejected: { label: 'Rejected', tone: 'red' },
          exhausted: { label: 'Budget exhausted', tone: 'purple' },
        };
  return map[status] ?? { label: status, tone: 'gray' };
}

export function deviceLabels(devices: string[], lang: Lang = 'en'): string {
  const labels: string[] = [];
  if (devices.includes('desktop')) labels.push(lang === 'zh' ? '桌面端' : 'Desktop');
  if (devices.includes('mobile')) labels.push(lang === 'zh' ? '移动端' : 'Mobile');
  return labels.length > 0 ? labels.join(' + ') : lang === 'zh' ? '不限设备' : 'All devices';
}

export function formatDateTime(iso: string | null | undefined, lang: Lang = 'en'): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat(localeOf(lang), {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

export function formatShortDate(iso: string | null | undefined, lang: Lang = 'en'): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat(localeOf(lang), {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

export function todayLocalDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Browser UTC offset in minutes east of UTC (e.g. UTC-8 → -480), clamped to ±14h. */
export function clientTzOffsetMinutes(): number {
  const offset = -new Date().getTimezoneOffset();
  if (!Number.isFinite(offset)) return 0;
  return Math.max(-840, Math.min(840, Math.round(offset)));
}

export function addDaysToDate(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + days));
  const yy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(date.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function getInitial(name: string): string {
  const chars = Array.from(name.trim());
  if (chars.length === 0) return 'A';
  const first = chars[0];
  return /[a-z]/.test(first) ? first.toUpperCase() : first;
}

export function safeHttpUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
}

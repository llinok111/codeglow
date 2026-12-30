import crypto from 'node:crypto';

export const MICROS_PER_USD = 1_000_000;
export const DAY_MS = 86_400_000;

export function makeId(prefix: string, bytes = 6): string {
  return `${prefix}_${crypto.randomBytes(bytes).toString('hex')}`;
}

export function makeToken(prefix = 'rt'): string {
  return `${prefix}_${crypto.randomBytes(18).toString('base64url')}`;
}

export function usdToMicros(usd: number): number {
  return Math.round(usd * MICROS_PER_USD);
}

export function microsToUsd(micros: number): number {
  return Math.round(micros) / MICROS_PER_USD;
}

export interface TextOptions {
  max?: number;
}

/** Collapse whitespace and control characters so ad copy is always stored as single-block plain text. */
export function cleanText(value: unknown, options: TextOptions = {}): string {
  if (typeof value !== 'string') return '';
  const cleaned = value
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return options.max ? cleaned.slice(0, options.max) : cleaned;
}

/** Keeps line breaks (used for chat messages, never for ad copy). */
export function cleanMultilineText(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/\r\n/g, '\n').trim().slice(0, max);
}

export function isValidHttpUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > 2048) return false;
  if (/[\u0000-\u0020\u007f]/.test(trimmed)) return false;
  try {
    const url = new URL(trimmed);
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname.length > 0;
  } catch {
    return false;
  }
}

export function parseBudgetUsd(value: unknown): { ok: true; micros: number } | { ok: false; message: string } {
  let amount: number;
  if (typeof value === 'number') {
    amount = value;
  } else if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) {
      return { ok: false, message: 'Enter a valid amount (up to two decimal places)' };
    }
    amount = Number(trimmed);
  } else {
    return { ok: false, message: 'Enter a budget amount' };
  }
  if (!Number.isFinite(amount) || amount <= 0) {
    return { ok: false, message: 'Budget must be greater than 0' };
  }
  if (amount > 1_000_000) {
    return { ok: false, message: 'A single budget cannot exceed $1,000,000' };
  }
  const cents = amount * 100;
  if (Math.abs(cents - Math.round(cents)) > 1e-6) {
    return { ok: false, message: 'Amounts may have at most two decimal places' };
  }
  return { ok: true, micros: Math.round(amount * MICROS_PER_USD) };
}

export function isValidDateOnly(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  if (y < 2000 || y > 2100) return false;
  const date = new Date(Date.UTC(y, m - 1, d));
  return (
    date.getUTCFullYear() === y &&
    date.getUTCMonth() === m - 1 &&
    date.getUTCDate() === d
  );
}

function dateOnlyToUtcMs(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

export function formatUtcDateOnly(ms: number): string {
  const date = new Date(ms);
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Formats a timestamp as YYYY-MM-DD in the server's local timezone. */
export function formatLocalDate(ms: number): string {
  const date = new Date(ms);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysToDateOnly(dateStr: string, days: number): string {
  return formatUtcDateOnly(dateOnlyToUtcMs(dateStr) + days * DAY_MS);
}

export function flightDaysInclusive(startDate: string, endDate: string): number {
  return Math.round((dateOnlyToUtcMs(endDate) - dateOnlyToUtcMs(startDate)) / DAY_MS) + 1;
}

/** Local 00:00:00.000 of the given calendar day, as epoch ms. */
export function localStartOfDay(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d, 0, 0, 0, 0).getTime();
}

/** Local 23:59:59.999 of the given calendar day, as epoch ms. */
export function localEndOfDay(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d, 23, 59, 59, 999).getTime();
}

export const MAX_TZ_OFFSET_MINUTES = 14 * 60;

/**
 * Parses a client timezone offset in minutes east of UTC (the value of
 * `-new Date().getTimezoneOffset()` in the browser). Returns null when missing or invalid.
 */
export function parseTzOffsetMinutes(value: unknown): number | null {
  let parsed: number;
  if (typeof value === 'number') {
    parsed = value;
  } else if (typeof value === 'string' && /^-?\d{1,4}$/.test(value.trim())) {
    parsed = Number(value.trim());
  } else {
    return null;
  }
  if (!Number.isInteger(parsed) || parsed < -MAX_TZ_OFFSET_MINUTES || parsed > MAX_TZ_OFFSET_MINUTES) {
    return null;
  }
  return parsed;
}

/** Formats a timestamp as YYYY-MM-DD in a fixed UTC offset (minutes east of UTC). */
export function formatDateOnlyInOffset(ms: number, offsetMinutes: number): string {
  return formatUtcDateOnly(ms + offsetMinutes * 60_000);
}

/** 00:00:00.000 of the given calendar day in a fixed UTC offset, as epoch ms. */
export function startOfDayInOffset(dateStr: string, offsetMinutes: number): number {
  return dateOnlyToUtcMs(dateStr) - offsetMinutes * 60_000;
}

/** 23:59:59.999 of the given calendar day in a fixed UTC offset, as epoch ms. */
export function endOfDayInOffset(dateStr: string, offsetMinutes: number): number {
  return dateOnlyToUtcMs(dateStr) + DAY_MS - offsetMinutes * 60_000 - 1;
}

export function toIso(ms: number): string {
  return new Date(ms).toISOString();
}

export function parseJsonArray(value: string | null | undefined, fallback: string[] = []): string[] {
  if (!value) return fallback;
  try {
    const parsed: unknown = JSON.parse(value);
    if (Array.isArray(parsed)) return parsed.filter((item): item is string => typeof item === 'string');
  } catch {
    // ignore malformed JSON and fall through
  }
  return fallback;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export type AdRefreshReason = 'init' | 'consent' | 'topics';

export const TOPIC_REFRESH_BUFFER_MS = 80;

export function normalizeTopics(topics: readonly string[]): string[] {
  return [...topics].sort();
}

export function topicsChanged(previous: readonly string[] | null, next: readonly string[]): boolean {
  const prev = previous ?? [];
  if (prev.length !== next.length) return true;
  return next.some((topic, index) => topic !== prev[index]);
}

export interface PaidRefreshGate {
  refreshPending: boolean;
  reason: AdRefreshReason;
  currentType: 'paid' | 'house' | 'none' | null;
  cooldownUntil: number;
  now: number;
  bufferMs?: number;
}

/**
 * A paid ad is already on screen and the server's min-interval cooldown is still running.
 * Wait it out (keeping the current paid ad visible) instead of firing a request that the
 * server would answer with a house(min_interval) fallback. Consent changes are never
 * deferred: a withdrawal must take effect immediately.
 */
export function paidRefreshDelay(gate: PaidRefreshGate): number | null {
  if (!gate.refreshPending) return null;
  if (gate.reason !== 'topics' && gate.reason !== 'init') return null;
  if (gate.currentType !== 'paid') return null;
  if (gate.cooldownUntil <= gate.now) return null;
  const buffer = gate.bufferMs ?? TOPIC_REFRESH_BUFFER_MS;
  return gate.cooldownUntil - gate.now + buffer;
}

export interface MinIntervalRetryInput {
  refreshPending: boolean;
  reason: AdRefreshReason;
  currentType: 'paid' | 'house' | 'none' | null;
  responseReason: string;
  retryAfterMs: number | undefined;
  bufferMs?: number;
}

/**
 * If a non-urgent refresh still lands on the min-interval fallback (for example when the
 * client clock differs from the server's), keep the visible paid ad and retry once the
 * server-reported cooldown has elapsed.
 */
export function minIntervalRetryDelay(input: MinIntervalRetryInput): number | null {
  if (!input.refreshPending) return null;
  if (input.reason !== 'topics' && input.reason !== 'init') return null;
  if (input.currentType !== 'paid') return null;
  if (input.responseReason !== 'min_interval') return null;
  if (typeof input.retryAfterMs !== 'number' || input.retryAfterMs < 0) return null;
  const buffer = input.bufferMs ?? TOPIC_REFRESH_BUFFER_MS;
  return input.retryAfterMs + buffer;
}

export interface CachedAdReuseInput {
  nextEligibleAt: number;
  gpc: boolean;
  consentPresent: boolean;
  effectivePersonalization: boolean;
  personalized: boolean;
  now: number;
}

/**
 * A paid ad delivered in this tab session may be re-rendered while the server's
 * min-interval cooldown is still active, so a reload does not replace it with a
 * house(min_interval) fallback. Never reuse ads without a valid consent state, under GPC,
 * or after the cooldown has elapsed. UI language does not invalidate the cache: ad creatives
 * are not localized, and re-requesting on a language switch would burn the session's
 * frequency cap or downgrade the visible paid ad to a min_interval house fallback.
 */
export function canReuseCachedAd(input: CachedAdReuseInput): boolean {
  if (input.gpc) return false;
  if (!input.consentPresent) return false;
  if (input.nextEligibleAt <= input.now) return false;
  if (input.personalized && !input.effectivePersonalization) return false;
  return true;
}

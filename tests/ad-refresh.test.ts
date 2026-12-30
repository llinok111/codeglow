import { describe, expect, it } from 'vitest';
import {
  canReuseCachedAd,
  minIntervalRetryDelay,
  normalizeTopics,
  paidRefreshDelay,
  topicsChanged,
  TOPIC_REFRESH_BUFFER_MS,
} from '../src/client/lib/adRefresh.js';

describe('Topic diffing for ad refresh', () => {
  it('normalizes topic order so the same set never triggers a refresh', () => {
    const a = normalizeTopics(['learning', 'api', 'backend']);
    const b = normalizeTopics(['api', 'backend', 'learning']);
    expect(a).toEqual(['api', 'backend', 'learning']);
    expect(topicsChanged(a, b)).toBe(false);
  });

  it('detects added, removed, and cleared topic profiles', () => {
    expect(topicsChanged(null, [])).toBe(false);
    expect(topicsChanged([], ['api'])).toBe(true);
    expect(topicsChanged(['api'], ['api', 'backend'])).toBe(true);
    expect(topicsChanged(['api', 'backend'], ['api'])).toBe(true);
    expect(topicsChanged(['api'], [])).toBe(true);
    expect(topicsChanged(['api'], ['api'])).toBe(false);
  });
});

describe('paidRefreshDelay', () => {
  const base = {
    refreshPending: true,
    reason: 'topics' as const,
    currentType: 'paid' as const,
    cooldownUntil: 20_000,
    now: 5_000,
  };

  it('waits for the server cooldown when a topic refresh arrives during the min interval', () => {
    expect(paidRefreshDelay(base)).toBe(15_000 + TOPIC_REFRESH_BUFFER_MS);
  });

  it('also defers a reload-time refresh while a cached paid ad is inside its cooldown', () => {
    expect(paidRefreshDelay({ ...base, reason: 'init' })).toBe(15_000 + TOPIC_REFRESH_BUFFER_MS);
  });

  it('never defers consent changes (withdrawal must apply immediately)', () => {
    expect(paidRefreshDelay({ ...base, reason: 'consent' })).toBeNull();
  });

  it('does not defer when there is no paid ad, no pending refresh, or the cooldown elapsed', () => {
    expect(paidRefreshDelay({ ...base, currentType: 'house' })).toBeNull();
    expect(paidRefreshDelay({ ...base, currentType: null })).toBeNull();
    expect(paidRefreshDelay({ ...base, refreshPending: false })).toBeNull();
    expect(paidRefreshDelay({ ...base, now: 20_000 })).toBeNull();
    expect(paidRefreshDelay({ ...base, now: 25_000 })).toBeNull();
  });
});

describe('minIntervalRetryDelay', () => {
  const base = {
    refreshPending: true,
    reason: 'topics' as const,
    currentType: 'paid' as const,
    responseReason: 'min_interval',
    retryAfterMs: 9_500,
  };

  it('schedules a single retry after the server-reported cooldown when a paid ad is on screen', () => {
    expect(minIntervalRetryDelay(base)).toBe(9_500 + TOPIC_REFRESH_BUFFER_MS);
    expect(minIntervalRetryDelay({ ...base, reason: 'init' })).toBe(9_500 + TOPIC_REFRESH_BUFFER_MS);
  });

  it('does not retry for consent changes or when no paid ad is visible', () => {
    expect(minIntervalRetryDelay({ ...base, reason: 'consent' })).toBeNull();
    expect(minIntervalRetryDelay({ ...base, currentType: 'house' })).toBeNull();
    expect(minIntervalRetryDelay({ ...base, currentType: null })).toBeNull();
  });

  it('does not retry for other fallback reasons or a missing retry hint', () => {
    expect(minIntervalRetryDelay({ ...base, responseReason: 'no_campaign' })).toBeNull();
    expect(minIntervalRetryDelay({ ...base, responseReason: 'frequency_capped' })).toBeNull();
    expect(minIntervalRetryDelay({ ...base, retryAfterMs: undefined })).toBeNull();
    expect(minIntervalRetryDelay({ ...base, retryAfterMs: -1 })).toBeNull();
  });
});

describe('canReuseCachedAd', () => {
  const base = {
    nextEligibleAt: 20_000,
    cachedLang: 'en',
    lang: 'en',
    gpc: false,
    consentPresent: true,
    effectivePersonalization: true,
    personalized: true,
    now: 5_000,
  };

  it('reuses a paid ad within its cooldown window when consent and language still match', () => {
    expect(canReuseCachedAd(base)).toBe(true);
    expect(canReuseCachedAd({ ...base, personalized: false, effectivePersonalization: false })).toBe(true);
  });

  it('rejects the cache after the cooldown elapses or when language changes', () => {
    expect(canReuseCachedAd({ ...base, now: 20_000 })).toBe(false);
    expect(canReuseCachedAd({ ...base, now: 25_000 })).toBe(false);
    expect(canReuseCachedAd({ ...base, lang: 'zh' })).toBe(false);
  });

  it('never reuses ads under GPC, without consent, or after personalization was withdrawn', () => {
    expect(canReuseCachedAd({ ...base, gpc: true })).toBe(false);
    expect(canReuseCachedAd({ ...base, consentPresent: false })).toBe(false);
    expect(canReuseCachedAd({ ...base, effectivePersonalization: false })).toBe(false);
  });
});

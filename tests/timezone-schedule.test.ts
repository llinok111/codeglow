import { afterEach, describe, expect, it } from 'vitest';
import {
  addDaysToDateOnly,
  endOfDayInOffset,
  formatDateOnlyInOffset,
  formatLocalDate,
  localEndOfDay,
  localStartOfDay,
  parseTzOffsetMinutes,
  startOfDayInOffset,
} from '../src/server/utils.js';
import { createTestContext, validApplication, type TestContext } from './helpers.js';

let ctx: TestContext | null = null;
afterEach(() => {
  ctx?.close();
  ctx = null;
});

describe('advertiser timezone scheduling (UTC server vs local calendar day)', () => {
  // 2026-12-30T20:00:00Z: in UTC it is Dec 30, in UTC+8 it is Dec 31 04:00, in UTC-8 it is Dec 30 12:00.
  const EVENING_UTC = Date.UTC(2026, 11, 30, 20, 0, 0);

  it('parses only integer minute offsets within ±14h', () => {
    expect(parseTzOffsetMinutes(-480)).toBe(-480);
    expect(parseTzOffsetMinutes('330')).toBe(330);
    expect(parseTzOffsetMinutes('-720')).toBe(-720);
    expect(parseTzOffsetMinutes(840)).toBe(840);
    expect(parseTzOffsetMinutes(841)).toBeNull();
    expect(parseTzOffsetMinutes(-900)).toBeNull();
    expect(parseTzOffsetMinutes('abc')).toBeNull();
    expect(parseTzOffsetMinutes(1.5)).toBeNull();
    expect(parseTzOffsetMinutes(undefined)).toBeNull();
    expect(parseTzOffsetMinutes(null)).toBeNull();
  });

  it('computes calendar days and day boundaries in a fixed UTC offset', () => {
    expect(formatDateOnlyInOffset(EVENING_UTC, 480)).toBe('2026-12-31');
    expect(formatDateOnlyInOffset(EVENING_UTC, 0)).toBe('2026-12-30');
    expect(formatDateOnlyInOffset(EVENING_UTC, -480)).toBe('2026-12-30');
    expect(new Date(startOfDayInOffset('2026-12-30', -480)).toISOString()).toBe('2026-12-30T08:00:00.000Z');
    expect(new Date(endOfDayInOffset('2026-12-30', -480)).toISOString()).toBe('2026-12-31T07:59:59.999Z');
    expect(new Date(startOfDayInOffset('2026-12-31', 480)).toISOString()).toBe('2026-12-30T16:00:00.000Z');
    expect(new Date(endOfDayInOffset('2026-12-31', 480)).toISOString()).toBe('2026-12-31T15:59:59.999Z');
    expect(new Date(startOfDayInOffset('2026-12-30', 0)).toISOString()).toBe('2026-12-30T00:00:00.000Z');
  });

  it('quote validates "today" in the browser offset, so a UTC-8 advertiser can start today while the server is already on the next day', async () => {
    // 2026-12-31T02:00:00Z → UTC is Dec 31, UTC-8 (Los Angeles) is still Dec 30 18:00.
    ctx = createTestContext({ now: Date.UTC(2026, 11, 31, 2, 0, 0) });

    const laToday = await ctx.api.post('/api/advertise/quote').send({
      billing_model: 'cpm',
      budget: 100,
      start_date: '2026-12-30',
      end_date: '2027-01-28',
      tz_offset_minutes: -480,
    }).expect(200);
    expect(laToday.body.quote.valid).toBe(true);
    expect(laToday.body.quote.flight_days).toBe(30);

    const yesterdayInLa = await ctx.api.post('/api/advertise/quote').send({
      billing_model: 'cpm',
      budget: 100,
      start_date: '2026-12-29',
      end_date: '2027-01-28',
      tz_offset_minutes: -480,
    }).expect(200);
    expect(yesterdayInLa.body.quote.valid).toBe(false);
    expect(yesterdayInLa.body.quote.errors.start_date).toContain('earlier than today');

    const utcToday = await ctx.api.post('/api/advertise/quote').send({
      billing_model: 'cpm',
      budget: 100,
      start_date: '2026-12-30',
      end_date: '2027-01-28',
      tz_offset_minutes: 0,
    }).expect(200);
    expect(utcToday.body.quote.valid).toBe(false);
    expect(utcToday.body.quote.errors.start_date).toContain('earlier than today');
  });

  it('stores flight timestamps on the advertiser calendar day (UTC-8) instead of the server timezone', async () => {
    ctx = createTestContext({ now: Date.UTC(2026, 11, 31, 2, 0, 0) });
    const res = await ctx.api
      .post('/api/advertise/applications')
      .send({
        ...validApplication(ctx.now.value),
        start_date: '2026-12-30',
        end_date: '2027-01-28',
        tz_offset_minutes: -480,
      })
      .expect(201);
    const application = res.body.application;
    expect(application.start_date).toBe('2026-12-30');
    expect(application.end_date).toBe('2027-01-28');
    expect(application.flight_days).toBe(30);
    expect(application.start_at).toBe('2026-12-30T08:00:00.000Z');
    expect(application.end_at).toBe('2027-01-29T07:59:59.999Z');
    expect(application.status).toBe('pending_review');
  });

  it('stores flight timestamps for a positive offset (UTC+14) and rejects days before the advertiser today', async () => {
    ctx = createTestContext({ now: EVENING_UTC });
    const ok = await ctx.api
      .post('/api/advertise/applications')
      .send({
        ...validApplication(ctx.now.value),
        start_date: '2026-12-31',
        end_date: '2027-01-01',
        tz_offset_minutes: 840,
      })
      .expect(201);
    expect(ok.body.application.start_at).toBe('2026-12-30T10:00:00.000Z');
    expect(ok.body.application.end_at).toBe('2027-01-01T09:59:59.999Z');
    expect(ok.body.application.flight_days).toBe(2);

    const stale = await ctx.api
      .post('/api/advertise/applications')
      .send({
        ...validApplication(ctx.now.value),
        start_date: '2026-12-30',
        end_date: '2027-01-01',
        tz_offset_minutes: 840,
      })
      .expect(400);
    expect(stale.body.error.fields.start_date).toContain('earlier than today');
  });

  it('keeps the server-local timezone behavior when no valid offset is sent', async () => {
    const now = EVENING_UTC;
    ctx = createTestContext({ now });
    const localToday = formatLocalDate(now);
    const res = await ctx.api
      .post('/api/advertise/applications')
      .send({
        ...validApplication(now),
        start_date: localToday,
        end_date: addDaysToDateOnly(localToday, 4),
        tz_offset_minutes: 'not-a-number',
      })
      .expect(201);
    expect(res.body.application.start_at).toBe(new Date(localStartOfDay(localToday)).toISOString());
    expect(res.body.application.end_at).toBe(new Date(localEndOfDay(addDaysToDateOnly(localToday, 4))).toISOString());
  });

  it('rounds flat contracts by flight days regardless of timezone offset', async () => {
    ctx = createTestContext({ now: EVENING_UTC });
    const res = await ctx.api.post('/api/advertise/quote').send({
      billing_model: 'flat',
      start_date: '2026-12-30',
      end_date: '2027-01-12',
      tz_offset_minutes: -480,
    }).expect(200);
    expect(res.body.quote).toMatchObject({
      flight_days: 14,
      quote_micros: 187_000_000,
      suggested_budget_micros: 187_000_000,
      valid: true,
    });
  });
});

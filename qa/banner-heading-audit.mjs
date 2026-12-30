import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';

const ROOT = process.cwd();
const PORT = 8798;
const BASE = `http://127.0.0.1:${PORT}`;
const TOKEN = 'banner-audit-admin-token';
const DATA_DIR = path.join(os.tmpdir(), 'cg-banner-audit-data');
const ART = process.env.E2E_ART_DIR || path.join(ROOT, 'renders', 'banner-audit');

fs.mkdirSync(ART, { recursive: true });
fs.rmSync(DATA_DIR, { recursive: true, force: true });

const results = [];
const failures = [];

function check(cond, msg, detail) {
  if (cond) {
    results.push({ ok: true, msg, detail });
    console.log(`  ok - ${msg}`);
  } else {
    failures.push({ msg, detail });
    results.push({ ok: false, msg, detail });
    console.log(`  FAIL - ${msg}${detail !== undefined ? ` :: ${JSON.stringify(detail)}` : ''}`);
  }
}

function findBrowser() {
  const candidates = [
    process.env.E2E_BROWSER,
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  throw new Error(`No Chromium browser found. Tried: ${candidates.join(', ')}`);
}

const serverLog = [];
const serverEnv = { ...process.env };
delete serverEnv.AD_MIN_INTERVAL_SECONDS;
delete serverEnv.AD_FREQ_CAP_PER_SESSION;
const server = spawn(process.execPath, ['dist/server/index.js'], {
  cwd: ROOT,
  env: {
    ...serverEnv,
    NODE_ENV: 'production',
    PORT: String(PORT),
    HOST: '127.0.0.1',
    ADMIN_TOKEN: TOKEN,
    DATA_DIR,
    DATABASE_PATH: path.join(DATA_DIR, 'adserver.db'),
    ACCESS_LOG: 'false',
    TRUST_PROXY: 'false',
    LLM_PROVIDER: 'mock',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
server.stdout.on('data', (d) => serverLog.push(String(d)));
server.stderr.on('data', (d) => serverLog.push(String(d)));

async function waitForHealth() {
  for (let i = 0; i < 320; i += 1) {
    try {
      const res = await fetch(`${BASE}/api/health`);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Audit server did not become healthy. Logs:\n${serverLog.join('')}`);
}

const rectOf = (page, selector) =>
  page.locator(selector).first().evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height };
  });

function intersectArea(a, b) {
  const w = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
  const h = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  return Math.round(w * h * 100) / 100;
}

const roundBox = (box) => ({
  top: Math.round(box.top * 10) / 10,
  bottom: Math.round(box.bottom * 10) / 10,
  left: Math.round(box.left * 10) / 10,
  right: Math.round(box.right * 10) / 10,
  width: Math.round(box.width * 10) / 10,
  height: Math.round(box.height * 10) / 10,
});

async function openContext(browser, options) {
  const context = await browser.newContext({
    viewport: { width: options.width, height: options.height },
    deviceScaleFactor: options.deviceScaleFactor ?? 1,
    locale: options.lang === 'zh' ? 'zh-CN' : 'en-US',
    isMobile: options.isMobile ?? false,
    hasTouch: options.hasTouch ?? false,
  });
  const init = [];
  if (options.theme === 'dark') init.push(`try { localStorage.setItem('cg_theme_v1', 'dark'); } catch {}`);
  if (options.lang === 'zh') init.push(`try { localStorage.setItem('cg_lang_v1', 'zh'); } catch {}`);
  if (init.length > 0) await context.addInitScript(init.join('\n'));
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));
  return { context, page, pageErrors };
}

async function shot(page, name) {
  await page.screenshot({ path: path.join(ART, name) });
  console.log(`  [shot] ${name}`);
}

async function auditBanner(browser, cfg) {
  const { width, height, theme, lang, isMobile } = cfg;
  const label = `${width}x${height}-${theme}${lang === 'zh' ? '-zh' : ''}`;
  console.log(`\n[banner] ${label}`);
  const { context, page, pageErrors } = await openContext(browser, cfg);
  const report = { viewport: `${width}x${height}`, theme, lang, states: {} };
  await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="consent-banner"]');
  await page.waitForSelector('[data-testid="ad-card"]');
  await page.waitForTimeout(350);

  for (const state of ['collapsed', 'expanded']) {
    if (state === 'expanded') {
      await page.click('[data-testid="consent-customize"]');
      await page.waitForSelector('[data-testid="consent-customize-panel"]');
      await page.mouse.move(0, 0);
      await page.waitForTimeout(350);
    }
    const banner = await rectOf(page, '[data-testid="consent-banner"]');
    const composer = await rectOf(page, '.composer');
    const ad = await rectOf(page, '[data-testid="ad-card"]');
    const dock = await rectOf(page, '.composer-dock');
    const desktop = width > 960;
    const sidebarFooter = desktop ? await rectOf(page, '.sidebar-footer') : null;
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    const bannerOverflow = await page.evaluate(() => {
      const b = document.querySelector('[data-testid="consent-banner"]');
      return { clientHeight: b.clientHeight, scrollHeight: b.scrollHeight, tabIndex: b.tabIndex, maxHeight: getComputedStyle(b).maxHeight };
    });
    const data = {
      banner: roundBox(banner),
      composer: roundBox(composer),
      ad: roundBox(ad),
      dock: roundBox(dock),
      sidebarFooter: sidebarFooter ? roundBox(sidebarFooter) : null,
      overflow,
      bannerOverflow,
      intersections: {
        composer: intersectArea(banner, composer),
        ad: intersectArea(banner, ad),
        dock: intersectArea(banner, dock),
        sidebarFooter: sidebarFooter ? intersectArea(banner, sidebarFooter) : null,
      },
    };
    report.states[state] = data;
    check(data.intersections.composer === 0, `${label} ${state}: banner/composer intersection is 0 (${data.intersections.composer}px²)`);
    check(data.intersections.ad === 0, `${label} ${state}: banner/ad intersection is 0 (${data.intersections.ad}px²)`);
    check(data.intersections.dock === 0, `${label} ${state}: banner/dock intersection is 0 (${data.intersections.dock}px²)`);
    if (desktop) {
      check(data.intersections.sidebarFooter === 0, `${label} ${state}: banner/sidebar-footer intersection is 0 (${data.intersections.sidebarFooter}px²)`);
    }
    check(overflow <= 1, `${label} ${state}: no horizontal overflow (${overflow}px)`);
    check(banner.top >= 0 && banner.bottom <= height + 0.5, `${label} ${state}: banner stays inside the viewport (${Math.round(banner.top)}–${Math.round(banner.bottom)})`);

    const buttons = await page.locator('.consent-actions .consent-btn').evaluateAll((els) =>
      els.map((el) => {
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return {
          w: Math.round(r.width * 10) / 10,
          h: Math.round(r.height * 10) / 10,
          style: [cs.fontSize, cs.fontWeight, cs.borderRadius, cs.borderColor, cs.backgroundColor, cs.color, cs.height].join('|'),
        };
      }),
    );
    check(
      buttons.length === 3 && buttons.every((b) => Math.abs(b.w - buttons[0].w) < 1.5 && Math.abs(b.h - buttons[0].h) < 1 && b.style === buttons[0].style),
      `${label} ${state}: three consent buttons remain equal-weight (${buttons.map((b) => `${b.w}x${b.h}`).join(', ')})`,
    );

    if (state === 'expanded') {
      const panel = await rectOf(page, '[data-testid="consent-customize-panel"]');
      const toggle = await rectOf(page, '[data-testid="consent-personalization-toggle"]');
      const save = await rectOf(page, '[data-testid="consent-save"]');
      const inside = (inner) => inner.top >= banner.top - 0.5 && inner.bottom <= banner.bottom + 0.5;
      check(inside(panel), `${label} expanded: customize panel is fully visible in the scroll viewport`);
      check(inside(toggle) && inside(save), `${label} expanded: toggle and Save controls are visible`);
      check(bannerOverflow.tabIndex === 0, `${label} expanded: scrollable banner is keyboard-focusable (tabIndex=0)`);
      check((await page.locator('[data-testid="consent-personalization-toggle"]').isChecked()) === false, `${label} expanded: personalization toggle is off by default`);
      await page.evaluate(() => {
        document.querySelector('[data-testid="consent-banner"]').scrollTop = 0;
      });
      await page.locator('[data-testid="consent-banner"]').focus();
      const focused = await page.evaluate(() => document.activeElement?.getAttribute('data-testid'));
      check(focused === 'consent-banner', `${label} expanded: banner scroll region can receive focus`);
      if (bannerOverflow.scrollHeight > bannerOverflow.clientHeight + 1) {
        const before = await page.evaluate(() => document.querySelector('[data-testid="consent-banner"]').scrollTop);
        await page.keyboard.press('ArrowDown');
        await page.waitForTimeout(150);
        const after = await page.evaluate(() => document.querySelector('[data-testid="consent-banner"]').scrollTop);
        check(after > before, `${label} expanded: keyboard ArrowDown scrolls the banner (${before} → ${after})`);
      }
      // Restore the panel-aligned scroll position before the screenshot.
      await page.evaluate(() => {
        const banner = document.querySelector('[data-testid="consent-banner"]');
        const panel = document.querySelector('[data-testid="consent-customize-panel"]');
        const bannerTop = banner.getBoundingClientRect().top;
        const offset = panel.getBoundingClientRect().top - bannerTop + banner.scrollTop;
        const pad = parseFloat(getComputedStyle(banner).paddingTop) || 0;
        banner.scrollTop = Math.max(0, offset - pad);
      });
      await page.waitForTimeout(100);
    }

    const wantShot = lang === 'en' || state === 'expanded';
    if (wantShot) {
      await shot(page, `r16-${width}x${height}-${state}-${theme}${lang === 'zh' ? '-zh' : ''}.png`);
    }
  }
  check(pageErrors.length === 0, `${label}: no page errors (${pageErrors.length})`, pageErrors);
  report.pageErrors = pageErrors;
  await context.close();
  return report;
}

async function collectHeadings(page) {
  return page.evaluate(() =>
    [...document.querySelectorAll('h1,h2,h3,h4,h5,h6')].map((el) => ({
      tag: el.tagName,
      level: Number(el.tagName.slice(1)),
      text: (el.textContent ?? '').trim().slice(0, 60),
      cls: el.className,
    })),
  );
}

function checkHeadingOrder(label, headings, extra = () => {}) {
  const h1 = headings.filter((h) => h.tag === 'H1');
  check(h1.length === 1, `${label}: exactly one h1 (${h1.length})`, headings);
  check(headings.length === 0 || headings[0].tag === 'H1', `${label}: first heading is h1`, headings);
  let prev = 0;
  let skip = null;
  for (const h of headings) {
    if (h.level > prev + 1) {
      skip = { from: prev, to: h.level, heading: h };
      break;
    }
    prev = h.level;
  }
  check(skip === null, `${label}: heading levels never skip (${headings.map((h) => h.tag).join(' → ')})`, skip);
  extra(headings);
}

async function auditHeadings(browser) {
  console.log('\n[headings] welcome / conversation / advertise / admin / privacy / terms / privacy-settings');
  const report = {};
  const { context, page, pageErrors } = await openContext(browser, { width: 1280, height: 900, theme: 'light', lang: 'en' });

  await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="consent-banner"]');
  await page.waitForSelector('[data-testid="ad-card"]');
  await page.waitForSelector('[data-testid="welcome"]');
  await page.waitForTimeout(300);
  const welcome = await collectHeadings(page);
  report.welcome = welcome;
  checkHeadingOrder('welcome', welcome, (hs) => {
    check(hs.every((h) => h.tag === 'H1' || h.tag === 'H2'), `welcome: only h1/h2 headings (${hs.map((h) => h.tag).join(',')})`);
  });

  await page.click('[data-testid="consent-reject"]');
  await page.waitForSelector('[data-testid="consent-banner"]', { state: 'detached' });
  await page.waitForSelector('[data-testid="ad-card"]:not(.ad-card-house)');
  await page.fill('[data-testid="composer-input"]', 'Explain REST API backend design');
  await page.click('[data-testid="send-button"]');
  await page.waitForSelector('.msg-assistant .assistant-bubble', { timeout: 15000 });
  await page.waitForSelector('[data-testid="typing-indicator"]', { state: 'detached', timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(400);
  const conversation = await collectHeadings(page);
  report.conversation = conversation;
  checkHeadingOrder('conversation', conversation, (hs) => {
    check(hs.some((h) => h.tag === 'H2'), `conversation: assistant markdown renders an h2 section heading (${hs.map((h) => `${h.tag}:${h.text}`).join(' | ')})`);
    check(hs.every((h) => h.tag !== 'H4' && h.tag !== 'H5' && h.tag !== 'H6'), `conversation: no h4+ headings (${hs.map((h) => h.tag).join(',')})`);
  });
  await shot(page, 'r16-headings-conversation-1280.png');

  await page.goto(`${BASE}/advertise`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="advertise-form"]');
  await page.waitForTimeout(250);
  const advertise = await collectHeadings(page);
  report.advertise = advertise;
  checkHeadingOrder('advertise', advertise);

  await page.goto(`${BASE}/admin`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="admin-login"]');
  await page.waitForTimeout(250);
  const adminLogin = await collectHeadings(page);
  report.adminLogin = adminLogin;
  checkHeadingOrder('admin login', adminLogin);
  await page.fill('#admin-token', TOKEN);
  await page.click('.login-submit');
  await page.waitForSelector('[data-testid="kpi-impressions"]', { timeout: 15000 });
  await page.waitForSelector('[data-testid="campaign-card"]');
  await page.waitForTimeout(250);
  const adminDashboard = await collectHeadings(page);
  report.adminDashboard = adminDashboard;
  checkHeadingOrder('admin dashboard', adminDashboard);

  await page.goto(`${BASE}/privacy`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="privacy-policy-page"]');
  await page.waitForTimeout(250);
  const privacy = await collectHeadings(page);
  report.privacy = privacy;
  checkHeadingOrder('privacy', privacy);

  await page.goto(`${BASE}/terms`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="terms-page"]');
  await page.waitForTimeout(250);
  const terms = await collectHeadings(page);
  report.terms = terms;
  checkHeadingOrder('terms', terms);

  await page.goto(`${BASE}/privacy-settings`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="privacy-settings-page"]');
  await page.waitForTimeout(250);
  const privacySettings = await collectHeadings(page);
  report.privacySettings = privacySettings;
  checkHeadingOrder('privacy-settings', privacySettings);

  check(pageErrors.length === 0, `headings: no page errors (${pageErrors.length})`, pageErrors);
  await context.close();
  return report;
}

function trackAds(page) {
  const log = { serve: [], context: [] };
  page.on('response', async (res) => {
    try {
      const u = new URL(res.url());
      if (u.pathname === '/api/ads/serve') {
        const body = await res.json();
        log.serve.push({
          type: body?.type,
          reason: body?.reason,
          personalized: body?.personalized === true,
          campaign: body?.ad?.campaign_id ?? null,
          next_eligible_at: body?.next_eligible_at ?? null,
          retry_after_ms: body?.retry_after_ms ?? null,
        });
      } else if (u.pathname === '/api/ads/context') {
        log.context.push(await res.json());
      }
    } catch {
      // ignore unparsable responses
    }
  });
  return log;
}

async function auditD01(browser) {
  console.log('\n[D-01] default config key flows (Reject → non-personalized paid; Accept + chat → cooldown → personalized)');
  const report = {};

  {
    const { context, page } = await openContext(browser, { width: 1280, height: 900, theme: 'light', lang: 'en' });
    const log = trackAds(page);
    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="consent-banner"]');
    await page.waitForSelector('[data-testid="ad-card"]');
    await page.click('[data-testid="consent-reject"]');
    await page.waitForSelector('[data-testid="consent-banner"]', { state: 'detached' });
    await page.waitForSelector('[data-testid="ad-card"]:not(.ad-card-house)', { timeout: 15000 });
    await page.waitForTimeout(400);
    const card = page.locator('[data-testid="ad-card"]');
    const data = {
      serve: log.serve,
      context: log.context,
      adType: await card.getAttribute('data-ad-type'),
      personalized: await card.getAttribute('data-personalized'),
      campaign: await card.getAttribute('data-campaign-id'),
      short: (await page.locator('.ad-why-short').innerText()).trim(),
    };
    report.reject = data;
    check(log.serve.length === 2 && log.serve[0].type === 'house' && log.serve[0].reason === 'consent_required', 'D-01 Reject: initial house(consent_required) then consent refresh', data.serve);
    check(log.serve[1]?.type === 'paid' && log.serve[1]?.personalized === false, 'D-01 Reject: second serve is non-personalized paid', data.serve[1]);
    check(!log.serve.some((s) => s.reason === 'min_interval' || s.reason === 'frequency_capped'), 'D-01 Reject: no min_interval/frequency_capped fallback', data.serve);
    check(data.personalized === 'false' && data.adType === 'paid', `D-01 Reject: final card is paid non-personalized (${data.campaign}, ${data.short})`);
    check(log.context.length === 0, 'D-01 Reject: no topic context uploaded');
    await shot(page, 'r16-d01-reject-paid-1280.png');
    await context.close();
  }

  {
    const { context, page } = await openContext(browser, { width: 1280, height: 900, theme: 'light', lang: 'en' });
    const log = trackAds(page);
    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="consent-banner"]');
    await page.waitForSelector('[data-testid="ad-card"]');
    await page.click('[data-testid="consent-accept"]');
    await page.waitForSelector('[data-testid="consent-banner"]', { state: 'detached' });
    await page.waitForSelector('[data-testid="ad-card"]:not(.ad-card-house)', { timeout: 15000 });
    await page.waitForTimeout(400);
    const firstPaid = {
      personalized: await page.locator('[data-testid="ad-card"]').getAttribute('data-personalized'),
      campaign: await page.locator('[data-testid="ad-card"]').getAttribute('data-campaign-id'),
    };
    await page.fill('[data-testid="composer-input"]', 'Explain REST API backend design');
    await page.click('[data-testid="send-button"]');
    await page.waitForSelector('.msg-assistant .assistant-bubble', { timeout: 15000 });
    await page.waitForSelector('[data-testid="typing-indicator"]', { state: 'detached', timeout: 15000 }).catch(() => {});
    for (let i = 0; i < 40 && log.context.length === 0; i += 1) await page.waitForTimeout(100);
    check(log.context.length === 1, `D-01 Accept+chat: one context upload per turn (${log.context.length})`, log.context);
    await page.waitForSelector('[data-testid="ad-card"][data-personalized="true"]', { timeout: 25000 });
    await page.waitForTimeout(400);
    const card = page.locator('[data-testid="ad-card"]');
    await page.click('[data-testid="ad-why-toggle"]');
    await page.waitForSelector('[data-testid="ad-why-text"]');
    const whyText = await page.locator('[data-testid="ad-why-text"]').innerText();
    const data = {
      serve: log.serve,
      context: log.context,
      firstPaid,
      personalized: await card.getAttribute('data-personalized'),
      campaign: await card.getAttribute('data-campaign-id'),
      short: (await page.locator('.ad-why-short').innerText()).trim(),
      whyHasMatched: whyText.includes('Personalized — Matched topics: API, Backend'),
      whyHasSeparate: whyText.includes('Ads are separate from AI answers'),
    };
    report.acceptChat = data;
    check(log.serve.length === 3, `D-01 Accept+chat: exactly 3 serve requests (${log.serve.length})`, data.serve);
    check(log.serve[0]?.type === 'house' && log.serve[0]?.reason === 'consent_required', 'D-01 Accept+chat: first serve is house(consent_required)');
    check(log.serve[1]?.type === 'paid' && log.serve[1]?.personalized === false, 'D-01 Accept+chat: post-consent serve is non-personalized paid', data.serve[1]);
    check(log.serve[2]?.type === 'paid' && log.serve[2]?.personalized === true && log.serve[2]?.campaign === 'cmp_pulse_cpc', 'D-01 Accept+chat: cooldown-aware refresh yields personalized Pulse ad', data.serve[2]);
    check(!log.serve.some((s) => s.reason === 'min_interval' || s.reason === 'frequency_capped'), 'D-01 Accept+chat: no min_interval/frequency_capped fallback', data.serve);
    check(data.personalized === 'true' && data.campaign === 'cmp_pulse_cpc', `D-01 Accept+chat: final card is personalized Pulse (${data.short})`);
    check(data.whyHasMatched && data.whyHasSeparate, 'D-01 Accept+chat: Why panel shows matched topics + isolation statement');
    await shot(page, 'r16-d01-accept-chat-personalized-1280.png');
    await context.close();
  }

  return report;
}

async function main() {
  await waitForHealth();
  const browser = await chromium.launch({ executablePath: findBrowser(), headless: true, args: ['--force_high_performance_gpu', '--ignore-gpu-blocklist', '--enable-gpu-rasterization', '--use-angle=d3d11', '--enable-zero-copy'] });
  const report = { generatedAt: new Date().toISOString(), base: BASE, banner: [], headings: {}, d01: {} };

  const viewports = [
    { width: 375, height: 667, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
    { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
    { width: 1280, height: 900, isMobile: false, hasTouch: false, deviceScaleFactor: 1 },
  ];
  for (const vp of viewports) {
    for (const theme of ['light', 'dark']) {
      for (const lang of ['en', 'zh']) {
        report.banner.push(await auditBanner(browser, { ...vp, theme, lang }));
      }
    }
  }

  report.headings = await auditHeadings(browser);
  report.d01 = await auditD01(browser);

  await browser.close();
  const outPath = path.join(ART, 'banner-heading-audit.json');
  fs.writeFileSync(outPath, JSON.stringify({ totals: { passed: results.filter((r) => r.ok).length, failed: failures.length }, failures, report, results }, null, 2));
  console.log(`\nTOTAL checks: ${results.length}, passed: ${results.filter((r) => r.ok).length}, failed: ${failures.length}`);
  console.log(`Report: ${outPath}`);
  if (failures.length > 0) process.exitCode = 2;
}

main()
  .catch((err) => {
    console.error('BANNER/HEADING AUDIT FAILED:', err);
    if (serverLog.length) console.error(serverLog.join('').slice(-2000));
    process.exitCode = 1;
  })
  .finally(() => {
    try {
      server.kill();
    } catch {
      // ignore
    }
  });

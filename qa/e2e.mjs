import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const ROOT = process.cwd();
const ART = process.env.E2E_ART_DIR || path.join(ROOT, 'renders', 'e2e');
const PORT = 8792;
const BASE = `http://127.0.0.1:${PORT}`;
const TOKEN = 'e2e-admin-token';
const DATA_DIR = path.join(ROOT, 'data-e2e');
const DB_PATH = path.join(DATA_DIR, 'adserver.db');

fs.mkdirSync(ART, { recursive: true });
fs.rmSync(DATA_DIR, { recursive: true, force: true });

const checks = [];
function check(cond, msg) {
  if (!cond) throw new Error(`ASSERT FAILED: ${msg}`);
  checks.push(msg);
  console.log(`  ok - ${msg}`);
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

async function adminApi(pathname, options = {}) {
  const res = await fetch(`${BASE}${pathname}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${TOKEN}`,
      ...(options.headers ?? {}),
    },
  });
  const body = await res.json().catch(() => null);
  return { status: res.status, body };
}

async function shot(page, name, fullPage = false) {
  const file = path.join(ART, name);
  await page.screenshot({ path: file, fullPage });
  console.log(`  [shot] ${name}`);
}

const pageErrors = [];

async function openPage(browser, options = {}) {
  const context = await browser.newContext({
    viewport: { width: options.width ?? 1440, height: options.height ?? 900 },
    deviceScaleFactor: options.deviceScaleFactor ?? 1,
    locale: 'en-US',
    isMobile: options.isMobile ?? false,
    hasTouch: options.hasTouch ?? false,
    reducedMotion: options.reducedMotion,
  });
  if (options.gpc) {
    await context.addInitScript(() => {
      Object.defineProperty(navigator, 'globalPrivacyControl', { get: () => true, configurable: true });
    });
  }
  const page = await context.newPage();
  page.on('pageerror', (err) => pageErrors.push(`${page.url()}: ${err.message}`));
  return { context, page };
}

async function waitForPaidAd(page, selector = '[data-testid="ad-card"]:not(.ad-card-house)') {
  await page.waitForSelector(selector, { timeout: 15000 });
  await page.waitForTimeout(300);
}

async function waitForAd(page) {
  await page.waitForSelector('[data-testid="ad-card"]', { timeout: 15000 });
  await page.waitForTimeout(300);
}

const rectOf = (page, selector) =>
  page.locator(selector).first().evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height };
  });

const overflowOf = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

const serverLog = [];
let server;
let defaultServer = null;

async function main() {
  server = spawn(process.execPath, ['dist/server/index.js'], {
    cwd: ROOT,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(PORT),
      HOST: '127.0.0.1',
      ADMIN_TOKEN: TOKEN,
      DATA_DIR,
      DATABASE_PATH: DB_PATH,
      AD_FREQ_CAP_PER_SESSION: '50',
      AD_MIN_INTERVAL_SECONDS: '0',
      ACCESS_LOG: 'false',
      TRUST_PROXY: 'false',
      LLM_PROVIDER: 'mock',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stdout.on('data', (d) => serverLog.push(String(d)));
  server.stderr.on('data', (d) => serverLog.push(String(d)));

  let healthy = false;
  for (let i = 0; i < 320; i += 1) {
    try {
      const res = await fetch(`${BASE}/api/health`);
      if (res.ok) {
        healthy = true;
        break;
      }
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  if (!healthy) throw new Error(`E2E server did not become healthy. Logs:\n${serverLog.join('')}`);

  const browser = await chromium.launch({
    executablePath: findBrowser(),
    headless: true,
    args: ['--disable-dev-shm-usage', '--no-sandbox', '--force_high_performance_gpu', '--ignore-gpu-blocklist', '--enable-gpu-rasterization', '--use-angle=d3d11', '--enable-zero-copy'],
  });

  try {
    // ============================================================
    // Phase 1 — English default, consent banner, ad card geometry, why popover, reject, language, chat, actions, theme
    // ============================================================
    console.log('\nPhase 1: consent banner, ad card geometry, why popover, reject -> non-personalized, language, chat, actions, theme');
    {
      const { context, page } = await openPage(browser, { width: 1280, height: 900 });
      const requests = [];
      page.on('request', (req) => requests.push(req.url()));
      await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('[data-testid="welcome"]');
      await page.waitForSelector('[data-testid="consent-banner"]');
      await page.waitForSelector('[data-testid="ad-card"]');

      check((await page.evaluate(() => document.documentElement.lang)) === 'en', 'html lang defaults to en');
      check((await page.locator('h1').first().innerText()).includes('What are you building today?'), 'English welcome headline');
      check((await page.title()).includes('CodeGlow'), 'English page title');
      check((await overflowOf(page)) <= 1, 'desktop chat has no horizontal overflow');

      const accept = await page.locator('[data-testid="consent-accept"]').boundingBox();
      const reject = await page.locator('[data-testid="consent-reject"]').boundingBox();
      const customize = await page.locator('[data-testid="consent-customize"]').boundingBox();
      check(Boolean(accept && reject && customize), 'consent banner exposes Accept / Reject / Customize');
      check(
        Math.abs(accept.height - reject.height) < 1 && Math.abs(accept.height - customize.height) < 1,
        'three consent buttons share the same height',
      );
      check(
        Math.abs(accept.width - reject.width) < 1.5 && Math.abs(accept.width - customize.width) < 1.5,
        'three consent buttons share the same width',
      );
      const consentStyles = await page.locator('.consent-actions .consent-btn').evaluateAll((els) =>
        els.map((el) => {
          const cs = getComputedStyle(el);
          return [cs.fontSize, cs.fontWeight, cs.borderRadius, cs.borderColor, cs.backgroundColor, cs.color, cs.height].join('|');
        }),
      );
      check(consentStyles.length === 3 && consentStyles.every((s) => s === consentStyles[0]), 'three consent buttons are visually equal-weight (identical computed styles)');
      const bannerText = await page.locator('[data-testid="consent-banner"]').innerText();
      check(bannerText.includes('Accept all') && bannerText.includes('Reject non-essential') && bannerText.includes('Customize'), 'banner button labels are equal-weight wording');
      check((await page.locator('[data-testid="consent-customize-panel"]').count()) === 0, 'customize panel is closed by default (no pre-ticked toggle)');
      const bannerBox = await rectOf(page, '[data-testid="consent-banner"]');
      check(bannerBox.height <= 900 * 0.78 + 2, `desktop consent banner fits within 78dvh (${Math.round(bannerBox.height)}px)`);
      await shot(page, '01-desktop-consent-banner.png');

      await page.click('[data-testid="consent-customize"]');
      await page.waitForSelector('[data-testid="consent-customize-panel"]');
      const toggleChecked = await page.locator('[data-testid="consent-personalization-toggle"]').isChecked();
      check(toggleChecked === false, 'personalization toggle is off by default in Customize');
      const toggleBox = await rectOf(page, '[data-testid="consent-personalization-toggle"]');
      check(Math.round(toggleBox.width) === 44 && Math.round(toggleBox.height) === 24, 'customize personalization switch is 44x24');
      await shot(page, '02-desktop-consent-customize.png');
      await page.click('[data-testid="consent-customize"]');
      await page.waitForSelector('[data-testid="consent-customize-panel"]', { state: 'detached' });

      const adBox = await rectOf(page, '[data-testid="ad-card"]');
      const inputBox = await rectOf(page, '[data-testid="composer-input"]');
      check(adBox && inputBox && adBox.bottom <= inputBox.top + 1, 'ad slot sits above the composer');
      check(adBox.height >= 84 && adBox.height <= 94, `desktop ad card height is 84-94px (${adBox.height.toFixed(1)}px)`);
      const undecidedCard = page.locator('[data-testid="ad-card"]');
      check((await undecidedCard.getAttribute('data-ad-type')) === 'house', 'undecided visitor sees only the house ad (no paid ad before consent)');
      check((await undecidedCard.locator('.ad-badge').innerText()).trim() === 'Ad', 'ad badge label is "Ad"');
      check((await undecidedCard.innerText()).includes('Ads are separate from AI answers') === false, 'separation sentence is not repeated inside ad body');
      const dockText = await page.locator('.dock-disclaimer').innerText();
      check(dockText.includes('Ads are separate from AI answers and never change AI responses.'), 'fixed separation sentence present in composer disclaimer');
      check(dockText.includes('AI responses may be inaccurate'), 'AI accuracy disclaimer present in composer disclaimer');
      check((await page.locator('.chat-subtitle').innerText()) === 'AI coding assistant', 'topbar subtitle is product copy (AI coding assistant)');
      const welcomeText = await page.locator('[data-testid="welcome"]').innerText();
      check(welcomeText.includes('AI pair programming · Private by default'), 'welcome eyebrow uses product copy');
      check(!/local demo|Zero-config/i.test(welcomeText), 'welcome copy has no internal demo wording');
      check(!/above the composer is an ad|输入框上方是/.test(welcomeText), 'welcome lead has no ad sentence');
      check((await page.locator('.sidebar-note').innerText()).trim() === 'Ads never affect AI answers.', 'sidebar note is shortened');

      // Reject non-essential -> banner gone, non-personalized paid ad
      await page.click('[data-testid="consent-reject"]');
      await page.waitForSelector('[data-testid="consent-banner"]', { state: 'detached' });
      await waitForPaidAd(page);
      const paidCard = page.locator('[data-testid="ad-card"]');
      const paidCampaign = await paidCard.getAttribute('data-campaign-id');
      check(['cmp_nimbus_cpm', 'cmp_linecraft_flat'].includes(paidCampaign), `reject serves a non-targeted paid campaign (${paidCampaign})`);
      check((await paidCard.getAttribute('data-personalized')) === 'false', 'rejected visitor receives non-personalized ad');
      check((await paidCard.innerText()).includes('Sponsored') === false, 'ad card never uses the word "Sponsored"');
      const paidBox = await rectOf(page, '[data-testid="ad-card"]');
      check(paidBox.height >= 84 && paidBox.height <= 94, `desktop paid ad card height is 84-94px (${paidBox.height.toFixed(1)}px)`);
      const footerColor = await page.locator('.ad-footer').evaluate((el) => getComputedStyle(el).color);
      check(footerColor === 'rgb(122, 88, 38)', `D-03 paid ad footer color is #7A5826 (computed ${footerColor})`);
      const footerContrast = await page.evaluate(() => {
        const lum = (rgb) => {
          const [r, g, b] = rgb.match(/\d+/g).map(Number).map((v) => {
            const s = v / 255;
            return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
          });
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        const fg = lum(getComputedStyle(document.querySelector('.ad-footer')).color);
        const bg = lum(getComputedStyle(document.querySelector('.ad-card')).backgroundColor);
        return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
      });
      check(footerContrast >= 5.5, `ad footer contrast is >= 5.5:1 (${footerContrast.toFixed(2)}:1)`);
      const bodyText = await page.evaluate(() => document.body.innerText);
      const sepCount = bodyText.split('Ads are separate from AI answers').length - 1;
      check(sepCount === 1, `separation sentence appears exactly once on default chat (${sepCount})`);
      check(!/chat_top_banner|local demo|clearly labeled ad slot/i.test(bodyText), 'chat page has no internal keys or demo wording');
      await shot(page, '03-desktop-chat-paid.png');

      // Why popover: opens above card, does not move composer, ESC closes and returns focus
      const compTopBefore = (await rectOf(page, '.composer')).top;
      await page.click('[data-testid="ad-why-toggle"]');
      await page.waitForSelector('[data-testid="ad-why-text"]');
      await page.waitForTimeout(150);
      const compTopAfter = (await rectOf(page, '.composer')).top;
      check(Math.abs(compTopAfter - compTopBefore) < 0.5, 'desktop Why popover does not move the composer');
      const whyPos = await page.locator('[data-testid="ad-why-text"]').evaluate((el) => {
        const cs = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        const card = document.querySelector('[data-testid="ad-card"]').getBoundingClientRect();
        return { position: cs.position, bottom: r.bottom, cardTop: card.top, width: r.width };
      });
      check(whyPos.position === 'absolute' && whyPos.bottom <= whyPos.cardTop, 'desktop Why panel is a popover anchored above the ad card');
      const whyText = await page.locator('[data-testid="ad-why-text"]').innerText();
      check(whyText.includes('Non-personalized — shown based on placement and language only.'), 'non-personalized why reason is explicit');
      check(whyText.includes('Advertiser') && whyText.includes('Paid for by') && whyText.includes('Data used'), 'why panel lists advertiser, payer, and data use');
      check(whyText.includes('No conversation content is used.'), 'why panel states no conversation content is used');
      check(whyText.includes('Ads are separate from AI answers and never change AI responses.'), 'why panel keeps the required separation statement');
      check((await page.locator('[data-testid="ad-why-settings-link"]').getAttribute('href')) === '/privacy-settings', 'why panel links to /privacy-settings');
      check((await page.locator('.ad-why-short').count()) === 0 || (await page.locator('.ad-why-short').evaluate((el) => getComputedStyle(el).opacity)) === '1', 'why-short text has full opacity');
      check((await page.locator('[data-testid="ad-why-toggle"]').getAttribute('aria-expanded')) === 'true', 'why toggle exposes aria-expanded=true');
      const focusInPanel = await page.evaluate(() => Boolean(document.activeElement?.closest('.ad-why-panel')));
      check(focusInPanel, 'opening the desktop Why popover moves focus into the panel');
      await shot(page, '04-desktop-why-popover.png');
      await page.keyboard.press('Escape');
      await page.waitForSelector('[data-testid="ad-why-text"]', { state: 'detached' });
      await page.waitForTimeout(120);
      const focusBack = await page.evaluate(() => document.activeElement?.getAttribute('data-testid'));
      check(focusBack === 'ad-why-toggle', 'ESC closes the Why popover and returns focus to the toggle');

      // Language switch persistence
      await page.click('[data-testid="lang-zh"]');
      await page.waitForFunction(() => document.querySelector('h1')?.textContent?.includes('今天想写点什么'));
      check((await page.evaluate(() => localStorage.getItem('cg_lang_v1'))) === 'zh', 'language switch persists zh in localStorage');
      check((await page.evaluate(() => document.documentElement.lang)) === 'zh-CN', 'html lang updates to zh-CN');
      check((await page.locator('.chat-subtitle').innerText()) === 'AI 编程助手', 'Chinese topbar subtitle is 产品文案');
      await shot(page, '05-chinese-ui.png');
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForSelector('[data-testid="welcome"]');
      check((await page.locator('h1').first().innerText()).includes('今天想写点什么'), 'Chinese preference persists after reload');
      await page.click('[data-testid="lang-en"]');
      await page.waitForFunction(() => document.querySelector('h1')?.textContent?.includes('What are you building today'));
      check((await page.evaluate(() => localStorage.getItem('cg_lang_v1'))) === 'en', 'language switch back to en persists');

      // Chat in English (non-personalized consent: no context upload)
      await page.waitForSelector('[data-testid="ad-card"]');
      await page.fill('[data-testid="composer-input"]', 'How do I debounce a function in TypeScript?');
      await page.click('[data-testid="send-button"]');
      await page.waitForSelector('.msg-assistant .assistant-bubble', { timeout: 15000 });
      await page.waitForSelector('[data-testid="typing-indicator"]', { state: 'detached', timeout: 15000 }).catch(() => {});
      const replyText = await page.locator('.msg-assistant .assistant-bubble').last().innerText();
      check(replyText.length > 40, 'assistant replies in English mock mode');
      check(!replyText.includes('Nimbus Cloud') && !replyText.includes('Linecraft'), 'AI reply contains no ad copy');
      check((await page.locator('[data-testid="chat-title"]').innerText()).toLowerCase().includes('debounce'), 'chat session title is derived from the user message');
      check((await page.locator('.assistant-tag').first().innerText()).length > 0, 'assistant message keeps the AI tag');

      // Code block + syntax highlight + copy
      const codeBlock = page.locator('.code-block').first();
      await codeBlock.waitFor();
      const codeHeadH = await page.locator('.code-block-head').first().evaluate((el) => el.getBoundingClientRect().height);
      check(Math.abs(codeHeadH - 34) < 1.5, `code block header is 34px (${codeHeadH.toFixed(1)}px)`);
      const tokCounts = await page.evaluate(() => {
        const el = document.querySelector('.code-block');
        return {
          kw: el.querySelectorAll('.tok-kw').length,
          str: el.querySelectorAll('.tok-str').length,
          com: el.querySelectorAll('.tok-com').length,
          fn: el.querySelectorAll('.tok-fn').length,
        };
      });
      check(tokCounts.kw > 0 && tokCounts.str > 0 && tokCounts.com > 0 && tokCounts.fn > 0, `code block has lightweight syntax highlighting (kw=${tokCounts.kw}, str=${tokCounts.str}, com=${tokCounts.com}, fn=${tokCounts.fn})`);
      await page.locator('.code-copy-btn').first().click();
      await page.waitForFunction(() => document.querySelector('.code-copy-btn')?.textContent?.includes('Copied'));
      check(true, 'code block copy button shows Copied feedback');

      // Message ActionBar: Copy / Regenerate
      await page.locator('.msg-assistant').first().hover();
      await page.waitForTimeout(250);
      const actionsOpacity = await page.locator('[data-testid="msg-actions"]').first().evaluate((el) => getComputedStyle(el).opacity);
      check(actionsOpacity === '1', 'assistant message action bar is visible on hover');
      await page.locator('[data-testid="msg-copy"]').first().click();
      await page.waitForFunction(() => document.querySelector('[data-testid="msg-copy"]')?.textContent?.includes('Copied'));
      check(true, 'message Copy action shows Copied feedback');
      const assistantBefore = await page.locator('.msg-assistant').count();
      const regen = page.locator('[data-testid="msg-regenerate"]');
      check((await regen.count()) === 1, 'Regenerate is offered only on the last assistant message');
      await regen.click();
      await page.waitForSelector('[data-testid="typing-indicator"]', { timeout: 5000 }).catch(() => {});
      await page.waitForSelector('[data-testid="typing-indicator"]', { state: 'detached', timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(300);
      const assistantAfter = await page.locator('.msg-assistant').count();
      check(assistantAfter === assistantBefore, 'Regenerate replaces the last assistant reply (no duplicate message)');
      await page.mouse.move(10, 10);
      await page.waitForTimeout(200);
      await shot(page, '06-desktop-chat-messages.png');

      // Dark theme via ThemeSwitch
      await page.click('[data-testid="theme-dark"]');
      await page.waitForTimeout(250);
      check((await page.evaluate(() => document.documentElement.dataset.theme)) === 'dark', 'ThemeSwitch sets data-theme=dark');
      check((await page.evaluate(() => localStorage.getItem('cg_theme_v1'))) === 'dark', 'theme preference persists in cg_theme_v1');
      const darkBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
      check(darkBg === 'rgb(11, 15, 23)', `dark theme applies dark page background (${darkBg})`);
      const darkAdBg = await page.locator('[data-testid="ad-card"]').evaluate((el) => getComputedStyle(el).backgroundColor);
      check(darkAdBg === 'rgb(28, 23, 16)', `dark theme uses warm dark ad card background (${darkAdBg})`);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForSelector('[data-testid="ad-card"]');
      check((await page.evaluate(() => document.documentElement.dataset.theme)) === 'dark', 'dark theme persists after reload without flash');
      await shot(page, '07-desktop-dark-chat.png');
      await page.click('[data-testid="theme-light"]');
      await page.waitForTimeout(250);
      check((await page.evaluate(() => document.documentElement.dataset.theme)) === 'light', 'ThemeSwitch returns to light theme');
      check((await page.evaluate(() => localStorage.getItem('cg_theme_v1'))) === 'light', 'light theme preference persisted');

      // No external requests (CSP self-hosted only)
      const external = requests.filter((u) => !u.startsWith(BASE) && !u.startsWith('data:') && !u.startsWith('blob:'));
      check(external.length === 0, `chat page loads no external scripts/fonts/CDN (${external.length} external requests)`);
      const csp = await page.evaluate(async () => {
        const res = await fetch('/');
        return res.headers.get('content-security-policy') ?? '';
      });
      check(csp.includes("script-src 'self'"), 'CSP keeps script-src self');
      await context.close();
    }

    // ============================================================
    // Phase 2 — Pause non-targeted campaigns; opt-in + topic match -> personalized ad; privacy settings
    // ============================================================
    console.log('\nPhase 2: Pause non-targeted campaigns, opt-in personalization + topic match, privacy settings');
    {
      const pause1 = await adminApi('/api/admin/campaigns/cmp_nimbus_cpm/pause', { method: 'POST', body: '{}' });
      const pause2 = await adminApi('/api/admin/campaigns/cmp_linecraft_flat/pause', { method: 'POST', body: '{}' });
      check(pause1.status === 200 && pause2.status === 200, 'admin API pauses Nimbus and Linecraft for deterministic personalization');

      const { context, page } = await openPage(browser, { width: 1280, height: 900 });
      await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('[data-testid="consent-banner"]');
      await page.click('[data-testid="consent-accept"]');
      await page.waitForSelector('[data-testid="consent-banner"]', { state: 'detached' });
      await page.waitForSelector('[data-testid="ad-card"]');
      check((await page.locator('[data-testid="ad-card"]').getAttribute('data-ad-type')) === 'house', 'accepted visitor without topics sees house ad (targeted campaigns stay gated)');

      await page.fill('[data-testid="composer-input"]', 'How do I design a REST API backend with Express and TypeScript?');
      await page.click('[data-testid="send-button"]');
      await page.waitForSelector('.msg-assistant .assistant-bubble', { timeout: 15000 });
      await page.waitForSelector('[data-testid="typing-indicator"]', { state: 'detached', timeout: 15000 }).catch(() => {});

      await page.waitForSelector('[data-testid="ad-card"][data-campaign-id="cmp_pulse_cpc"]', { timeout: 15000 });
      await page.waitForTimeout(1500);
      const pCard = page.locator('[data-testid="ad-card"][data-campaign-id="cmp_pulse_cpc"]');
      check((await pCard.getAttribute('data-personalized')) === 'true', 'topic match yields a personalized ad (Pulse API)');
      check((await pCard.locator('.ad-badge').innerText()).trim() === 'Ad', 'personalized ad still shows the "Ad" badge');
      const pBox = await rectOf(page, '[data-testid="ad-card"]');
      check(pBox.height >= 84 && pBox.height <= 94, `personalized desktop ad card stays 84-94px (${pBox.height.toFixed(1)}px)`);
      await page.click('[data-testid="ad-why-toggle"]');
      await page.waitForSelector('[data-testid="ad-why-text"]');
      const pWhy = await page.locator('[data-testid="ad-why-text"]').innerText();
      check(pWhy.includes('Matched topics: API, Backend'), 'why panel names the matched topics (API, Backend)');
      check(pWhy.includes('Personalized'), 'why panel marks the ad as personalized');
      check(pWhy.includes('Topic tags from recent chats'), 'why panel explains topic-tag data use');
      check(pWhy.includes('Ads are separate from AI answers and never change AI responses.'), 'personalized why panel keeps separation statement');
      check((await page.locator('[data-testid="ad-why-settings-link"]').getAttribute('href')) === '/privacy-settings', 'personalized why panel links to privacy settings');
      await page.waitForTimeout(400);
      await shot(page, '08-personalized-ad-why.png');

      // Privacy settings
      await page.click('[data-testid="ad-why-settings-link"]');
      await page.waitForSelector('[data-testid="privacy-settings-page"]');
      check(new URL(page.url()).pathname === '/privacy-settings', 'why link navigates to /privacy-settings');
      const toggle = page.locator('[data-testid="personalization-toggle"]');
      check(await toggle.isChecked(), 'personalization toggle is on after Accept all');
      check((await toggle.getAttribute('role')) === 'switch' && (await toggle.getAttribute('aria-checked')) === 'true', 'personalization switch exposes role=switch and aria-checked=true');
      check((await page.locator('[data-testid="personalization-status"]').innerText()).includes('On'), 'status pill shows personalized ads on');
      const topicsText = await page.locator('[data-testid="privacy-topics"]').innerText();
      check(topicsText.includes('API') && topicsText.includes('Backend'), 'privacy settings lists stored topic tags (API, Backend)');
      check((await page.locator('[data-testid="gpc-status"]').innerText()).includes('not detected'), 'GPC status shows not detected');
      check((await page.locator('[data-testid="appearance-card"]').count()) === 1, 'privacy settings includes the Appearance card');
      await shot(page, '09-privacy-settings.png', true);

      // Appearance: theme switch inside privacy settings
      await page.click('[data-testid="theme-dark"]');
      await page.waitForTimeout(250);
      check((await page.evaluate(() => document.documentElement.dataset.theme)) === 'dark', 'Appearance card switches to dark theme');
      await shot(page, '10-privacy-settings-dark.png', true);
      await page.click('[data-testid="theme-light"]');
      await page.waitForTimeout(250);

      // Toggle off -> immediate topic deletion
      await toggle.click({ force: true });
      await page.waitForFunction(() => document.querySelector('[data-testid="personalization-status"]')?.textContent?.includes('Off'));
      await page.waitForSelector('[data-testid="privacy-action-message"]');
      await page.waitForFunction(() => document.querySelector('[data-testid="privacy-topics"]')?.textContent?.includes('No topic tags'));
      check((await toggle.getAttribute('aria-checked')) === 'false', 'switch aria-checked updates to false');
      const sessionId = await page.evaluate(() => sessionStorage.getItem('cg_ad_session_v1'));
      const stateOff = await (await fetch(`${BASE}/api/privacy/consent?session_id=${encodeURIComponent(sessionId)}`)).json();
      check(stateOff.consent.personalization === false && stateOff.topics.length === 0, 'withdrawing consent immediately deletes stored topics on the server');
      await shot(page, '11-privacy-settings-opted-out.png', true);

      // Do Not Sell or Share
      await page.click('[data-testid="do-not-sell"]');
      await page.waitForFunction(() => document.querySelector('[data-testid="privacy-action-message"]')?.textContent?.includes('We do not sell or share'));
      check((await page.locator('[data-testid="personalization-status"]').innerText()).includes('Off'), 'Do Not Sell keeps personalized ads off');

      // Toggle on again (keyboard-operable switch)
      await toggle.focus();
      await page.keyboard.press('Space');
      await page.waitForFunction(() => document.querySelector('[data-testid="personalization-status"]')?.textContent?.includes('On'));
      check((await page.locator('[data-testid="personalization-toggle"]').isChecked()) === true, 'personalization can be re-enabled via keyboard (Space) in settings');

      // Delete my ad data
      await page.click('[data-testid="delete-ad-data"]');
      await page.waitForFunction(() => document.querySelector('[data-testid="privacy-action-message"]')?.textContent?.includes('Deleted'));
      const stateDeleted = await (await fetch(`${BASE}/api/privacy/consent?session_id=${encodeURIComponent(sessionId)}`)).json();
      check(stateDeleted.consent === null && stateDeleted.topics.length === 0, 'Delete my ad data removes consent record and topics');
      check((await page.locator('.settings-meta').innerText()).includes('Not decided yet'), 'settings show "Not decided yet" after deletion');
      await shot(page, '12-privacy-settings-deleted.png', true);

      await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('[data-testid="consent-banner"]');
      check(true, 'consent banner returns after deleting ad data');
      await context.close();
    }

    // ============================================================
    // Phase 3 — Advertise page
    // ============================================================
    console.log('\nPhase 3: Advertise page with USD pricing, topic targeting, submit');
    let newCampaignId = null;
    {
      const { context, page } = await openPage(browser, { width: 1280, height: 900 });
      await page.goto(`${BASE}/advertise`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('[data-testid="advertise-form"]');
      const pageText = await page.locator('body').innerText();
      check(pageText.includes('$4.00') && pageText.includes('$0.40') && pageText.includes('$399'), 'rate card shows USD prices ($4.00 CPM, $0.40 CPC, $399 flat)');
      check(pageText.includes('Privacy Policy') && pageText.includes('Terms of Service'), 'advertise footer links to Privacy Policy and Terms');
      check(pageText.includes('Direct-sold ad slot · Developer audience'), 'advertise eyebrow uses audience copy, not internal key');
      check((await page.locator('.mono-chip').innerText()) === 'chat_top_banner', 'placement field shows chat_top_banner as a mono chip');
      check((pageText.split('chat_top_banner').length - 1) === 1, 'internal key chat_top_banner appears only once (read-only placement chip)');
      check((await page.locator('.slot-preview .ad-card-static').count()) === 1, 'slot preview reuses the real compact ad card');
      check((await page.locator('.slot-preview .ad-badge').innerText()).trim() === 'Ad', 'slot preview keeps the Ad badge');
      const previewH = (await rectOf(page, '.slot-preview .ad-card-static')).height;
      check(previewH >= 84 && previewH <= 96, `slot preview ad card matches compact ad height (${previewH.toFixed(1)}px)`);
      const heroGradient = await page.locator('.advertise-hero h1 em').evaluate((el) => getComputedStyle(el).backgroundImage);
      check(heroGradient === 'none', 'advertise hero keyword uses solid accent (no gradient text)');
      check((await overflowOf(page)) <= 1, 'desktop advertise has no horizontal overflow');
      await shot(page, '13-advertise-page.png', true);

      await page.fill('#advertiser_name', 'E2E Analytics');
      await page.fill('#contact', 'ads@e2e.example');
      await page.selectOption('#objective', 'Sign-ups');
      await page.click('[data-testid="billing-cpm"]');
      await page.fill('#budget', '100');
      const today = new Date();
      const fmt = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const start = fmt(today);
      const endDate = new Date(today.getTime() + 14 * 24 * 3600 * 1000);
      const end = fmt(endDate);
      await page.fill('#start_date', start);
      await page.fill('#end_date', end);
      await page.check('[data-testid="topic-databases"]');
      await page.check('[data-testid="topic-backend"]');
      await page.fill('#title', 'E2E Analytics — SQL insights for developer teams');
      await page.fill('#description', 'Query your product database in seconds with a developer-first analytics API. No credit card required.');
      await page.fill('#cta_text', 'Start free');
      await page.fill('#landing_url', 'https://e2e.example/analytics');
      await page.waitForTimeout(700);
      const quoteText = await page.locator('[data-testid="quote-panel"]').innerText();
      check(quoteText.includes('$'), 'quote panel shows a USD estimate');
      const quoteBg = await page.locator('[data-testid="quote-panel"]').evaluate((el) => getComputedStyle(el).backgroundColor);
      check(quoteBg === 'rgb(241, 243, 247)', `quote panel uses light surface-2 background (${quoteBg})`);
      await page.locator('#apply').scrollIntoViewIfNeeded();
      await page.waitForTimeout(300);
      await shot(page, '14-advertise-form-topics.png', true);
      await page.click('[data-testid="submit-application"]');
      await page.waitForSelector('[data-testid="application-success"]', { timeout: 15000 });
      const successText = await page.locator('[data-testid="application-success"]').innerText();
      check(/Submitted/i.test(successText) && /Application ID/i.test(successText), 'application success card is shown');
      check(successText.includes('Databases') && successText.includes('Backend'), 'success summary shows topic targeting (Databases, Backend)');
      await page.locator('[data-testid="application-success"]').scrollIntoViewIfNeeded();
      await page.waitForTimeout(200);
      await shot(page, '15-application-success.png', true);

      const overview = await adminApi('/api/admin/overview');
      const created = overview.body.campaigns.find((c) => c.advertiser.name === 'E2E Analytics');
      check(Boolean(created), 'new application appears in admin overview');
      check(created.status === 'pending_review', 'new application starts in pending_review');
      check(JSON.stringify(created.topics) === JSON.stringify(['databases', 'backend']), 'new application persists topic targeting');
      newCampaignId = created.id;
      await context.close();
    }

    // ============================================================
    // Phase 4 — Admin dashboard, skeleton, personalization stats, review modal focus, activate
    // ============================================================
    console.log('\nPhase 4: Admin login, skeleton, personalization metrics, review modal, activation');
    {
      const { context, page } = await openPage(browser, { width: 1280, height: 1000 });
      await page.goto(`${BASE}/admin`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('[data-testid="admin-login"]');
      check((await page.locator('.login-card h1').innerText()) === 'Ad admin console', 'admin login page is English');
      check((await overflowOf(page)) <= 1, 'admin login has no horizontal overflow');
      await shot(page, '16-admin-login.png');

      await page.route('**/api/admin/overview', async (route) => {
        await new Promise((r) => setTimeout(r, 900));
        try {
          await route.continue();
        } catch {
          // page may have moved on
        }
      });
      await page.fill('#admin-token', TOKEN);
      await page.click('.login-submit');
      await page.waitForSelector('[data-testid="admin-loading"]', { timeout: 5000 });
      const skeletonKpis = await page.locator('.kpi-skeleton').count();
      check(skeletonKpis === 6, `admin loading state renders 6 KPI skeleton cards (${skeletonKpis})`);
      await shot(page, '17-admin-loading-skeleton.png');
      await page.waitForSelector('[data-testid="kpi-personalized"]', { timeout: 15000 });
      await page.waitForSelector('[data-testid="campaign-card"]');
      await page.unroute('**/api/admin/overview');

      const personalized = Number((await page.locator('[data-testid="kpi-personalized"]').innerText()).replace(/[^0-9]/g, ''));
      const nonPersonalized = Number((await page.locator('[data-testid="kpi-non-personalized"]').innerText()).replace(/[^0-9]/g, ''));
      check(personalized >= 1, `dashboard counts personalized impressions (${personalized})`);
      check(nonPersonalized > 0, `dashboard counts non-personalized impressions (${nonPersonalized})`);
      check((await page.locator('[data-testid="kpi-impressions"]').innerText()).length > 0, 'dashboard renders impression KPI');
      check((await page.locator('.kpi-card').count()) === 6, 'dashboard renders 6 KPI cards');
      const kpiSubFs = await page.locator('.kpi-sub').first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
      check(kpiSubFs >= 12, `KPI sub text is >= 12px (${kpiSubFs}px)`);
      const heading = await page.locator('.admin-heading h1').innerText();
      check(heading === 'Delivery overview', 'admin dashboard heading is English');
      check((await page.locator('.section-kicker').first().innerText()).toLowerCase() === 'ad operations', 'admin kicker is Ad Operations');
      const dashText = await page.locator('.admin-main').innerText();
      check(dashText.includes('$'), 'dashboard displays USD revenue');
      check((await overflowOf(page)) <= 1, 'desktop admin has no horizontal overflow');
      await shot(page, '18-admin-dashboard.png', true);

      // Dark admin via system preference
      await page.emulateMedia({ colorScheme: 'dark' });
      await page.waitForTimeout(250);
      check((await page.evaluate(() => document.documentElement.dataset.theme)) === 'dark', 'system dark preference switches admin to dark theme');
      await shot(page, '19-admin-dashboard-dark.png', true);
      await page.emulateMedia({ colorScheme: 'light' });
      await page.waitForTimeout(250);

      // Language switch on admin
      await page.locator('[data-testid="lang-zh"]').click();
      await page.waitForFunction(() => document.querySelector('.admin-heading h1')?.textContent === '投放总览');
      check(true, 'admin dashboard switches to Chinese');
      await page.locator('[data-testid="lang-en"]').click();
      await page.waitForFunction(() => document.querySelector('.admin-heading h1')?.textContent === 'Delivery overview');
      check(true, 'admin dashboard switches back to English');

      const e2eCard = page.locator('[data-testid="campaign-card"]', { hasText: 'E2E Analytics' });
      await e2eCard.scrollIntoViewIfNeeded();
      check((await e2eCard.locator('[data-testid="campaign-topics"]').innerText()).includes('Databases'), 'campaign card shows topic targeting');
      await e2eCard.locator('[data-testid="review-button"]').click();
      await page.waitForSelector('[data-testid="review-modal"]');
      await page.waitForTimeout(120);
      const modalState = await page.evaluate(() => {
        const modal = document.querySelector('[data-testid="review-modal"]');
        const active = document.activeElement;
        return {
          role: modal.getAttribute('role'),
          ariaModal: modal.getAttribute('aria-modal'),
          focusInside: Boolean(active && modal.contains(active)),
          radius: getComputedStyle(modal).borderRadius,
        };
      });
      check(modalState.role === 'dialog' && modalState.ariaModal === 'true', 'review modal keeps dialog semantics');
      check(modalState.focusInside, 'opening the review modal moves focus inside');
      check(modalState.radius === '16px', `review modal radius is 16px (${modalState.radius})`);
      for (let i = 0; i < 24; i += 1) {
        await page.keyboard.press('Tab');
      }
      const trapped = await page.evaluate(() => Boolean(document.activeElement?.closest('[data-testid="review-modal"]')));
      check(trapped, 'Tab focus is trapped inside the review modal');
      const reviewTopics = await page.locator('[data-testid="review-topics"]').innerText();
      check(reviewTopics.includes('Databases') && reviewTopics.includes('Backend'), 'review modal shows topic targeting');
      const previewBadge = await page.locator('.review-ad-preview .ad-badge').innerText();
      check(previewBadge.trim() === 'Ad', 'review modal creative preview keeps Ad badge');
      await shot(page, '20-admin-review-modal.png');

      // ESC closes and returns focus to the trigger
      await page.keyboard.press('Escape');
      await page.waitForSelector('[data-testid="review-modal"]', { state: 'detached' });
      await page.waitForTimeout(120);
      const restored = await page.evaluate(() => document.activeElement?.getAttribute('data-testid'));
      check(restored === 'review-button', `closing the review modal returns focus to the trigger (${restored})`);

      await e2eCard.locator('[data-testid="review-button"]').click();
      await page.waitForSelector('[data-testid="review-modal"]');
      await page.fill('[data-testid="review-note"]', 'Approved for E2E test — landing page and topic targeting verified.');
      await page.click('[data-testid="approve-button"]');
      await page.waitForSelector('[data-testid="review-modal"]', { state: 'detached', timeout: 15000 });
      await page.waitForSelector('[data-testid="toast"]');
      const toastText = await page.locator('[data-testid="toast"]').innerText();
      check(/Approved|live/i.test(toastText), 'approval toast confirms activation');

      let approved = null;
      for (let i = 0; i < 20; i += 1) {
        const ov = await adminApi('/api/admin/overview');
        approved = ov.body.campaigns.find((c) => c.id === newCampaignId);
        if (approved && approved.status === 'active') break;
        await page.waitForTimeout(250);
      }
      check(approved && approved.status === 'active', 'approved campaign becomes active');
      await page.waitForTimeout(500);
      await page.locator('[data-testid="campaign-card"]', { hasText: 'E2E Analytics' }).scrollIntoViewIfNeeded();
      await shot(page, '21-admin-approved.png', true);
      await context.close();
    }

    // ============================================================
    // Phase 5 — Legal pages and 404
    // ============================================================
    console.log('\nPhase 5: Privacy Policy, Terms, 404');
    {
      const { context, page } = await openPage(browser, { width: 1280, height: 900 });
      await page.goto(`${BASE}/privacy`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('[data-testid="privacy-policy-page"]');
      const privacyText = await page.locator('[data-testid="privacy-policy-page"]').innerText();
      check(privacyText.includes('Privacy Policy') && privacyText.includes('[Company Name]'), 'privacy policy page renders template with placeholders');
      check(privacyText.includes('Ads are separate from AI answers and never change AI responses.'), 'privacy policy states ad/AI separation');
      check(privacyText.includes('Global Privacy Control'), 'privacy policy documents GPC');
      check((await page.locator('a[href="/privacy-settings"]').count()) > 0, 'privacy policy links to privacy settings');
      check((await overflowOf(page)) <= 1, 'desktop privacy policy has no horizontal overflow');
      await shot(page, '22-privacy-policy.png', true);

      await page.goto(`${BASE}/terms`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('[data-testid="terms-page"]');
      const termsText = await page.locator('[data-testid="terms-page"]').innerText();
      check(termsText.includes('Terms of Service') && termsText.includes('[Jurisdiction]'), 'terms page renders template with placeholders');
      check(termsText.includes('$4.00') && termsText.includes('$0.40') && termsText.includes('$399.00'), 'terms page lists USD rates');
      check(termsText.includes('No online payment yet'), 'terms page states no online payment yet');
      await shot(page, '23-terms.png', true);

      await page.goto(`${BASE}/definitely-not-a-page`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.notfound-card');
      const nfText = await page.locator('.notfound-card').innerText();
      check(nfText.includes('This page does not exist') && nfText.includes('Back to chat workspace'), '404 page is localized in English');
      await shot(page, '24-404.png');
      await context.close();
    }

    // ============================================================
    // Phase 6 — Mobile 390 / 375 and tablet 768
    // ============================================================
    console.log('\nPhase 6: Mobile 390x844, 375x667 and tablet 768x1024');
    {
      const { context, page } = await openPage(browser, { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
      await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('[data-testid="consent-banner"]');
      check((await overflowOf(page)) <= 1, 'mobile 390 consent banner has no horizontal overflow');
      const mobileButtons = await page.locator('.consent-actions .consent-btn').evaluateAll((els) => els.map((el) => el.getBoundingClientRect().width));
      check(mobileButtons.length === 3 && mobileButtons.every((w) => Math.abs(w - mobileButtons[0]) < 1.5), 'mobile consent buttons stack at equal width');
      const mbanner = await rectOf(page, '[data-testid="consent-banner"]');
      check(mbanner.height <= 844 * 0.78 + 2, `mobile consent banner fits within 78dvh (${Math.round(mbanner.height)}px)`);
      await shot(page, '25-mobile-consent.png');
      await page.click('[data-testid="consent-reject"]');
      await page.waitForSelector('[data-testid="consent-banner"]', { state: 'detached' });
      await waitForAd(page);
      const adBox = await rectOf(page, '[data-testid="ad-card"]');
      const inputBox = await rectOf(page, '[data-testid="composer-input"]');
      check(adBox && inputBox && adBox.bottom <= inputBox.top + 1, 'mobile ad slot stays above the composer');
      check(adBox.height >= 88 && adBox.height <= 96, `mobile 390 ad card height is 88-96px (${adBox.height.toFixed(1)}px)`);
      check((await page.locator('.ad-badge').innerText()).trim() === 'Ad', 'mobile ad badge is "Ad"');
      const inputFs = await page.locator('[data-testid="composer-input"]').evaluate((el) => getComputedStyle(el).fontSize);
      check(inputFs === '16px', `mobile composer input font-size is 16px (${inputFs})`);
      const sendH = (await rectOf(page, '.send-btn')).height;
      check(sendH >= 36, `mobile send button height is >= 36px (${sendH}px)`);
      const closeBox = await rectOf(page, '[data-testid="ad-close"]');
      check(closeBox.width >= 32 && closeBox.height >= 32, `mobile ad close hit target is >= 32px (${closeBox.width}x${closeBox.height})`);
      check((await overflowOf(page)) <= 1, 'mobile 390 chat has no horizontal overflow');
      await shot(page, '26-mobile-chat.png');

      await page.click('[data-testid="ad-why-toggle"]');
      await page.waitForSelector('[data-testid="ad-why-text"]');
      await page.waitForTimeout(150);
      const inlineWhy = await page.locator('[data-testid="ad-why-text"]').evaluate((el) => {
        const cs = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        const card = document.querySelector('[data-testid="ad-card"]').getBoundingClientRect();
        return { position: cs.position, height: r.height, insideCard: r.top >= card.top && r.bottom <= card.bottom + 1 };
      });
      check(inlineWhy.position === 'static' && inlineWhy.insideCard, 'mobile Why panel expands inline inside the card');
      check(inlineWhy.height <= 844 * 0.4 + 2, `mobile Why panel max height fits 40dvh (${Math.round(inlineWhy.height)}px)`);
      check((await overflowOf(page)) <= 1, 'mobile Why open has no horizontal overflow');
      await shot(page, '27-mobile-why-inline.png');
      await page.click('[data-testid="ad-why-toggle"]');

      // Mobile drawer focus trap
      await page.click('.mobile-menu');
      await page.waitForSelector('.sidebar.is-open');
      await page.waitForTimeout(120);
      const drawerFocus = await page.evaluate(() => Boolean(document.activeElement?.closest('.sidebar')));
      check(drawerFocus, 'mobile sidebar drawer moves focus inside');
      await page.keyboard.press('Tab');
      await page.keyboard.press('Tab');
      const stillInside = await page.evaluate(() => Boolean(document.activeElement?.closest('.sidebar')));
      check(stillInside, 'mobile sidebar drawer traps Tab focus');
      await shot(page, '28-mobile-sidebar-drawer.png');
      await page.keyboard.press('Escape');
      await page.waitForSelector('.sidebar.is-open', { state: 'detached' }).catch(() => {});
      await page.waitForTimeout(150);
      const menuFocused = await page.evaluate(() => document.activeElement?.classList.contains('mobile-menu'));
      check(menuFocused, 'ESC closes the mobile drawer and returns focus to the menu button');

      // Dark mobile
      await page.emulateMedia({ colorScheme: 'dark' });
      await page.waitForTimeout(250);
      check((await page.evaluate(() => document.documentElement.dataset.theme)) === 'dark', 'mobile follows system dark preference');
      await shot(page, '29-mobile-chat-dark.png');
      await page.emulateMedia({ colorScheme: 'light' });
      await page.waitForTimeout(200);

      for (const [name, url, sel] of [
        ['30-mobile-privacy-settings', '/privacy-settings', '[data-testid="privacy-settings-page"]'],
        ['31-mobile-advertise', '/advertise', '[data-testid="advertise-form"]'],
        ['32-mobile-privacy-policy', '/privacy', '[data-testid="privacy-policy-page"]'],
        ['33-mobile-terms', '/terms', '[data-testid="terms-page"]'],
      ]) {
        await page.goto(`${BASE}${url}`, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector(sel);
        await page.waitForTimeout(300);
        check((await overflowOf(page)) <= 1, `mobile 390 ${url} has no horizontal overflow`);
        await shot(page, `${name}.png`);
      }
      await context.close();

      // 375x667 first-screen completeness + ad height
      const small = await openPage(browser, { width: 375, height: 667, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
      await small.page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
      await small.page.waitForSelector('[data-testid="consent-banner"]');
      check((await overflowOf(small.page)) <= 1, 'mobile 375 consent banner has no horizontal overflow');
      await small.page.click('[data-testid="consent-reject"]');
      await small.page.waitForSelector('[data-testid="consent-banner"]', { state: 'detached' });
      await waitForAd(small.page);
      const smallAd = await rectOf(small.page, '[data-testid="ad-card"]');
      check(smallAd.height >= 88 && smallAd.height <= 96, `mobile 375 ad card height is 88-96px (${smallAd.height.toFixed(1)}px)`);
      const firstScreen = await small.page.evaluate(() => {
        const header = document.querySelector('.chat-header').getBoundingClientRect();
        const h1 = document.querySelector('[data-testid="welcome"] h1').getBoundingClientRect();
        const cards = [...document.querySelectorAll('[data-testid="suggestion-card"]')].map((el) => el.getBoundingClientRect());
        const ad = document.querySelector('[data-testid="ad-card"]').getBoundingClientRect();
        const composer = document.querySelector('.composer').getBoundingClientRect();
        const send = document.querySelector('.send-btn').getBoundingClientRect();
        const vh = window.innerHeight;
        return {
          headerVisible: header.top >= 0 && header.height >= 48,
          h1Visible: h1.top >= header.bottom - 1 && h1.bottom <= vh,
          visibleCards: cards.filter((c) => c.top >= header.bottom && c.bottom <= vh).length,
          adComplete: ad.top >= header.bottom && ad.bottom <= vh,
          composerComplete: composer.top >= 0 && composer.bottom <= vh && send.bottom <= vh,
        };
      });
      check(firstScreen.headerVisible && firstScreen.h1Visible, '375x667 first screen shows header and welcome headline');
      check(firstScreen.visibleCards >= 2, `375x667 first screen shows at least 2 suggestion cards (${firstScreen.visibleCards})`);
      check(firstScreen.adComplete, '375x667 first screen shows the complete ad card');
      check(firstScreen.composerComplete, '375x667 first screen shows the complete composer and send button');
      check((await overflowOf(small.page)) <= 1, 'mobile 375 chat has no horizontal overflow');
      await shot(small.page, '34-mobile-375-chat.png');
      await small.context.close();

      // Tablet 768
      const tablet = await openPage(browser, { width: 768, height: 1024 });
      await tablet.page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
      await tablet.page.waitForSelector('[data-testid="consent-banner"]');
      await tablet.page.click('[data-testid="consent-reject"]');
      await tablet.page.waitForSelector('[data-testid="consent-banner"]', { state: 'detached' });
      await waitForAd(tablet.page);
      check((await overflowOf(tablet.page)) <= 1, 'tablet 768 chat has no horizontal overflow');
      const tabletMenu = await tablet.page.locator('.mobile-menu').evaluate((el) => getComputedStyle(el).display !== 'none');
      check(tabletMenu, 'tablet 768 uses the mobile drawer menu');
      const tabletAd = await rectOf(tablet.page, '[data-testid="ad-card"]');
      check(tabletAd.height >= 84 && tabletAd.height <= 94, `tablet ad card height stays compact (${tabletAd.height.toFixed(1)}px)`);
      await shot(tablet.page, '35-tablet-768-chat.png');
      await tablet.page.goto(`${BASE}/advertise`, { waitUntil: 'domcontentloaded' });
      await tablet.page.waitForSelector('[data-testid="advertise-form"]');
      const tabletCols = await tablet.page.locator('.advertise-layout').evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length);
      check(tabletCols === 1, `tablet advertise layout is single column (${tabletCols})`);
      check((await overflowOf(tablet.page)) <= 1, 'tablet 768 advertise has no horizontal overflow');
      await tablet.page.goto(`${BASE}/admin`, { waitUntil: 'domcontentloaded' });
      await tablet.page.waitForSelector('[data-testid="admin-login"]');
      await tablet.page.fill('#admin-token', TOKEN);
      await tablet.page.click('.login-submit');
      await tablet.page.waitForSelector('[data-testid="kpi-impressions"]');
      const kpiTops = await tablet.page.locator('.kpi-card').evaluateAll((els) => els.slice(0, 3).map((el) => Math.round(el.getBoundingClientRect().top)));
      check(kpiTops[0] === kpiTops[1] && kpiTops[2] > kpiTops[0], `tablet admin KPIs use 2 columns (${kpiTops.join(',')})`);
      check((await overflowOf(tablet.page)) <= 1, 'tablet 768 admin has no horizontal overflow');
      await shot(tablet.page, '36-tablet-768-admin.png');
      await tablet.context.close();
    }

    // ============================================================
    // Phase 7 — Global Privacy Control
    // ============================================================
    console.log('\nPhase 7: Global Privacy Control');
    {
      const { context, page } = await openPage(browser, { width: 1280, height: 900, gpc: true });
      await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('[data-testid="welcome"]');
      await page.waitForSelector('[data-testid="ad-card"]', { timeout: 15000 });
      check((await page.locator('[data-testid="consent-banner"]').count()) === 0, 'GPC suppresses the consent banner');
      check((await page.locator('[data-testid="ad-card"]').getAttribute('data-personalized')) === 'false', 'GPC forces non-personalized ads');
      await page.waitForTimeout(600);
      await shot(page, '37-gpc-chat.png');

      await page.goto(`${BASE}/privacy-settings`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('[data-testid="privacy-settings-page"]');
      check((await page.locator('[data-testid="gpc-status"]').innerText()).includes('Global Privacy Control detected'), 'privacy settings report GPC detected');
      check(await page.locator('[data-testid="personalization-toggle"]').isDisabled(), 'personalization toggle is disabled under GPC');
      check((await page.locator('[data-testid="personalization-status"]').innerText()).includes('Off'), 'personalization status is off under GPC');
      await shot(page, '38-gpc-privacy-settings.png', true);
      await context.close();
    }

    // ============================================================
    // Phase 8 — Dismiss, impression once, skeleton height, focus-visible, reduced motion
    // ============================================================
    console.log('\nPhase 8: Ad dismiss, impression once, skeleton height, focus-visible, reduced motion');
    {
      const { context, page } = await openPage(browser, { width: 1280, height: 900 });
      let impressionPosts = 0;
      page.on('request', (req) => {
        if (req.method() === 'POST' && req.url().includes('/api/ads/impression')) impressionPosts += 1;
      });
      await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('[data-testid="consent-banner"]');
      await page.click('[data-testid="consent-reject"]');
      await page.waitForSelector('[data-testid="consent-banner"]', { state: 'detached' });
      await waitForAd(page);
      await page.waitForTimeout(1600);
      check(impressionPosts === 1, `ad impression is reported exactly once (${impressionPosts})`);
      const href = await page.locator('[data-testid="ad-cta"]').getAttribute('href');
      check(href.startsWith('/api/ads/click/'), 'ad CTA points to the self-hosted click redirect, not the advertiser URL');
      check((await page.locator('[data-testid="ad-cta"]').getAttribute('target')) === '_blank', 'ad CTA opens in a new tab');
      check((await page.locator('[data-testid="ad-cta"]').getAttribute('rel')) === 'noopener noreferrer sponsored', 'ad CTA keeps rel="noopener noreferrer sponsored"');
      const adArticle = await page.locator('[data-testid="ad-card"]').evaluate((el) => el.tagName.toLowerCase());
      const adRegionRole = await page.locator('[data-testid="ad-region"]').getAttribute('role');
      check(adArticle === 'article' && adRegionRole === 'complementary', 'ad card keeps article + complementary semantics');

      // Focus-visible baseline
      await page.mouse.click(640, 40);
      await page.keyboard.press('Tab');
      await page.waitForTimeout(80);
      const firstFocus = await page.evaluate(() => {
        const el = document.activeElement;
        const cs = el ? getComputedStyle(el) : null;
        return el ? { tag: el.tagName, outlineStyle: cs.outlineStyle, outlineWidth: parseFloat(cs.outlineWidth), matches: el.matches(':focus-visible') } : null;
      });
      check(firstFocus && firstFocus.matches && firstFocus.outlineStyle === 'solid' && firstFocus.outlineWidth >= 2, `keyboard focus shows a visible 2px focus ring (${JSON.stringify(firstFocus)})`);
      await page.locator('[data-testid="composer-input"]').focus();
      const composerShadow = await page.locator('.composer').evaluate((el) => getComputedStyle(el).boxShadow);
      check(composerShadow.includes('3px'), 'composer shows a 3px focus-within ring');
      const placeholderColor = await page.locator('[data-testid="composer-input"]').evaluate((el) => getComputedStyle(el, '::placeholder').color);
      check(placeholderColor === 'rgb(91, 101, 119)', `composer placeholder uses --text-muted (#5B6577, computed ${placeholderColor})`);

      // Skeleton height equals loaded height (no CLS)
      const loadedH = (await rectOf(page, '[data-testid="ad-card"]')).height;
      await page.route('**/api/ads/serve*', async (route) => {
        await new Promise((r) => setTimeout(r, 1200));
        try {
          await route.continue();
        } catch {
          // ignore
        }
      });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForSelector('[data-testid="ad-skeleton"]');
      const skH = (await rectOf(page, '[data-testid="ad-skeleton"]')).height;
      check(Math.abs(skH - loadedH) <= 2, `desktop skeleton height matches loaded card (${skH.toFixed(1)}px vs ${loadedH.toFixed(1)}px)`);
      await page.waitForSelector('[data-testid="ad-card"]');
      await page.unroute('**/api/ads/serve*').catch(() => {});

      // Dismiss ad for the session
      await page.click('[data-testid="ad-close"]');
      await page.waitForSelector('[data-testid="ad-card"]', { state: 'detached' });
      check((await page.locator('[data-testid="ad-region"]').count()) === 0, 'closing the ad hides the ad slot for this session');
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForSelector('[data-testid="welcome"]');
      await page.waitForTimeout(400);
      check((await page.locator('[data-testid="ad-card"]').count()) === 0, 'dismissed ad stays hidden after reload (sessionStorage)');
      await context.close();

      // Mobile skeleton height
      const mctx = await openPage(browser, { width: 375, height: 667, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
      await mctx.page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
      await mctx.page.waitForSelector('[data-testid="consent-banner"]');
      await mctx.page.click('[data-testid="consent-reject"]');
      await mctx.page.waitForSelector('[data-testid="consent-banner"]', { state: 'detached' });
      await waitForAd(mctx.page);
      const mLoadedH = (await rectOf(mctx.page, '[data-testid="ad-card"]')).height;
      await mctx.page.route('**/api/ads/serve*', async (route) => {
        await new Promise((r) => setTimeout(r, 1200));
        try {
          await route.continue();
        } catch {
          // ignore
        }
      });
      await mctx.page.reload({ waitUntil: 'domcontentloaded' });
      await mctx.page.waitForSelector('[data-testid="ad-skeleton"]');
      const mSkH = (await rectOf(mctx.page, '[data-testid="ad-skeleton"]')).height;
      check(Math.abs(mSkH - mLoadedH) <= 2, `mobile skeleton height matches loaded card (${mSkH.toFixed(1)}px vs ${mLoadedH.toFixed(1)}px)`);
      await mctx.context.close();

      // Reduced motion
      const rctx = await openPage(browser, { width: 1280, height: 900, reducedMotion: 'reduce' });
      await rctx.page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
      await rctx.page.waitForSelector('[data-testid="ad-card"]');
      const rm = await rctx.page.evaluate(() => {
        const suggestion = getComputedStyle(document.querySelector('.suggestion-card'));
        const ad = getComputedStyle(document.querySelector('.ad-card'));
        return { trans: suggestion.transitionDuration, adAnim: ad.animationName };
      });
      check(rm.adAnim === 'none', 'reduced-motion: ad card has no entrance animation');
      check(parseFloat(rm.trans) < 0.01, `reduced-motion: transitions are effectively disabled (${rm.trans})`);
      await rctx.context.close();
    }

    // ============================================================
    // Phase 9 — Default ad config (no AD_* env overrides): consent → ad refresh race + layout/a11y fixes
    // ============================================================
    console.log('\nPhase 9: default ad config (min interval 15s, freq cap 3) — Reject/Accept/Customize flows, banner layout, hit targets, headings');
    {
      const DEFAULT_PORT = 8797;
      const DEFAULT_BASE = `http://127.0.0.1:${DEFAULT_PORT}`;
      const DEFAULT_DATA_DIR = path.join(ROOT, 'data-e2e-default');
      fs.rmSync(DEFAULT_DATA_DIR, { recursive: true, force: true });
      const defaultEnv = { ...process.env };
      delete defaultEnv.AD_MIN_INTERVAL_SECONDS;
      delete defaultEnv.AD_FREQ_CAP_PER_SESSION;
      defaultServer = spawn(process.execPath, ['dist/server/index.js'], {
        cwd: ROOT,
        env: {
          ...defaultEnv,
          NODE_ENV: 'production',
          PORT: String(DEFAULT_PORT),
          HOST: '127.0.0.1',
          ADMIN_TOKEN: TOKEN,
          DATA_DIR: DEFAULT_DATA_DIR,
          DATABASE_PATH: path.join(DEFAULT_DATA_DIR, 'adserver.db'),
          ACCESS_LOG: 'false',
          TRUST_PROXY: 'false',
          LLM_PROVIDER: 'mock',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      defaultServer.stdout.on('data', (d) => serverLog.push(String(d)));
      defaultServer.stderr.on('data', (d) => serverLog.push(String(d)));
      let defaultHealthy = false;
      for (let i = 0; i < 320; i += 1) {
        try {
          const res = await fetch(`${DEFAULT_BASE}/api/health`);
          if (res.ok) {
            defaultHealthy = true;
            break;
          }
        } catch {
          // retry
        }
        await new Promise((r) => setTimeout(r, 250));
      }
      if (!defaultHealthy) throw new Error(`Default-config E2E server did not become healthy. Logs:\n${serverLog.join('')}`);

      const trackAds = (page) => {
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
                next_eligible_at: body?.next_eligible_at,
                retry_after_ms: body?.retry_after_ms,
              });
            } else if (u.pathname === '/api/ads/context') {
              const body = await res.json();
              log.context.push(body);
            }
          } catch {
            // ignore unparsable responses
          }
        });
        return log;
      };

      // (a) 1280 default config: Reject → non-personalized paid ad, no house overwrite, no context upload
      {
        const { context, page } = await openPage(browser, { width: 1280, height: 900 });
        const log = trackAds(page);
        await page.goto(`${DEFAULT_BASE}/`, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('[data-testid="consent-banner"]');
        await page.waitForSelector('[data-testid="ad-card"]');
        await page.waitForTimeout(250);
        check(
          log.serve.length === 1 && log.serve[0].type === 'house' && log.serve[0].reason === 'consent_required',
          'default config: undecided visitor gets only house(consent_required)',
        );
        await page.click('[data-testid="consent-reject"]');
        await page.waitForSelector('[data-testid="consent-banner"]', { state: 'detached' });
        await page.waitForSelector('[data-testid="ad-card"]:not(.ad-card-house)');
        await page.waitForTimeout(2200);
        const card = page.locator('[data-testid="ad-card"]');
        check((await card.getAttribute('data-ad-type')) === 'paid', 'default config: Reject shows a paid ad (not house)');
        check((await card.getAttribute('data-personalized')) === 'false', 'default config: Reject shows a non-personalized ad');
        check(
          ['cmp_nimbus_cpm', 'cmp_linecraft_flat'].includes(await card.getAttribute('data-campaign-id')),
          'default config: Reject serves an untargeted campaign',
        );
        check(
          log.serve.length === 2 && log.serve[1].type === 'paid' && log.serve[1].reason === 'eligible',
          `default config: exactly 2 serve requests house → paid with no min_interval overwrite (${log.serve.map((s) => `${s.type}:${s.reason}`).join(' → ')})`,
        );
        check(
          !log.serve.some((s) => s.reason === 'min_interval' || s.reason === 'frequency_capped'),
          'default config: no house fallback after Reject',
        );
        check(log.context.length === 0, 'default config: rejected visitor never uploads ad context');
        check(
          (await page.locator('.ad-why-short').innerText()).includes('Non-personalized · placement & language only'),
          'default config: rejected paid ad keeps the non-personalized short disclosure',
        );
        await shot(page, 'r14-default-reject-paid.png');
        await context.close();
      }

      // (b) 1280 default config: Accept → chat → personalized ad + Why matched topics (single context upload, no storm)
      {
        const { context, page } = await openPage(browser, { width: 1280, height: 900 });
        const log = trackAds(page);
        await page.goto(`${DEFAULT_BASE}/`, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('[data-testid="consent-banner"]');
        await page.click('[data-testid="consent-accept"]');
        await page.waitForSelector('[data-testid="consent-banner"]', { state: 'detached' });
        await page.waitForSelector('[data-testid="ad-card"]:not(.ad-card-house)');
        await page.waitForTimeout(500);
        check(log.serve.length === 2 && log.serve[1].type === 'paid', 'default config: Accept immediately shows a paid ad in a single refresh');
        check(
          (await page.locator('[data-testid="ad-card"]').getAttribute('data-personalized')) === 'false',
          'default config: accepted visitor without topics gets a non-personalized paid ad',
        );
        await page.fill('[data-testid="composer-input"]', 'Explain REST API backend design');
        await page.click('[data-testid="send-button"]');
        await page.waitForSelector('.msg-assistant .assistant-bubble', { timeout: 15000 });
        await page.waitForSelector('[data-testid="typing-indicator"]', { state: 'detached', timeout: 15000 }).catch(() => {});
        await page.waitForTimeout(1500);
        check(log.context.length === 1, `default config: one topic upload per user turn (${log.context.length})`);
        check(log.context[0]?.stored === true && log.context[0]?.topics?.includes('api'), 'default config: server stored API topic tags after the chat turn');
        check(log.serve.length === 2, `default config: topic refresh waits for the 15s min interval instead of firing a house fallback (${log.serve.length} serves)`);
        check((await page.locator('[data-testid="ad-card"]').getAttribute('data-ad-type')) === 'paid', 'default config: current paid ad stays visible while topic refresh waits for the cooldown');
        await page.waitForSelector('[data-testid="ad-card"][data-personalized="true"]', { timeout: 20000 });
        await page.waitForTimeout(500);
        const pCard = page.locator('[data-testid="ad-card"][data-personalized="true"]');
        check((await pCard.getAttribute('data-campaign-id')) === 'cmp_pulse_cpc', 'default config: after chat the matched campaign (Pulse API) is served');
        check((await pCard.locator('.ad-badge').innerText()).trim() === 'Ad', 'default config: personalized ad keeps the Ad badge');
        check((await page.locator('.ad-why-short').innerText()).includes('Matched topics: API, Backend'), 'default config: personalized ad footer shows matched topics');
        check(
          log.serve.length === 3 && log.serve[2].type === 'paid' && log.serve[2].personalized === true,
          `default config: 3 serve requests total house → paid → personalized with no storm (${log.serve.map((s) => `${s.type}:${s.reason}`).join(' → ')})`,
        );
        check(
          !log.serve.some((s) => s.reason === 'min_interval' || s.reason === 'frequency_capped'),
          'default config: no min_interval/frequency house fallback in the Accept+chat flow',
        );
        const pBox = await rectOf(page, '[data-testid="ad-card"]');
        check(pBox.height >= 84 && pBox.height <= 94, `default config: personalized ad card height stays 84-94px (${pBox.height.toFixed(1)}px)`);
        await shot(page, 'r14-default-accept-chat-personalized.png');
        await page.click('[data-testid="ad-why-toggle"]');
        await page.waitForSelector('[data-testid="ad-why-text"]');
        const pWhy = await page.locator('[data-testid="ad-why-text"]').innerText();
        check(pWhy.includes('Personalized — Matched topics: API, Backend'), 'default config: Why panel shows "Personalized — Matched topics: API, Backend"');
        check(pWhy.includes('Topic tags from recent chats'), 'default config: Why panel explains topic-tag data use');
        check(pWhy.includes('Ads are separate from AI answers and never change AI responses.'), 'default config: Why panel keeps the separation statement');
        await shot(page, 'r14-default-accept-chat-why.png');
        await page.keyboard.press('Escape');
        await page.waitForSelector('[data-testid="ad-why-text"]', { state: 'detached' });
        const serveBeforeReload = log.serve.length;
        await page.reload({ waitUntil: 'domcontentloaded' });
        await page.waitForSelector('[data-testid="ad-card"][data-personalized="true"]', { timeout: 5000 });
        await page.waitForTimeout(1200);
        check(
          (await page.locator('[data-testid="ad-card"]').getAttribute('data-campaign-id')) === 'cmp_pulse_cpc',
          'default config: reload within the cooldown keeps the personalized ad (no house overwrite)',
        );
        check(
          log.serve.length === serveBeforeReload,
          `default config: reload inside the cooldown does not fire a doomed serve request (${log.serve.length - serveBeforeReload} extra)`,
        );
        check(log.context.length === 2, `default config: reload re-syncs context once without changing topics (${log.context.length} total)`);
        await shot(page, 'r14-default-reload-cached-personalized.png');
        await context.close();
      }

      // (c) 375×667 default config: banner layout, hit targets, compact copy, Customize → chat → personalized
      {
        const { context, page } = await openPage(browser, { width: 375, height: 667, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
        const log = trackAds(page);
        await page.goto(`${DEFAULT_BASE}/`, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('[data-testid="consent-banner"]');
        await page.waitForSelector('[data-testid="ad-card"]');
        await page.waitForTimeout(300);
        const banner = await rectOf(page, '[data-testid="consent-banner"]');
        const composer = await rectOf(page, '.composer');
        const ad = await rectOf(page, '[data-testid="ad-card"]');
        check(
          banner.top >= composer.bottom - 0.5,
          `375: consent banner does not cover the composer (banner top ${Math.round(banner.top)} ≥ composer bottom ${Math.round(composer.bottom)})`,
        );
        check(
          banner.top >= ad.bottom - 0.5,
          `375: consent banner does not cover the ad card (banner top ${Math.round(banner.top)} ≥ ad bottom ${Math.round(ad.bottom)})`,
        );
        check((await overflowOf(page)) <= 1, '375: consent banner causes no horizontal overflow');
        const houseCta = await page.locator('.ad-cta-label').first().evaluate((el) => ({ text: el.textContent?.trim(), clipped: el.scrollWidth > el.clientWidth + 1 }));
        check(houseCta.text === 'Advertise' && !houseCta.clipped, `375: house CTA is short and fully visible (${houseCta.text})`);
        const houseShort = await page.locator('.ad-why-short').first().evaluate((el) => ({
          text: el.innerText.trim(),
          clipped: el.scrollWidth > el.clientWidth + 1,
          fullDisplay: getComputedStyle(el.querySelector('.ad-why-short-full')).display,
          compactDisplay: getComputedStyle(el.querySelector('.ad-why-short-compact')).display,
        }));
        check(
          houseShort.text === 'Platform house' && !houseShort.clipped && houseShort.compactDisplay !== 'none' && houseShort.fullDisplay === 'none',
          `375: house short disclosure uses the compact copy without ellipsis (${houseShort.text})`,
        );
        const whyBtn375 = await rectOf(page, '.ad-why-btn');
        check(whyBtn375.height >= 44 && whyBtn375.width >= 44, `375: Why this ad? hit target is >= 44px (${Math.round(whyBtn375.width)}x${Math.round(whyBtn375.height)})`);
        const lang375 = await page.locator('.lang-switch button').evaluateAll((els) => els.map((el) => { const r = el.getBoundingClientRect(); return [r.width, r.height]; }));
        check(lang375.length === 2 && lang375.every(([w, h]) => w >= 40 && h >= 40), `375: language buttons hit target >= 40x40 (${lang375.map((b) => b.map(Math.round).join('x')).join(', ')})`);
        await shot(page, 'r14-consent-banner-375.png');
        await page.click('.mobile-menu');
        await page.waitForSelector('.sidebar.is-open');
        await page.waitForTimeout(250);
        const theme375 = await page.locator('.sidebar .theme-switch button').evaluateAll((els) => els.map((el) => { const r = el.getBoundingClientRect(); return [r.width, r.height]; }));
        check(theme375.length === 3 && theme375.every(([w, h]) => w >= 44 && h >= 44), `375: theme switch hit target >= 44px in the drawer (${theme375.map((b) => b.map(Math.round).join('x')).join(', ')})`);
        await page.keyboard.press('Escape');
        await page.waitForSelector('.sidebar.is-open', { state: 'detached' }).catch(() => {});
        await page.waitForTimeout(250);
        await page.click('[data-testid="consent-customize"]');
        await page.waitForSelector('[data-testid="consent-customize-panel"]');
        await page.waitForTimeout(300);
        const expandedBanner375 = await rectOf(page, '[data-testid="consent-banner"]');
        const expandedComposer375 = await rectOf(page, '.composer');
        const expandedAd375 = await rectOf(page, '[data-testid="ad-card"]');
        check(
          expandedBanner375.top >= expandedComposer375.bottom - 0.5,
          `375: expanded consent banner does not cover the composer (${Math.round(expandedBanner375.top)} ≥ ${Math.round(expandedComposer375.bottom)})`,
        );
        check(
          expandedBanner375.top >= expandedAd375.bottom - 0.5,
          `375: expanded consent banner does not cover the ad card (${Math.round(expandedBanner375.top)} ≥ ${Math.round(expandedAd375.bottom)})`,
        );
        check(
          (await page.locator('[data-testid="consent-banner"]').evaluate((el) => el.tabIndex === 0 && el.scrollHeight > el.clientHeight)),
          '375: expanded consent banner scrolls internally and is keyboard-focusable',
        );
        check((await page.locator('[data-testid="consent-personalization-toggle"]').isChecked()) === false, '375: Customize toggle is off by default');
        await page.locator('[data-testid="consent-personalization-toggle"]').check();
        await page.click('[data-testid="consent-save"]');
        await page.waitForSelector('[data-testid="consent-banner"]', { state: 'detached' });
        await page.waitForSelector('[data-testid="ad-card"]:not(.ad-card-house)');
        await page.waitForTimeout(400);
        check(log.serve.length === 2 && log.serve[1].type === 'paid', '375: Customize + Save shows a paid ad with a single refresh');
        await page.fill('[data-testid="composer-input"]', 'Explain REST API backend design');
        await page.click('[data-testid="send-button"]');
        await page.waitForSelector('.msg-assistant .assistant-bubble', { timeout: 15000 });
        await page.waitForSelector('[data-testid="typing-indicator"]', { state: 'detached', timeout: 15000 }).catch(() => {});
        await page.waitForSelector('[data-testid="ad-card"][data-personalized="true"]', { timeout: 20000 });
        await page.waitForTimeout(500);
        const mCard = page.locator('[data-testid="ad-card"][data-personalized="true"]');
        check((await mCard.getAttribute('data-campaign-id')) === 'cmp_pulse_cpc', '375: Customize + chat yields the personalized Pulse API ad');
        const mShort = await page.locator('.ad-why-short').evaluate((el) => ({ text: el.innerText.trim(), clipped: el.scrollWidth > el.clientWidth + 1 }));
        check(mShort.text === 'Matched: API, Backend' && !mShort.clipped, `375: personalized compact short disclosure is fully visible (${mShort.text})`);
        const mCta = await page.locator('.ad-cta-label').evaluate((el) => ({ text: el.textContent?.trim(), clipped: el.scrollWidth > el.clientWidth + 1 }));
        check(!mCta.clipped, `375: personalized CTA is fully visible (${mCta.text})`);
        const mAdBox = await rectOf(page, '[data-testid="ad-card"]');
        check(mAdBox.height >= 88 && mAdBox.height <= 96, `375: personalized mobile ad card height stays 88-96px (${mAdBox.height.toFixed(1)}px)`);
        check(
          log.serve.length === 3 && log.serve[2].personalized === true && !log.serve.some((s) => s.reason === 'min_interval'),
          '375: Customize + chat uses 3 serve requests without min_interval fallbacks',
        );
        check(log.context.length === 1, '375: Customize + chat uploads context once');
        await page.click('[data-testid="ad-why-toggle"]');
        await page.waitForSelector('[data-testid="ad-why-text"]');
        const mWhy = await page.locator('[data-testid="ad-why-text"]').innerText();
        check(mWhy.includes('Personalized — Matched topics: API, Backend'), '375: mobile Why panel shows personalized matched topics');
        await page.waitForTimeout(200);
        await shot(page, 'r14-default-customize-mobile-personalized.png');
        await context.close();
      }

      // (d) 1280 default config: banner layout, copy length, separation count, headings, desktop hit targets
      {
        const { context, page } = await openPage(browser, { width: 1280, height: 900 });
        await page.goto(`${DEFAULT_BASE}/`, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('[data-testid="consent-banner"]');
        await page.waitForSelector('[data-testid="ad-card"]');
        await page.waitForSelector('[data-testid="welcome"]');
        await page.waitForTimeout(300);
        const banner = await rectOf(page, '[data-testid="consent-banner"]');
        const composer = await rectOf(page, '.composer');
        const ad = await rectOf(page, '[data-testid="ad-card"]');
        const sidebarFooter = await rectOf(page, '.sidebar-footer');
        check(banner.top >= composer.bottom - 0.5, `1280: consent banner does not cover the composer (${Math.round(banner.top)} ≥ ${Math.round(composer.bottom)})`);
        check(banner.top >= ad.bottom - 0.5, `1280: consent banner does not cover the ad card (${Math.round(banner.top)} ≥ ${Math.round(ad.bottom)})`);
        check(banner.top >= sidebarFooter.bottom - 0.5, `1280: consent banner does not cover the sidebar footer (${Math.round(banner.top)} ≥ ${Math.round(sidebarFooter.bottom)})`);
        check(banner.height <= 900 * 0.78 + 2, `1280: consent banner stays within 78dvh (${Math.round(banner.height)}px)`);
        const leadWords = (await page.locator('.consent-lead').innerText()).trim().split(/\s+/).length;
        check(leadWords <= 60, `1280: consent explanation is <= 60 words (${leadWords})`);
        const bodyWithBanner = await page.evaluate(() => document.body.innerText);
        const sepWithBanner = bodyWithBanner.split('Ads are separate from AI answers').length - 1;
        check(sepWithBanner === 1, `1280: separation statement appears exactly once on first visit (${sepWithBanner})`);
        const welcomeHeadings = await page.evaluate(() => [...document.querySelectorAll('h1,h2,h3,h4,h5,h6')].map((el) => `${el.tagName}:${el.textContent.trim().slice(0, 30)}`));
        check((await page.locator('h1').count()) === 1, '1280: welcome page has exactly one h1');
        check(welcomeHeadings.filter((h) => h.startsWith('H3') || h.startsWith('H4')).length === 0, `1280: welcome page has no skipped ad heading (${welcomeHeadings.join(' | ')})`);
        check((await page.locator('.ad-title').first().evaluate((el) => el.tagName)) === 'DIV', 'ad title is a non-heading element (div.ad-title)');
        const whyBtn1280 = await rectOf(page, '.ad-why-btn');
        check(whyBtn1280.height >= 32 && whyBtn1280.width >= 44, `1280: Why this ad? hit target is >= 32px high (${Math.round(whyBtn1280.width)}x${Math.round(whyBtn1280.height)})`);
        const lang1280 = await page.locator('.lang-switch button').evaluateAll((els) => els.map((el) => { const r = el.getBoundingClientRect(); return [r.width, r.height]; }));
        check(lang1280.every(([w, h]) => w >= 32 && h >= 32), `1280: language buttons hit target >= 32x32 (${lang1280.map((b) => b.map(Math.round).join('x')).join(', ')})`);
        const theme1280 = await page.locator('.theme-switch button').evaluateAll((els) => els.map((el) => { const r = el.getBoundingClientRect(); return [r.width, r.height]; }));
        check(theme1280.every(([, h]) => h >= 32), `1280: theme switch buttons hit target >= 32px high (${theme1280.map((b) => b.map(Math.round).join('x')).join(', ')})`);
        const adH1280 = (await rectOf(page, '[data-testid="ad-card"]')).height;
        check(adH1280 >= 84 && adH1280 <= 94, `1280: ad card height budget preserved (${adH1280.toFixed(1)}px)`);
        await shot(page, 'r14-consent-banner-1280.png');
        await page.click('[data-testid="consent-customize"]');
        await page.waitForSelector('[data-testid="consent-customize-panel"]');
        await page.waitForTimeout(300);
        const expandedBanner1280 = await rectOf(page, '[data-testid="consent-banner"]');
        const expandedComposer1280 = await rectOf(page, '.composer');
        const expandedAd1280 = await rectOf(page, '[data-testid="ad-card"]');
        const expandedSidebar1280 = await rectOf(page, '.sidebar-footer');
        check(expandedBanner1280.top >= expandedComposer1280.bottom - 0.5, `1280: expanded consent banner does not cover the composer (${Math.round(expandedBanner1280.top)} ≥ ${Math.round(expandedComposer1280.bottom)})`);
        check(expandedBanner1280.top >= expandedAd1280.bottom - 0.5, `1280: expanded consent banner does not cover the ad card (${Math.round(expandedBanner1280.top)} ≥ ${Math.round(expandedAd1280.bottom)})`);
        check(expandedBanner1280.top >= expandedSidebar1280.bottom - 0.5, `1280: expanded consent banner does not cover the sidebar footer (${Math.round(expandedBanner1280.top)} ≥ ${Math.round(expandedSidebar1280.bottom)})`);
        await page.click('[data-testid="consent-customize"]');
        await page.waitForSelector('[data-testid="consent-customize-panel"]', { state: 'detached' });
        await page.click('[data-testid="consent-reject"]');
        await page.waitForSelector('[data-testid="consent-banner"]', { state: 'detached' });
        await page.waitForSelector('[data-testid="ad-card"]:not(.ad-card-house)');
        await page.click('[data-testid="ad-why-toggle"]');
        await page.waitForSelector('[data-testid="ad-why-text"]');
        const whyClose1280 = await rectOf(page, '.ad-why-close');
        check(whyClose1280.width >= 32 && whyClose1280.height >= 32, `1280: Why panel close hit target >= 32x32 (${Math.round(whyClose1280.width)}x${Math.round(whyClose1280.height)})`);
        await page.keyboard.press('Escape');
        await page.waitForSelector('[data-testid="ad-why-text"]', { state: 'detached' });
        await page.fill('[data-testid="composer-input"]', 'Explain REST API backend design');
        await page.click('[data-testid="send-button"]');
        await page.waitForSelector('.msg-assistant .assistant-bubble', { timeout: 15000 });
        await page.waitForTimeout(300);
        const chatH1 = await page.evaluate(() => [...document.querySelectorAll('h1')].map((el) => ({ text: el.textContent?.trim(), cls: el.className })));
        check(chatH1.length === 1, `1280: conversation state has exactly one h1 (${chatH1.length})`);
        check(chatH1[0].cls === 'sr-only' && chatH1[0].text.length > 0, `1280: conversation h1 carries the session title for screen readers (${chatH1[0].text})`);
        const chatHeadings = await page.evaluate(() => [...document.querySelectorAll('h1,h2,h3,h4,h5,h6')].map((el) => `${el.tagName}:${el.textContent.trim().slice(0, 30)}`));
        check(
          chatHeadings[0]?.startsWith('H1') && chatHeadings.some((h) => h.startsWith('H2')) && !chatHeadings.some((h) => h.startsWith('H3') || h.startsWith('H4')),
          `1280: conversation headings are h1 → h2 without skipping (${chatHeadings.join(' | ')})`,
        );
        await page.goto(`${DEFAULT_BASE}/advertise`, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('[data-testid="advertise-form"]');
        const advHeadings = await page.evaluate(() => [...document.querySelectorAll('h1,h2,h3,h4,h5,h6')].map((el) => el.tagName));
        check(advHeadings[0] === 'H1' && advHeadings.filter((t) => t === 'H3').length === 0 && advHeadings.includes('H2'), `/advertise heading order is h1 → h2 with no stray h3 (${advHeadings.join(',')})`);
        await context.close();
      }

      // (e) 375 dark: consent banner + privacy settings screenshots
      {
        const { context, page } = await openPage(browser, { width: 375, height: 667, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
        await context.addInitScript(() => { try { localStorage.setItem('cg_theme_v1', 'dark'); } catch {} });
        await page.goto(`${DEFAULT_BASE}/`, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('[data-testid="consent-banner"]');
        await page.waitForSelector('[data-testid="ad-card"]');
        await page.waitForTimeout(300);
        check((await page.evaluate(() => document.documentElement.dataset.theme)) === 'dark', '375 dark: consent banner renders in dark theme');
        check((await overflowOf(page)) <= 1, '375 dark: consent page has no horizontal overflow');
        await shot(page, 'r14-consent-banner-375-dark.png');
        await page.goto(`${DEFAULT_BASE}/privacy-settings`, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('[data-testid="privacy-settings-page"]');
        await page.waitForTimeout(400);
        check((await page.evaluate(() => document.documentElement.dataset.theme)) === 'dark', '375 dark: privacy settings renders in dark theme');
        check((await overflowOf(page)) <= 1, '375 dark: privacy settings has no horizontal overflow');
        await shot(page, 'r14-privacy-settings-375-dark.png', true);
        await context.close();
      }

      // (f) Ad skeleton screenshots (1280 + 375)
      {
        const { context, page } = await openPage(browser, { width: 1280, height: 900 });
        await context.addInitScript(() => { try { sessionStorage.setItem('cg_consent_banner_hidden_v1', '1'); } catch {} });
        await page.route('**/api/ads/serve*', async (route) => {
          await new Promise((r) => setTimeout(r, 1200));
          try {
            await route.continue();
          } catch {
            // ignore
          }
        });
        await page.goto(`${DEFAULT_BASE}/`, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('[data-testid="ad-skeleton"]');
        await shot(page, 'r14-ad-skeleton-1280.png');
        await page.waitForSelector('[data-testid="ad-card"]');
        await page.unroute('**/api/ads/serve*').catch(() => {});
        await context.close();

        const m = await openPage(browser, { width: 375, height: 667, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
        await m.context.addInitScript(() => { try { sessionStorage.setItem('cg_consent_banner_hidden_v1', '1'); } catch {} });
        await m.page.route('**/api/ads/serve*', async (route) => {
          await new Promise((r) => setTimeout(r, 1200));
          try {
            await route.continue();
          } catch {
            // ignore
          }
        });
        await m.page.goto(`${DEFAULT_BASE}/`, { waitUntil: 'domcontentloaded' });
        await m.page.waitForSelector('[data-testid="ad-skeleton"]');
        await shot(m.page, 'r14-ad-skeleton-375.png');
        await m.context.close();
      }

      // (g) Tablet 768 dark screenshot
      {
        const { context, page } = await openPage(browser, { width: 768, height: 1024 });
        await context.addInitScript(() => { try { localStorage.setItem('cg_theme_v1', 'dark'); } catch {} });
        await page.goto(`${DEFAULT_BASE}/`, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('[data-testid="consent-banner"]');
        await page.click('[data-testid="consent-reject"]');
        await page.waitForSelector('[data-testid="consent-banner"]', { state: 'detached' });
        await page.waitForSelector('[data-testid="ad-card"]');
        await page.waitForTimeout(400);
        check((await page.evaluate(() => document.documentElement.dataset.theme)) === 'dark', '768 dark: tablet renders dark theme');
        check((await overflowOf(page)) <= 1, '768 dark: tablet chat has no horizontal overflow');
        await shot(page, 'r14-tablet-768-dark.png');
        await context.close();
      }

      // (h) Chinese dark screenshots (1280 + 375)
      {
        const { context, page } = await openPage(browser, { width: 1280, height: 900 });
        await context.addInitScript(() => {
          try {
            localStorage.setItem('cg_theme_v1', 'dark');
            localStorage.setItem('cg_lang_v1', 'zh');
          } catch {}
        });
        await page.goto(`${DEFAULT_BASE}/`, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('[data-testid="consent-banner"]');
        await page.click('[data-testid="consent-reject"]');
        await page.waitForSelector('[data-testid="consent-banner"]', { state: 'detached' });
        await page.waitForSelector('[data-testid="ad-card"]:not(.ad-card-house)');
        await page.waitForTimeout(400);
        check((await page.evaluate(() => document.documentElement.lang)) === 'zh-CN', 'zh dark: language is zh-CN');
        check((await overflowOf(page)) <= 1, 'zh dark: Chinese dark chat has no horizontal overflow');
        await shot(page, 'r14-chinese-dark-1280.png');
        await context.close();

        const m = await openPage(browser, { width: 375, height: 667, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
        await m.context.addInitScript(() => {
          try {
            localStorage.setItem('cg_theme_v1', 'dark');
            localStorage.setItem('cg_lang_v1', 'zh');
          } catch {}
        });
        await m.page.goto(`${DEFAULT_BASE}/`, { waitUntil: 'domcontentloaded' });
        await m.page.waitForSelector('[data-testid="consent-banner"]');
        await m.page.click('[data-testid="consent-reject"]');
        await m.page.waitForSelector('[data-testid="consent-banner"]', { state: 'detached' });
        await m.page.waitForSelector('[data-testid="ad-card"]:not(.ad-card-house)');
        await m.page.waitForTimeout(400);
        const zhShort = await m.page.locator('.ad-why-short').evaluate((el) => ({ text: el.innerText.trim(), clipped: el.scrollWidth > el.clientWidth + 1 }));
        check(zhShort.text === '非个性化' && !zhShort.clipped, `375 zh dark: compact short disclosure fits (${zhShort.text})`);
        check((await overflowOf(m.page)) <= 1, '375 zh dark: Chinese dark chat has no horizontal overflow');
        await shot(m.page, 'r14-chinese-dark-375.png');
        await m.context.close();
      }

      defaultServer.kill();
      await new Promise((resolve) => setTimeout(resolve, 400));
      defaultServer = null;
      fs.rmSync(DEFAULT_DATA_DIR, { recursive: true, force: true });
    }

    // ============================================================
    // Phase 10 — 375 admin screenshots (light / dark / review modal)
    // ============================================================
    console.log('\nPhase 10: 375 admin light/dark/review modal screenshots');
    {
      const { context, page } = await openPage(browser, { width: 375, height: 667, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
      await page.goto(`${BASE}/admin`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('[data-testid="admin-login"]');
      await page.fill('#admin-token', TOKEN);
      await page.click('.login-submit');
      await page.waitForSelector('[data-testid="kpi-impressions"]', { timeout: 15000 });
      await page.waitForSelector('[data-testid="campaign-card"]');
      await page.waitForTimeout(500);
      check((await overflowOf(page)) <= 1, '375 admin dashboard has no horizontal overflow');
      await shot(page, 'r14-admin-375-light.png', true);
      await page.emulateMedia({ colorScheme: 'dark' });
      await page.waitForTimeout(300);
      check((await page.evaluate(() => document.documentElement.dataset.theme)) === 'dark', '375 admin follows system dark preference');
      await shot(page, 'r14-admin-375-dark.png', true);
      await page.emulateMedia({ colorScheme: 'light' });
      await page.waitForTimeout(300);
      const auroraCard = page.locator('[data-testid="campaign-card"]', { hasText: 'Aurora' });
      await auroraCard.scrollIntoViewIfNeeded();
      await auroraCard.locator('[data-testid="review-button"]').click();
      await page.waitForSelector('[data-testid="review-modal"]');
      await page.waitForTimeout(300);
      check((await overflowOf(page)) <= 1, '375 admin review modal has no horizontal overflow');
      await shot(page, 'r14-admin-375-review-modal.png');
      await page.keyboard.press('Escape');
      await page.waitForSelector('[data-testid="review-modal"]', { state: 'detached' });
      await context.close();
    }

    // ============================================================
    // Phase 11 — Regression checks for bug fixes (chat retry/long payload, language switch, consent failure, multi-tab, stale consent, timezone offset, admin re-review)
    // ============================================================
    console.log('\nPhase 11: regression fixes — chat retry/long payload, language switch, consent failure, multi-tab, stale consent, timezone offset, admin re-review');
    {
      const reactivate = await adminApi('/api/admin/campaigns/cmp_nimbus_cpm/activate', { method: 'POST', body: '{}' });
      check(reactivate.status === 200, 'phase 11: untargeted CPM campaign reactivated for regression checks');

      // (a) Failed regenerate → Retry must resend ending with the user turn and succeed
      {
        const { context, page } = await openPage(browser, { width: 1280, height: 900 });
        let chatCalls = 0;
        const lastRoles = [];
        await page.route('**/api/chat', async (route) => {
          chatCalls += 1;
          const body = JSON.parse(route.request().postData() || '{}');
          lastRoles.push(body.messages?.[body.messages.length - 1]?.role);
          if (chatCalls === 2) {
            return route.fulfill({
              status: 502,
              contentType: 'application/json',
              body: JSON.stringify({ error: { code: 'LLM_ERROR', message: 'Simulated model failure' } }),
            });
          }
          return route.continue();
        });
        await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('[data-testid="consent-reject"]');
        await page.click('[data-testid="consent-reject"]');
        await page.waitForTimeout(400);
        await page.fill('[data-testid="composer-input"]', 'Write a debounce function in TypeScript');
        await page.click('[data-testid="send-button"]');
        await page.waitForSelector('[data-testid="assistant-message"]', { timeout: 15000 });
        await page.click('[data-testid="msg-regenerate"]');
        await page.waitForSelector('[data-testid="chat-error"]', { timeout: 15000 });
        const errText = await page.locator('[data-testid="chat-error"]').innerText();
        check(errText.includes('The model service is unavailable right now'), 'regression: failed regenerate shows the localized model-service message');
        await page.click('.chat-error-retry');
        await page.waitForSelector('[data-testid="chat-error"]', { state: 'detached', timeout: 15000 });
        check(chatCalls === 3 && lastRoles[2] === 'user', `regression: retry after failed regenerate re-sends ending with the user turn (${lastRoles.join(' → ')})`);
        check((await page.locator('[data-testid="assistant-message"]').count()) === 1, 'regression: retry replaces the reply without duplicating messages');
        await page.unroute('**/api/chat');
        await context.close();
      }

      // (b) Long conversation trims old turns instead of failing on the 60k total-character cap
      {
        const { context, page } = await openPage(browser, { width: 1280, height: 900 });
        await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('[data-testid="consent-reject"]');
        await page.click('[data-testid="consent-reject"]');
        await page.waitForTimeout(400);
        await page.evaluate(() => {
          const session = { id: 'e2e-long-session', title: 'Long session', createdAt: Date.now(), updatedAt: Date.now(), messages: [] };
          for (let i = 0; i < 20; i += 1) {
            session.messages.push({ id: `u${i}`, role: 'user', content: `Question ${i}: ${'x'.repeat(2500)}`, createdAt: Date.now() });
            session.messages.push({ id: `a${i}`, role: 'assistant', content: `Answer ${i}: ${'y'.repeat(2500)}`, createdAt: Date.now() });
          }
          localStorage.setItem('cg_chat_sessions_v1', JSON.stringify([session]));
          localStorage.setItem('cg_chat_current_v1', session.id);
        });
        await page.reload({ waitUntil: 'domcontentloaded' });
        await page.waitForSelector('[data-testid="composer-input"]');
        await page.fill('[data-testid="composer-input"]', 'Follow-up question after a long chat');
        await page.click('[data-testid="send-button"]');
        await page.waitForFunction(() => document.querySelectorAll('[data-testid="assistant-message"]').length >= 21, null, { timeout: 15000 });
        check((await page.locator('[data-testid="chat-error"]').count()) === 0, 'regression: long conversation (>60k chars) still gets a reply');
        await context.close();
      }

      // (c) UI language switch must not re-serve ads or replace a paid ad
      {
        const { context, page } = await openPage(browser, { width: 1280, height: 900 });
        const serves = [];
        page.on('response', async (res) => {
          if (res.url().includes('/api/ads/serve')) {
            const body = await res.json().catch(() => null);
            serves.push({ type: body?.type, reason: body?.reason });
          }
        });
        await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('[data-testid="consent-accept"]');
        await page.click('[data-testid="consent-accept"]');
        await page.waitForSelector('[data-testid="ad-card"]:not(.ad-card-house)', { timeout: 15000 });
        await page.waitForTimeout(500);
        const servesBefore = serves.length;
        await page.click('[data-testid="lang-zh"]');
        await page.waitForTimeout(700);
        const zhType = await page.locator('[data-testid="ad-card"]').getAttribute('data-ad-type');
        await page.click('[data-testid="lang-en"]');
        await page.waitForTimeout(700);
        const enType = await page.locator('[data-testid="ad-card"]').getAttribute('data-ad-type');
        check(serves.length === servesBefore, `regression: language switch issues no extra ad serve (${serves.length} vs ${servesBefore})`);
        check(zhType === 'paid' && enType === 'paid', 'regression: paid ad stays visible across language switches');
        await context.close();
      }

      // (d) Consent save failure rolls back the optimistic state; a retry succeeds
      {
        const { context, page } = await openPage(browser, { width: 1280, height: 900 });
        let failConsent = true;
        await page.route('**/api/privacy/consent', async (route) => {
          if (route.request().method() === 'POST' && failConsent) {
            return route.fulfill({
              status: 500,
              contentType: 'application/json',
              body: JSON.stringify({ error: { code: 'INTERNAL_ERROR', message: 'Simulated failure' } }),
            });
          }
          return route.continue();
        });
        await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('[data-testid="consent-accept"]');
        await page.click('[data-testid="consent-accept"]');
        await page.waitForTimeout(700);
        check((await page.locator('[data-testid="consent-banner"]').count()) === 1, 'regression: failed consent save keeps the banner visible');
        check((await page.locator('[data-testid="consent-error"]').innerText()).includes('Could not save your choice'), 'regression: failed consent save shows an inline error');
        check((await page.evaluate(() => localStorage.getItem('cg_consent_v1'))) === null, 'regression: failed consent save does not persist a local choice');
        failConsent = false;
        await page.click('[data-testid="consent-accept"]');
        await page.waitForSelector('[data-testid="consent-banner"]', { state: 'detached', timeout: 15000 });
        await page.waitForSelector('[data-testid="ad-card"]:not(.ad-card-house)', { timeout: 15000 });
        check((await page.locator('[data-testid="ad-card"]').getAttribute('data-ad-type')) === 'paid', 'regression: retrying consent after a failure succeeds and serves a paid ad');
        await page.unroute('**/api/privacy/consent');
        await context.close();
      }

      // (e) Multi-tab consent sync + chat session merge/delete
      {
        const { context, page: tabA } = await openPage(browser, { width: 1280, height: 900 });
        await tabA.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
        await tabA.waitForSelector('[data-testid="consent-accept"]');
        const tabB = await context.newPage();
        await tabB.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
        await tabB.waitForSelector('[data-testid="consent-banner"]');
        await tabA.click('[data-testid="consent-accept"]');
        await tabA.waitForSelector('[data-testid="ad-card"]:not(.ad-card-house)', { timeout: 15000 });
        await tabB.waitForSelector('[data-testid="consent-banner"]', { state: 'detached', timeout: 15000 });
        await tabB.waitForSelector('[data-testid="ad-card"]:not(.ad-card-house)', { timeout: 15000 });
        check((await tabB.locator('[data-testid="ad-card"]').getAttribute('data-ad-type')) === 'paid', 'regression: accepting in one tab hides the banner and serves a paid ad in another open tab');

        await tabA.fill('[data-testid="composer-input"]', 'Hello from tab A');
        await tabA.click('[data-testid="send-button"]');
        await tabA.waitForSelector('[data-testid="assistant-message"]', { timeout: 15000 });
        await tabA.waitForTimeout(300);
        await tabB.fill('[data-testid="composer-input"]', 'Hello from tab B');
        await tabB.click('[data-testid="send-button"]');
        await tabB.waitForSelector('[data-testid="assistant-message"]', { timeout: 15000 });
        await tabB.waitForTimeout(500);
        const storedTitles = await tabB.evaluate(() => JSON.parse(localStorage.getItem('cg_chat_sessions_v1') || '[]').map((s) => s.title));
        check(storedTitles.length === 2 && storedTitles.some((t) => t.includes('tab A')) && storedTitles.some((t) => t.includes('tab B')), `regression: two tabs keep both conversations (${storedTitles.join(' | ')})`);
        check((await tabA.locator('.history-item').count()) === 2 && (await tabB.locator('.history-item').count()) === 2, 'regression: both tabs show both conversations in history');
        const titleA = await tabA.locator('[data-testid="chat-title"]').innerText();
        const itemA = tabA.locator('.history-item', { hasText: titleA }).first();
        await itemA.locator('.history-delete').click();
        await tabA.waitForTimeout(500);
        await tabB.waitForTimeout(400);
        const bTitles = await tabB.locator('.history-title').allInnerTexts();
        check(!bTitles.includes(titleA) && bTitles.length === 1, 'regression: deleting a conversation in one tab propagates to the other tab');
        await context.close();
      }

      // (f) Stale consent version asks again
      {
        const { context, page } = await openPage(browser, { width: 1280, height: 900 });
        await context.addInitScript(() => {
          localStorage.setItem('cg_consent_v1', JSON.stringify({ version: '2025-01-01', choice: 'accept_all', personalization: true, gpc: false, updatedAt: Date.now() }));
        });
        await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('[data-testid="consent-banner"]', { timeout: 15000 });
        await page.waitForSelector('[data-testid="ad-card"]', { timeout: 15000 });
        await page.waitForTimeout(400);
        check((await page.locator('[data-testid="ad-card"]').getAttribute('data-ad-type')) === 'house', 'regression: a stale consent version shows the banner again and serves only house ads');
        await context.close();
      }

      // (g) Advertise: timezone offset sent, LA default form valid, objective follows language
      {
        const tzContext = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'en-US', timezoneId: 'America/Los_Angeles' });
        const tzPage = await tzContext.newPage();
        const quoteBodies = [];
        tzPage.on('request', (req) => {
          if (req.url().includes('/api/advertise/quote')) quoteBodies.push(JSON.parse(req.postData() || '{}'));
        });
        await tzPage.goto(`${BASE}/advertise`, { waitUntil: 'domcontentloaded' });
        await tzPage.waitForSelector('[data-testid="advertise-form"]');
        await tzPage.waitForTimeout(800);
        const expectedOffset = await tzPage.evaluate(() => -new Date().getTimezoneOffset());
        const quoteText = await tzPage.locator('[data-testid="quote-panel"]').innerText();
        check(quoteBodies.length > 0 && quoteBodies[quoteBodies.length - 1].tz_offset_minutes === expectedOffset, `regression: quote request carries the browser tz_offset_minutes (${quoteBodies[quoteBodies.length - 1]?.tz_offset_minutes} === ${expectedOffset})`);
        check(!quoteText.includes('earlier than today'), 'regression: America/Los_Angeles default form is valid against the server date');
        await tzPage.selectOption('#objective', 'Product trial');
        await tzPage.click('[data-testid="lang-zh"]');
        await tzPage.waitForTimeout(400);
        check((await tzPage.inputValue('#objective')) === '产品试用', 'regression: selected objective translates when switching language');
        await tzPage.click('[data-testid="lang-en"]');
        await tzPage.waitForTimeout(400);
        check((await tzPage.inputValue('#objective')) === 'Product trial', 'regression: objective switches back to English');
        await tzContext.close();
      }

      // (h) Admin re-review starts with an empty note and approval clears the old rejection reason
      {
        const now = new Date();
        const fmt = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        const end = new Date(now.getTime() + 14 * 86400000);
        const appRes = await fetch(`${BASE}/api/advertise/applications`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            advertiser_name: 'Regression ReReview Co',
            contact: 'rr@example.com',
            objective: 'Sign-ups',
            billing_model: 'cpm',
            budget: 100,
            start_date: fmt(now),
            end_date: fmt(end),
            title: 'Regression re-review headline',
            description: 'A valid description used by the regression check.',
            cta_text: 'Learn more',
            landing_url: 'https://example.com/regression-rereview',
            tz_offset_minutes: -now.getTimezoneOffset(),
          }),
        });
        const appBody = await appRes.json();
        const newId = appBody.application?.id;
        check(appRes.status === 201 && Boolean(newId), 'phase 11: re-review test application created');
        const { context, page } = await openPage(browser, { width: 1280, height: 900 });
        await page.goto(`${BASE}/admin`, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('[data-testid="admin-login"]');
        await page.fill('#admin-token', TOKEN);
        await page.click('.login-submit');
        await page.waitForSelector('[data-testid="kpi-impressions"]', { timeout: 15000 });
        let card = page.locator(`[data-campaign-id="${newId}"]`);
        await card.scrollIntoViewIfNeeded();
        await card.locator('[data-testid="review-button"]').click();
        await page.waitForSelector('[data-testid="review-modal"]');
        await page.fill('[data-testid="review-note"]', 'Landing page unreachable — please fix');
        await page.click('[data-testid="reject-button"]');
        await page.waitForSelector('[data-testid="review-modal"]', { state: 'detached', timeout: 15000 });
        await page.waitForTimeout(700);
        card = page.locator(`[data-campaign-id="${newId}"]`);
        await card.scrollIntoViewIfNeeded();
        await card.getByRole('button', { name: /Re-review/i }).click();
        await page.waitForSelector('[data-testid="review-modal"]');
        check((await page.inputValue('[data-testid="review-note"]')) === '', 'regression: re-review starts with an empty note instead of the old rejection reason');
        check((await page.locator('.review-history-note').innerText()).includes('Landing page unreachable'), 'regression: previous rejection reason stays visible in the history box');
        await page.click('[data-testid="approve-button"]');
        await page.waitForSelector('[data-testid="review-modal"]', { state: 'detached', timeout: 15000 });
        await page.waitForTimeout(600);
        const overview = await adminApi('/api/admin/overview');
        const reviewed = overview.body.campaigns.find((c) => c.id === newId);
        check(reviewed?.status === 'active' && reviewed?.review_note === '', 'regression: approving a rejected application clears the old rejection reason');
        await context.close();
      }
    }

    if (pageErrors.length > 0) {
      throw new Error(`Page errors detected:\n${pageErrors.join('\n')}`);
    }
  } finally {
    await browser.close();
    if (defaultServer) {
      defaultServer.kill();
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
    if (server) {
      server.kill();
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
  }

  fs.rmSync(DATA_DIR, { recursive: true, force: true });
  fs.rmSync(path.join(ROOT, 'data-e2e-default'), { recursive: true, force: true });
  console.log(`\nE2E PASSED: ${checks.length} assertions, ${fs.readdirSync(ART).filter((f) => f.endsWith('.png')).length} screenshots in ${ART}`);
}

main().catch((err) => {
  console.error('\nE2E FAILED:', err.message);
  if (serverLog.length > 0) {
    console.error('--- server log tail ---');
    console.error(serverLog.join('').split('\n').slice(-25).join('\n'));
  }
  try {
    if (server) server.kill();
  } catch {
    // ignore
  }
  process.exit(1);
});

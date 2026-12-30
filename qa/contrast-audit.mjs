import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';

const ROOT = process.cwd();
const PORT = 8796;
const BASE = `http://127.0.0.1:${PORT}`;
const TOKEN = 'contrast-admin-token';
const DATA_DIR = path.join(os.tmpdir(), 'cg-contrast-data');
const ART = process.env.E2E_ART_DIR || path.join(ROOT, 'renders', 'contrast-audit');
fs.mkdirSync(ART, { recursive: true });
fs.rmSync(DATA_DIR, { recursive: true, force: true });

function findBrowser() {
  const candidates = [
    process.env.E2E_BROWSER,
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
  ].filter(Boolean);
  for (const c of candidates) if (fs.existsSync(c)) return c;
  throw new Error(`No browser found. Tried: ${candidates.join(', ')}`);
}

const logs = [];
const server = spawn(process.execPath, ['dist/server/index.js'], {
  cwd: ROOT,
  env: {
    ...process.env,
    NODE_ENV: 'production',
    PORT: String(PORT),
    HOST: '127.0.0.1',
    ADMIN_TOKEN: TOKEN,
    DATA_DIR,
    DATABASE_PATH: path.join(DATA_DIR, 'adserver.db'),
    AD_FREQ_CAP_PER_SESSION: '50',
    AD_MIN_INTERVAL_SECONDS: '0',
    ACCESS_LOG: 'false',
    TRUST_PROXY: 'false',
    LLM_PROVIDER: 'mock',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
server.stdout.on('data', (d) => logs.push(String(d)));
server.stderr.on('data', (d) => logs.push(String(d)));

async function auditPage(page, label) {
  return page.evaluate(() => {
    const parseColor = (str) => {
      const m = str.match(/rgba?\(([^)]+)\)/);
      if (!m) return null;
      const parts = m[1].split(/[,\s/]+/).filter(Boolean).map(Number);
      return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 ? parts[3] : 1 };
    };
    const blend = (fg, bg) => {
      const a = fg.a;
      return {
        r: Math.round(fg.r * a + bg.r * (1 - a)),
        g: Math.round(fg.g * a + bg.g * (1 - a)),
        b: Math.round(fg.b * a + bg.b * (1 - a)),
        a: 1,
      };
    };
    const lum = (c) => {
      const f = (v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
    };
    const ratio = (a, b) => {
      const l1 = lum(a);
      const l2 = lum(b);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    };
    const bgOf = (el) => {
      const chain = [];
      let node = el;
      let opacity = 1;
      while (node && node.nodeType === 1) {
        const cs = getComputedStyle(node);
        opacity *= parseFloat(cs.opacity || '1');
        chain.push(cs);
        node = node.parentElement;
      }
      let candidates = [{ r: 255, g: 255, b: 255, a: 1 }];
      for (let i = chain.length - 1; i >= 0; i -= 1) {
        const cs = chain[i];
        const bc = parseColor(cs.backgroundColor);
        if (bc && bc.a > 0) candidates = candidates.map((bg) => blend(bc, bg));
        const bi = cs.backgroundImage;
        if (bi && bi !== 'none' && bi.includes('gradient')) {
          const stops = [...bi.matchAll(/rgba?\([^)]+\)/g)].map((m) => parseColor(m[0])).filter(Boolean);
          if (stops.length > 0) {
            const next = [];
            for (const bg of candidates) {
              for (const stop of stops) {
                next.push(stop.a > 0 ? blend(stop, bg) : bg);
              }
            }
            candidates = next.slice(0, 6);
          }
        }
      }
      return { bg: candidates[0], candidates, opacity };
    };
    const visible = (el) => {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') return false;
      const rect = el.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) return false;
      return true;
    };
    const issues = [];
    const smallText = [];
    const all = document.querySelectorAll('body *');
    for (const el of all) {
      if (['SCRIPT', 'STYLE', 'NOSCRIPT', 'SVG', 'PATH'].includes(el.tagName)) continue;
      if (el.closest('.code-block') || el.closest('svg')) continue;
      if (!visible(el)) continue;
      const directText = Array.from(el.childNodes)
        .filter((n) => n.nodeType === 3)
        .map((n) => n.textContent.trim())
        .join(' ')
        .trim();
      if (!directText) continue;
      const cs = getComputedStyle(el);
      const fg = parseColor(cs.color);
      if (!fg) continue;
      const { candidates, opacity } = bgOf(el);
      let worst = Infinity;
      let worstBg = null;
      for (const bg of candidates) {
        const fgEff = blend({ ...fg, a: fg.a * opacity }, bg);
        const r = ratio(fgEff, bg);
        if (r < worst) {
          worst = r;
          worstBg = bg;
        }
      }
      const fontSize = parseFloat(cs.fontSize);
      const fontWeight = parseInt(cs.fontWeight, 10) || 400;
      const selector = el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).join('.') : '');
      if (worst < 4.5) {
        issues.push({
          selector,
          text: directText.slice(0, 60),
          color: cs.color,
          bg: `rgb(${worstBg.r}, ${worstBg.g}, ${worstBg.b})`,
          ratio: Math.round(worst * 100) / 100,
          fontSize,
          fontWeight,
        });
      }
      if (fontSize < 12) {
        const allow = el.closest('.ad-badge, .section-kicker, .consent-kicker, .login-kicker, .success-kicker, .col-label, .funnel-index, .history-group-label, .sidebar-section-label, .sidebar-count, .assistant-tag, .mini-chip, .billing-pill, .review-pill, .filter-count, .status-pill, kbd, .ad-why-btn, .ad-why-short, .ad-why-static, .ad-advertiser, .ad-badge, .eyebrow-pill, .date-chip, .mono-chip, .char-count, .insight-tag, .quote-status, .ad-why-list dt, .fake-avatar, .process-steps li > span, .login-demo-hint small');
        if (!allow) {
          smallText.push({ selector, text: directText.slice(0, 50), fontSize });
        }
      }
    }
    // placeholders
    for (const el of document.querySelectorAll('input, textarea')) {
      if (!visible(el) || !el.placeholder) continue;
      const cs = getComputedStyle(el);
      const ph = getComputedStyle(el, '::placeholder');
      const fg = parseColor(ph.color);
      if (!fg) continue;
      const { candidates } = bgOf(el);
      let worst = Infinity;
      let worstBg = null;
      for (const bg of candidates) {
        const fgEff = blend(fg, bg);
        const r = ratio(fgEff, bg);
        if (r < worst) {
          worst = r;
          worstBg = bg;
        }
      }
      if (worst < 4.5) {
        issues.push({
          selector: `${el.tagName.toLowerCase()}[placeholder]`,
          text: el.placeholder.slice(0, 40),
          color: ph.color,
          bg: `rgb(${worstBg.r}, ${worstBg.g}, ${worstBg.b})`,
          ratio: Math.round(worst * 100) / 100,
          fontSize: parseFloat(cs.fontSize),
          fontWeight: 400,
        });
      }
    }
    return { issues, smallText, count: all.length };
  });
}

async function main() {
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
  if (!healthy) throw new Error(`Server not healthy:\n${logs.join('')}`);

  const browser = await chromium.launch({ executablePath: findBrowser(), headless: true, args: ['--no-sandbox', '--force_high_performance_gpu', '--ignore-gpu-blocklist', '--enable-gpu-rasterization', '--use-angle=d3d11', '--enable-zero-copy'] });
  const report = { generatedAt: new Date().toISOString(), pages: [], totals: { violations: 0, smallText: 0 } };

  const audit = async (theme, label, url, setup, waitFor) => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'en-US' });
    await context.addInitScript((t) => {
      try {
        window.localStorage.setItem('cg_theme_v1', t);
      } catch {}
    }, theme);
    const page = await context.newPage();
    await page.goto(`${BASE}${url}`, { waitUntil: 'domcontentloaded' });
    if (waitFor) await page.waitForSelector(waitFor, { timeout: 15000 });
    if (setup) await setup(page);
    await page.waitForTimeout(500);
    const result = await auditPage(page, label);
    const dedup = (list) => {
      const seen = new Set();
      return list.filter((item) => {
        const key = `${item.selector}|${item.text}|${item.color}|${item.bg}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    };
    const entry = {
      theme,
      page: label,
      violations: dedup(result.issues),
      smallText: dedup(result.smallText),
    };
    report.pages.push(entry);
    report.totals.violations += entry.violations.length;
    report.totals.smallText += entry.smallText.length;
    console.log(`[${theme}] ${label}: contrast violations=${entry.violations.length}, small text=${entry.smallText.length}`);
    for (const v of entry.violations.slice(0, 12)) {
      console.log(`   LOW ${v.ratio}:1 ${v.selector} "${v.text}" (${v.color} on ${v.bg}, ${v.fontSize}px/${v.fontWeight})`);
    }
    for (const s of entry.smallText.slice(0, 8)) {
      console.log(`   SMALL ${s.fontSize}px ${s.selector} "${s.text}"`);
    }
    await context.close();
  };

  const rejectConsent = async (page) => {
    await page.waitForSelector('[data-testid="consent-banner"]');
    await page.click('[data-testid="consent-reject"]');
    await page.waitForSelector('[data-testid="consent-banner"]', { state: 'detached' });
    await page.waitForSelector('[data-testid="ad-card"]:not(.ad-card-house)');
  };

  for (const theme of ['light', 'dark']) {
    await audit(theme, 'consent banner', '/', null, '[data-testid="consent-banner"]');
    await audit(theme, 'consent customize', '/', async (page) => {
      await page.click('[data-testid="consent-customize"]');
      await page.waitForSelector('[data-testid="consent-customize-panel"]');
    }, '[data-testid="consent-banner"]');
    await audit(theme, 'chat + paid ad', '/', rejectConsent, '[data-testid="ad-card"]');
    await audit(theme, 'chat + why panel', '/', async (page) => {
      await rejectConsent(page);
      await page.click('[data-testid="ad-why-toggle"]');
      await page.waitForSelector('[data-testid="ad-why-text"]');
    }, '[data-testid="ad-card"]');
    await audit(theme, 'chat + house ad (GPC)', '/', async (page) => {
      await page.waitForSelector('[data-testid="ad-card"]');
    }, '[data-testid="ad-card"]');
    await audit(theme, 'privacy-settings', '/privacy-settings', null, '[data-testid="privacy-settings-page"]');
    await audit(theme, 'privacy-policy', '/privacy', null, '[data-testid="privacy-policy-page"]');
    await audit(theme, 'terms', '/terms', null, '[data-testid="terms-page"]');
    await audit(theme, 'advertise', '/advertise', null, '[data-testid="advertise-form"]');
    await audit(theme, 'admin login', '/admin', null, '[data-testid="admin-login"]');
    await audit(theme, 'admin dashboard', '/admin', async (page) => {
      await page.fill('#admin-token', TOKEN);
      await page.click('.login-submit');
      await page.waitForSelector('[data-testid="kpi-impressions"]', { timeout: 15000 });
      await page.waitForSelector('[data-testid="campaign-card"]');
    }, '[data-testid="admin-login"]');
    await audit(theme, 'admin review modal', '/admin', async (page) => {
      await page.fill('#admin-token', TOKEN);
      await page.click('.login-submit');
      await page.waitForSelector('[data-testid="campaign-card"]', { timeout: 15000 });
      await page.locator('[data-testid="review-button"]').first().click();
      await page.waitForSelector('[data-testid="review-modal"]');
    }, '[data-testid="admin-login"]');
    await audit(theme, '404', '/definitely-not-a-page', null, '.notfound-card');
  }

  await browser.close();
  const outPath = path.join(ART, 'contrast-audit.json');
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2));
  console.log(`\nTOTAL contrast violations: ${report.totals.violations}, small text: ${report.totals.smallText}`);
  console.log(`Report: ${outPath}`);
  if (report.totals.violations > 0) process.exitCode = 2;
}

main()
  .catch((err) => {
    console.error('CONTRAST AUDIT FAILED:', err);
    if (logs.length) console.error(logs.join('').slice(-1500));
    process.exitCode = 1;
  })
  .finally(() => {
    try {
      server.kill();
    } catch {}
  });

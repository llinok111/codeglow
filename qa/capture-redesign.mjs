import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';

/**
 * Redesign screenshot matrix — previous build vs current build (Violet Dusk theme).
 *
 * Captures, for light + dark × desktop 1280×900 + mobile 390×844:
 *   chat welcome, consent collapsed, consent expanded, chat conversation + ad card,
 *   Why panel, privacy settings, /advertise, /admin, 404.
 * Runs one server + one browser + one page at a time, forces the high-performance GPU
 * through Edge/Chromium GPU flags, and writes side-by-side composites.
 */

const ROOT = process.cwd();
const PORT = 8794;
const BASE = `http://127.0.0.1:${PORT}`;
const TOKEN = 'capture-admin-token-2026';
const ART = process.env.E2E_ART_DIR || path.join(ROOT, 'renders', 'redesign');
const OLD_STATIC_DIR = process.env.OLD_STATIC_DIR || '';
const NEW_STATIC_DIR = path.join(ROOT, 'dist', 'client');
const DATA_DIR = path.join(os.tmpdir(), 'cg-capture-redesign');
const GPU_ARGS = [
  '--disable-dev-shm-usage',
  '--no-sandbox',
  '--force_high_performance_gpu',
  '--ignore-gpu-blocklist',
  '--enable-gpu-rasterization',
  '--use-angle=d3d11',
  '--enable-zero-copy',
];

function findBrowser() {
  const candidates = [
    process.env.E2E_BROWSER,
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
  ].filter(Boolean);
  for (const candidate of candidates) if (fs.existsSync(candidate)) return candidate;
  throw new Error(`No Chromium browser found. Tried: ${candidates.join(', ')}`);
}

async function startServer(staticDir) {
  fs.rmSync(DATA_DIR, { recursive: true, force: true });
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
      STATIC_DIR: staticDir,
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
  for (let i = 0; i < 200; i += 1) {
    try {
      const res = await fetch(`${BASE}/api/health`);
      if (res.ok) return server;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  try {
    server.kill();
  } catch {}
  throw new Error(`Server for ${staticDir} did not become healthy:\n${logs.join('').slice(-1500)}`);
}

const VIEWPORTS = [
  { key: 'desktop', width: 1280, height: 900, scale: 1, mobile: false },
  { key: 'mobile', width: 390, height: 844, scale: 2, mobile: true },
];
const THEMES = ['light', 'dark'];

async function captureBuild(browser, outDir, label) {
  fs.mkdirSync(outDir, { recursive: true });
  let count = 0;
  for (const theme of THEMES) {
    for (const vp of VIEWPORTS) {
      const newContext = async () => {
        const context = await browser.newContext({
          viewport: { width: vp.width, height: vp.height },
          deviceScaleFactor: vp.scale,
          isMobile: vp.mobile,
          hasTouch: vp.mobile,
          locale: 'en-US',
        });
        await context.addInitScript((t) => {
          try {
            window.localStorage.setItem('cg_theme_v1', t);
          } catch {}
        }, theme);
        const page = await context.newPage();
        return { context, page };
      };
      const shot = async (page, name) => {
        const file = path.join(outDir, `${theme}-${vp.key}-${name}.png`);
        await page.screenshot({ path: file });
        count += 1;
      };

      // Consent collapsed + expanded (fresh visitor, no stored choice)
      {
        const { context, page } = await newContext();
        await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('[data-testid="consent-banner"]');
        await page.waitForSelector('[data-testid="ad-card"]');
        await page.waitForTimeout(450);
        await shot(page, '02-consent-collapsed');
        await page.click('[data-testid="consent-customize"]');
        await page.waitForSelector('[data-testid="consent-customize-panel"]');
        await page.waitForTimeout(350);
        await shot(page, '03-consent-expanded');
        await context.close();
      }

      // Chat welcome (banner hidden for this visit → house ad + clean welcome)
      {
        const { context, page } = await newContext();
        await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('[data-testid="consent-banner"]');
        await page.click('[data-testid="consent-hide"]');
        await page.waitForSelector('[data-testid="consent-banner"]', { state: 'detached' });
        await page.waitForSelector('[data-testid="welcome"]');
        await page.waitForSelector('[data-testid="ad-card"]');
        await page.waitForTimeout(450);
        await shot(page, '01-chat-welcome');
        await context.close();
      }

      // Conversation + paid ad + Why panel
      {
        const { context, page } = await newContext();
        await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('[data-testid="consent-banner"]');
        await page.click('[data-testid="consent-reject"]');
        await page.waitForSelector('[data-testid="consent-banner"]', { state: 'detached' });
        await page.waitForSelector('[data-testid="ad-card"]:not(.ad-card-house)');
        await page.fill('[data-testid="composer-input"]', 'How do I debounce a function in TypeScript?');
        await page.click('[data-testid="send-button"]');
        await page.waitForSelector('.msg-assistant .assistant-bubble', { timeout: 15000 });
        await page.waitForSelector('[data-testid="typing-indicator"]', { state: 'detached', timeout: 15000 }).catch(() => {});
        await page.waitForTimeout(600);
        await page.mouse.move(4, 4);
        await page.waitForTimeout(150);
        await shot(page, '04-chat-conversation');
        await page.click('[data-testid="ad-why-toggle"]');
        await page.waitForSelector('[data-testid="ad-why-text"]');
        await page.waitForTimeout(350);
        await shot(page, '05-chat-why');
        await context.close();
      }

      // Privacy settings
      {
        const { context, page } = await newContext();
        await page.goto(`${BASE}/privacy-settings`, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('[data-testid="privacy-settings-page"]');
        await page.waitForTimeout(450);
        await shot(page, '06-privacy-settings');
        await context.close();
      }

      // Advertise
      {
        const { context, page } = await newContext();
        await page.goto(`${BASE}/advertise`, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('[data-testid="advertise-form"]');
        await page.waitForTimeout(450);
        await shot(page, '07-advertise');
        await context.close();
      }

      // Admin dashboard
      {
        const { context, page } = await newContext();
        await page.goto(`${BASE}/admin`, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('[data-testid="admin-login"]');
        await page.fill('#admin-token', TOKEN);
        await page.click('.login-submit');
        await page.waitForSelector('[data-testid="kpi-impressions"]', { timeout: 15000 });
        await page.waitForSelector('[data-testid="campaign-card"]');
        await page.waitForTimeout(500);
        await shot(page, '08-admin');
        await context.close();
      }

      // 404
      {
        const { context, page } = await newContext();
        await page.goto(`${BASE}/definitely-not-a-page`, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('.notfound-card');
        await page.waitForTimeout(250);
        await shot(page, '09-404');
        await context.close();
      }
      console.log(`  [${label}] ${theme}/${vp.key} done (${count} shots)`);
    }
  }
  return count;
}

function writeComparePages() {
  const oldDir = path.join(ART, 'screens', 'old');
  const newDir = path.join(ART, 'screens', 'new');
  const compareDir = path.join(ART, 'compare');
  fs.mkdirSync(compareDir, { recursive: true });
  const files = fs.readdirSync(newDir).filter((f) => f.endsWith('.png')).sort();
  const pages = [];
  for (const file of files) {
    const oldFile = path.join(oldDir, file);
    if (!fs.existsSync(oldFile)) continue;
    const isMobile = file.includes('-mobile-');
    const width = isMobile ? 390 : 1280;
    const html = `<!doctype html><html><head><meta charset="utf-8"><style>
      *{box-sizing:border-box}body{margin:0;background:#141019;font-family:Segoe UI,system-ui,sans-serif;color:#f1ecf9}
      .wrap{display:flex;gap:16px;padding:16px;width:max-content}
      .col{display:flex;flex-direction:column;gap:8px}
      .label{font-size:14px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;padding:4px 2px}
      .old .label{color:#c7b085}.new .label{color:#c4b5fd}
      img{display:block;width:${width}px;height:auto;border-radius:8px;border:1px solid rgba(255,255,255,.12)}
      h1{font-size:15px;margin:0;padding:14px 16px 0;font-weight:600;color:#cfc5de}
    </style></head><body>
      <h1>${file.replace('.png', '')} — left: previous build / right: current build (Violet Dusk)</h1>
      <div class="wrap">
        <div class="col old"><div class="label">Before</div><img src="file:///${oldFile.replace(/\\/g, '/')}"></div>
        <div class="col new"><div class="label">After · Violet Dusk</div><img src="file:///${path.join(newDir, file).replace(/\\/g, '/')}"></div>
      </div>
    </body></html>`;
    const htmlPath = path.join(compareDir, `${file.replace('.png', '.html')}`);
    fs.writeFileSync(htmlPath, html);
    pages.push({ file, htmlPath, outPath: path.join(compareDir, file), isMobile });
  }
  return pages;
}

async function renderCompare(browser, pages) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
  for (const item of pages) {
    const width = item.isMobile ? 390 * 2 + 16 * 3 : 1280 * 2 + 16 * 3;
    const height = item.isMobile ? 844 + 90 : 900 + 90;
    await page.setViewportSize({ width, height });
    await page.goto(`file:///${item.htmlPath.replace(/\\/g, '/')}`, { waitUntil: 'load' });
    await page.waitForTimeout(120);
    await page.screenshot({ path: item.outPath, fullPage: false });
  }
  await page.close();
  for (const item of pages) fs.rmSync(item.htmlPath, { force: true });
}

async function main() {
  if (!fs.existsSync(NEW_STATIC_DIR)) throw new Error(`New build not found: ${NEW_STATIC_DIR} (run npm run build first)`);
  const hasOld = Boolean(OLD_STATIC_DIR) && fs.existsSync(OLD_STATIC_DIR);
  fs.mkdirSync(ART, { recursive: true });

  const browser = await chromium.launch({ executablePath: findBrowser(), headless: true, args: GPU_ARGS });
  let totalNew = 0;
  let totalOld = 0;
  try {
    const probe = await browser.newPage();
    await probe.goto('about:blank');
    const renderer = await probe.evaluate(() => {
      const canvas = document.createElement('canvas');
      const gl = canvas.getContext('webgl');
      const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
      return gl ? gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) : 'no-webgl';
    });
    await probe.close();
    console.log('WebGL renderer:', renderer);
    fs.writeFileSync(
      path.join(ART, 'gpu-renderer.txt'),
      [
        `WebGL renderer: ${renderer}`,
        `Browser: ${findBrowser()} (headless)`,
        `Args: ${GPU_ARGS.join(' ')}`,
        `Concurrency: 1 browser, 1 page at a time`,
        `Generated: ${new Date().toISOString()}`,
      ].join('\n') + '\n',
    );

    console.log('Capturing NEW build (Violet Dusk)…');
    let server = await startServer(NEW_STATIC_DIR);
    try {
      totalNew = await captureBuild(browser, path.join(ART, 'screens', 'new'), 'new');
    } finally {
      try {
        server.kill();
      } catch {}
    }
    await new Promise((r) => setTimeout(r, 600));

    if (hasOld) {
      console.log('Capturing OLD build (OLD_STATIC_DIR)…');
      server = await startServer(OLD_STATIC_DIR);
      try {
        totalOld = await captureBuild(browser, path.join(ART, 'screens', 'old'), 'old');
      } finally {
        try {
          server.kill();
        } catch {}
      }
      await new Promise((r) => setTimeout(r, 600));
      const comparePages = writeComparePages();
      await renderCompare(browser, comparePages);
      console.log(`Composites: ${comparePages.length}`);
    } else {
      console.log(`OLD_STATIC_DIR not set or not found (${OLD_STATIC_DIR || 'unset'}); skipped before/after comparison.`);
    }
  } finally {
    await browser.close();
  }
  console.log(`NEW shots: ${totalNew}, OLD shots: ${totalOld}, ART: ${ART}`);
}

main().catch((err) => {
  console.error('CAPTURE FAILED:', err);
  process.exitCode = 1;
});

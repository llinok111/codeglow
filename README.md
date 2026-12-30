# CodeGlow — AI Coding Assistant with Clearly Labeled Ads

[![Status: Beta — early preview](https://img.shields.io/badge/status-Beta%20%E2%80%94%20early%20preview-7C3AED)](https://github.com/llinok111/codeglow/releases/tag/v0.3.0-beta)
[![License: MIT](https://img.shields.io/badge/license-MIT-7C3AED.svg)](LICENSE)
[![CI](https://github.com/llinok111/codeglow/actions/workflows/ci.yml/badge.svg)](https://github.com/llinok111/codeglow/actions/workflows/ci.yml)
[![Node.js >= 24](https://img.shields.io/badge/node-%E2%89%A524-339933?logo=node.js&logoColor=white)](package.json)

> **Beta — early preview, APIs and data may change.** CodeGlow `v0.3.0-beta` is the third public demo beta: the **Violet Dusk (紫霞)** UI redesign — a violet design system, a modular token-driven CSS architecture, and every page redrawn in light/dark and EN/中文 — with no backend or API changes. Run it locally, kick the tires, and tell us what breaks. See the [v0.3.0-beta release notes](https://github.com/llinok111/codeglow/releases/tag/v0.3.0-beta) and the [landing page](https://llinok111.github.io/codeglow/).

**CodeGlow is an English-first AI coding assistant for developers with a clearly labeled ad slot above the chat composer**, a self-hosted direct-sold ad server, consent-gated personalized ads, and a real-time admin console for reviewing orders and monitoring delivery, billing, and personalization metrics.

- **For developers:** pair-program with AI and see at most one clearly labeled **"Ad"** card above the composer — never mixed into AI answers.
- **For advertisers:** book the single composer-top slot directly. See [Advertise on CodeGlow](#advertise-on-codeglow).
- Default UI language: **English**; one-click **中文** switch (persisted in `localStorage`).
- Currency: **USD** everywhere (rate card, quotes, budgets, billing, admin dashboard).
- Legal pages: **`/privacy`**, **`/terms`**, and **`/privacy-settings`** (also `/settings/privacy` and `/privacy#settings`).
- Zero external ad networks, no third-party cookies or tracking pixels, no online payment integration.

> **Demo admin token:** `capo-admin-2026` is a documented **local demo only** credential. `NODE_ENV=production` refuses to start with the default token — always set a strong random `ADMIN_TOKEN` before deploying.

> **Legal note:** `/privacy` and `/terms` ship as English template drafts with bracketed placeholders (`[Company Name]`, `[Contact Email]`, `[Company Address]`, `[Jurisdiction]`). They are not legal advice — replace the placeholders and have qualified counsel review them before launch.

## Screenshots

| Chat workspace with composer-top ad | Personalized ad with "Why this ad?" |
| --- | --- |
| ![Chat workspace with a labeled ad above the composer](docs/screenshots/chat-workspace.png) | ![Personalized ad with the Why this ad panel open](docs/screenshots/personalized-ad-why.png) |

| First-visit consent banner | Dark theme |
| --- | --- |
| ![First-visit consent banner with Accept all, Reject non-essential, and Customize](docs/screenshots/consent-banner.png) | ![Dark theme chat workspace](docs/screenshots/chat-dark.png) |

| Advertise page (`/advertise`) | Admin console (`/admin`) |
| --- | --- |
| ![Advertise page with rate card, quote calculator, and application form](docs/screenshots/advertise-page.png) | ![Admin console delivery overview](docs/screenshots/admin-dashboard.png) |

More screenshots (mobile, privacy settings, admin review modal, Chinese UI) live in [`docs/screenshots/`](docs/screenshots).

---

## What's new in v0.3.0-beta

- **Violet Dusk (紫霞) theme** — a new violet primary (`#7C3AED`, `#A78BFA` in dark mode) on warm neutral surfaces; amber is reserved for ad disclosure only (the "Ad" badge, ad card, and compliance copy). Blue/indigo are gone from the design tokens.
- **Modular CSS architecture** — `src/client/styles/tokens.css` is the single source of design tokens, and the old single-file stylesheet is split into 29 files (tokens, base, layout, 22 components, 5 pages, `main.css`) with BEM-style class names; `qa/token-audit.mjs` enforces the token contract (0 violations).
- **Every page redrawn** — chat workspace, ad card, consent banner, privacy settings, privacy policy, terms, 404, `/advertise`, and `/admin` in light/dark themes and EN/中文, keeping every compliance rule and `data-testid` intact. Backend, ad serving, billing, and privacy logic are unchanged.
- **Tests**: 13 Vitest files / 154 tests, 303 browser end-to-end assertions, 0 contrast violations, and 273/273 consent-banner and heading checks.

Previous release: **v0.2.0-beta** shipped 16 reliability, privacy, and UX bug fixes plus a UI color/detail refresh on top of `v0.1.0-beta`.

---

## Features

### AI coding assistant
- Streaming-style chat workspace with multi-turn sessions stored in browser `localStorage`.
- Mock provider by default (`LLM_PROVIDER=mock`, zero cost, no API key) with English and Chinese replies; optional OpenAI-compatible provider (`LLM_PROVIDER=openai`).
- Markdown rendering with language-tagged code blocks and one-click copy.
- Strict prompt isolation: ads, ad copy, and extracted topics are **never** added to LLM context, and ads never change AI answers.

### Ad slot above the composer
- Dedicated `chat_top_banner` placement rendered between the conversation and the message composer.
- Every card shows an **"Ad"** badge and the advertiser name, a "Why this ad?" explanation, and a close ("×") button (hidden for the rest of the tab session).
- Fixed footer statement everywhere: *"Ads are separate from AI answers and never change AI responses."*
- Impressions are reported once after ≥1 second of ≥50% visibility (IntersectionObserver); clicks go through a tracked redirect with a signed, expiring token.
- Frequency capping per session, minimum interval between ads, weighted rotation, and a house-ad fallback (`CodeGlow`) when no paid ad matches or a cap is hit. House ads are never billed.

### Consent-gated personalization (opt-in only)
- **Before a choice is made:** no paid ads are served — only a house ad or nothing (`reason: "consent_required"`). No ad-session cookies are set (the random ad session id lives in `sessionStorage`).
- **First-visit consent banner:** three equal-weight buttons — **Accept all**, **Reject non-essential**, **Customize** — no pre-ticked boxes and no "continue implies consent". Customize exposes a personalization toggle that is **off by default**.
- **Reject non-essential:** only non-personalized ads (placement, language, device class, frequency capping). No topic extraction.
- **Accept all / Customize with personalization on:** after each assistant reply, the browser sends up to the last 3 user messages (each truncated to 500 characters, 8 KB request cap, rate-limited to 30/min) to `POST /api/ads/context`. The server:
  - extracts at most **5 topic tags** from a **26-topic allowlist** (e.g. `databases`, `frontend`, `backend`, `api`, `devops`, `ai-ml`),
  - discards **all** tags if any message hits the **13 sensitive-category blocklist** (health, religion, politics, sexual orientation, race/ethnicity, union membership, genetic/biometric, financial hardship, minors, gambling, alcohol/tobacco/drugs, crime/legal, other sensitive) — and stores no matched words,
  - stores **only** `session_id`, `topics_json`, `expires_at` (24-hour TTL), and `updated_at` — never raw message text; nothing is logged,
  - keeps a sticky empty suppression row for 24 hours after a sensitive hit.
- **Matching:** topic-targeted campaigns are eligible only when the user opted in, GPC is not active, and the campaign's topics intersect the stored tags. Matching ads return `personalized: true` with `matched_topics` and a human-readable `why` (e.g. `Matched topic: Databases`). Non-matching or non-targeted ads are served as non-personalized.
- **Why this ad?** shows the actual reason, the separation statement, and a link to `/privacy-settings`.
- **Withdraw consent in ≤2 clicks:** the Privacy settings toggle or "Do Not Sell or Share My Personal Information" turns personalization off and immediately deletes stored topic tags.
- **Delete my ad data:** removes the consent record and stored topic tags for the session.
- **Global Privacy Control:** `Sec-GPC: 1` or `navigator.globalPrivacyControl === true` forces non-personalized ads, disables the toggle, and suppresses the banner.
- **Data subject controls:** `/privacy-settings` shows the current choice, consent version, GPC status, stored topic tags with expiry, data-use summary, and links to the policies.

### Direct-sold advertising (USD rate card)
| Billing model | Price | Minimum budget | Notes |
| --- | --- | --- | --- |
| CPM | **$4.00** per 1,000 impressions | **$40.00** | Billed proportionally per impression (`$0.004` each). |
| CPC | **$0.40** per click | **$25.00** | Billed per valid, deduplicated click. |
| Flat | **$399.00** per 30-day flight | **$399.00** | Shorter flights are prorated per day and rounded up to whole dollars (e.g. 14 days = $187.00). |

- Public Advertise page (`/advertise`): live quote calculator, 26 optional topic-targeting checkboxes (max 5), plain-text creative preview, application form.
- Campaigns start in `pending_review`; an admin must approve the creative (optionally activating immediately) before delivery.
- Campaign lifecycle: `pending_review → active ⇄ paused`, plus `rejected`, `exhausted`, `draft`.
- Billing integrity: an impression is billable only for an active, in-flight, non-exhausted campaign with an approved creative; duplicate or late events are recorded with `cost = 0` and a `non_billable_reason` (`duplicate`, `house`, `campaign_inactive`). Expired tokens return `410 TOKEN_EXPIRED`; inactive campaigns return `410 CAMPAIGN_INACTIVE` and never redirect.
- Seed/history demo data uses random, already-expired impression tokens (never replayable).

### Admin console (`/admin`)
- Token login (`ADMIN_TOKEN`); the server **refuses to start in production with the default token**.
- KPIs: paid impressions, clicks, CTR, fill rate, estimated revenue (usage + flat contract), pending reviews.
- Delivery funnel (requests → paid fills → valid impressions → valid clicks).
- **Personalization card:** personalized vs non-personalized impressions with share (`kpi-personalized`, `kpi-non-personalized`).
- House-ad fallback preview and delivery status.
- Campaign list with status filters, search, topic targeting display, budget/contract progress, and review modal (approve & activate / approve only / reject with required reason, checklist, audit note).
- All amounts displayed in USD.

### Internationalization & UX
- English by default; EN / 中文 switch in the chat header, Advertise page, Admin login/top bar, and legal pages.
- Locale-aware number/date formatting, USD money formatting, and translated status/billing labels.
- Responsive layouts for desktop, tablet (768 px) and mobile (390 px) with no horizontal overflow.
- **Violet Dusk design system**: `src/client/styles/tokens.css` is the single source of design tokens, consumed by modular component and page stylesheets with BEM-style class names; the light and dark palettes share one violet accent (`#7C3AED` / `#A78BFA`) while amber is reserved for ad disclosure.
- Light / Dark / System theme switch in the chat sidebar and in Privacy settings → Appearance; the preference is stored in `cg_theme_v1` and applied before first paint.
- Chat message actions (Copy, Regenerate last reply), one-click code copy with lightweight syntax highlighting, collapsible desktop sidebar, and a focus-trapped mobile history drawer.
- Compact composer-top ad card (84–94 px desktop, 88–96 px mobile) with a desktop "Why this ad?" popover and inline mobile expansion; the loading skeleton matches the loaded card height.
- The first-visit consent banner reserves its own height at the bottom of the chat shell (never covers the composer, ad card, or sidebar footer), keeps its explanation to ≤ 60 words, and uses compact mobile ad disclosures so 375 px cards show no ellipsis.
- Accessibility: WCAG AA contrast (≥ 4.5:1) for ad footer and "Why this ad?" text on both paid and house cards, ≥ 32 px desktop / ≥ 40–44 px mobile hit targets for Why/language/theme controls, one `h1` per page (including a screen-reader session heading in chat), focus-visible outlines, semantic labels, `role="switch"` toggles, and `prefers-reduced-motion` support.

---

## Architecture

```mermaid
flowchart LR
  subgraph Browser["Browser (React SPA)"]
    Chat["Chat workspace /"]
    AdSlot["AdSlot above composer"]
    Consent["Consent banner + Privacy settings"]
    Adv["Advertise page /advertise"]
    Admin["Admin console /admin"]
    Legal["Privacy / Terms / Privacy settings"]
  end

  subgraph Server["Express server (Node 24)"]
    API["REST API /api/*"]
    RL["Rate limiter + security headers + JSON access log"]
    AdsSvc["Ad serving & billing service"]
    PrivSvc["Consent & topic extraction service"]
    LLM["LLM adapter (mock | OpenAI-compatible)"]
    DB[("SQLite (node:sqlite)")]
  end

  Chat -->|POST /api/chat| API
  AdSlot -->|GET /api/ads/serve| API
  AdSlot -->|POST impression / click| API
  Chat -->|POST /api/ads/context only after opt-in| API
  Consent -->|GET/POST /api/privacy/consent, DELETE /api/privacy/data| API
  Adv -->|rate-card, topics, quote, applications| API
  Admin -->|login, overview, review, activate, pause| API
  API --> RL --> AdsSvc & PrivSvc & LLM
  AdsSvc --> DB
  PrivSvc --> DB
  LLM -.->|OpenAI-compatible HTTP when configured| Provider["External LLM provider"]
```

- **Frontend:** React 19 + Vite 6 (`src/client`), hand-written modular CSS design system: `src/client/styles/tokens.css` (single source of design tokens) imported by `base.css`, `layout.css`, `components/*.css`, `pages/*.css`, and `main.css`.
- **Backend:** Express 5 + `node:sqlite` (`src/server`), TypeScript compiled to `dist/server`.
- **Persistence:** a single SQLite file (`data/adserver.db` by default) with tables `advertisers`, `campaigns`, `creatives`, `house_ads`, `ad_requests`, `impressions`, `clicks`, `consents`, `ad_context`.
- **No external services required** in the default configuration.

---

## Quick start

Requirements: **Node.js ≥ 24** and npm.

```bash
npm ci
npm run build
npm start
# → CodeGlow listening on http://127.0.0.1:8787
```

Or for development with hot reload:

```bash
npm run dev
# API server on http://127.0.0.1:8787, Vite dev server on http://localhost:5173
```

Open http://127.0.0.1:8787:

| Route | Description |
| --- | --- |
| `/` | Chat workspace with ad slot above the composer and consent banner on first visit |
| `/advertise` | Rate card, quote calculator, topic targeting, application form |
| `/admin` | Ad admin console (development demo token: `capo-admin-2026`) |
| `/privacy` | Privacy Policy (English template) |
| `/terms` | Terms of Service (English template) |
| `/privacy-settings` | Consent status, personalization toggle, GPC status, stored topic tags, delete ad data |

Other scripts:

```bash
npm test            # full Vitest suite (API, privacy, personalization, hardening, deploy artifacts)
npm run typecheck   # client + server TypeScript checks
npm run reset-db    # delete and re-seed the local SQLite database
npm run backup      # consistent VACUUM INTO backup with integrity_check
```

### Demo path (about 2 minutes)

1. **Consent banner** — open `/` in a fresh tab. Before you choose, only the house ad (or nothing) is shown. Click **Accept all** (or **Customize** → enable personalization).
2. **Chat** — ask a developer question such as *"How do I design a REST API with Express and Postgres?"*. The default mock LLM replies with an explanation and a code sample.
3. **Personalized ad + Why** — after the reply, the ad slot refreshes to a topic-matched paid ad. Open **Why this ad?** to see the advertiser, the matched topic tags, the 24-hour expiry, and the link to `/privacy-settings`.
4. **Advertise** — open `/advertise` to try the USD quote calculator, pick up to 5 of 26 topics, and submit a campaign application (it lands in `pending_review`).
5. **Admin** — open `/admin` and sign in with the local demo token `capo-admin-2026`, then approve and activate the application you just submitted. It starts serving immediately.

---

## API overview

| Method & path | Purpose |
| --- | --- |
| `GET /api/health` | Liveness/readiness: status, time, provider, personalization/consent version |
| `POST /api/chat` | AI reply (`messages[]`, optional `session_id`); validates input, never includes ads or topics |
| `GET /api/ads/serve` | Serve an ad for `placement=chat_top_banner&session_id=…&device=…&lang=…` (optional `gpc=1`); returns `type` (`paid`/`house`/`none`), `personalized`, `why`, `matched_topics`, tokens, plus timing hints (`next_eligible_at` on paid serves, `retry_after_ms` on `min_interval` fallbacks; caps unchanged) |
| `POST /api/ads/context` | Opt-in topic extraction from up to 3 user messages (≤500 chars each, 8 KB body limit, rate-limited); stores only allowlisted topics for 24 h |
| `POST /api/ads/impression` | Report a visible impression for a token (idempotent; non-billable events recorded with `cost = 0`) |
| `GET /api/ads/click/:token` | Validate token and redirect to the landing page (410 on expired/inactive; records billable click) |
| `GET /api/advertise/rate-card` | USD rate card (CPM $4.00 / CPC $0.40 / Flat $399.00), minimums, benchmark CTR, topic catalog |
| `GET /api/advertise/topics` | 26 allowlisted topic keys and labels |
| `POST /api/advertise/quote` | Validate budget/duration and return a USD quote with estimated impressions/clicks |
| `POST /api/advertise/applications` | Submit a direct-sold application (creative + optional topics, max 5) |
| `GET /api/privacy/consent?session_id=…` | Consent state, active topics + expiry, `banner_required`, `gpc_detected`, `effective_personalization` |
| `POST /api/privacy/consent` | Save consent (`choice`, `personalization`, `gpc`, `consent_version`); GPC forces personalization off; turning personalization off clears topics |
| `DELETE /api/privacy/data` | Delete the session's consent record and stored topic tags |
| `POST /api/admin/login` | Verify the admin token (separately rate-limited) |
| `GET /api/admin/overview` | KPIs (incl. personalized/non-personalized impressions), funnel, campaigns, house ad |
| `POST /api/admin/campaigns/:id/review` | Approve (optionally auto-activate) or reject with a required reason |
| `POST /api/admin/campaigns/:id/activate` / `pause` | Activate or pause a campaign |

Authenticated admin routes accept `Authorization: Bearer <ADMIN_TOKEN>`. Rate-limited responses return `429` with `Retry-After` and `X-RateLimit-*` headers.

---

## Environment variables

Copy `.env.example` to `.env` and edit. All variables are optional in development.

| Variable | Default | Description |
| --- | --- | --- |
| `NODE_ENV` | `development` | `production` enforces a non-default `ADMIN_TOKEN` and enables access logs |
| `PORT` | `8787` | HTTP port |
| `HOST` | `127.0.0.1` | Bind address (use `0.0.0.0` in containers) |
| `ADMIN_TOKEN` | `capo-admin-2026` (dev only) | Admin bearer token; **must** be changed in production |
| `DATA_DIR` | `./data` | Directory for the SQLite database |
| `DATABASE_PATH` | `<DATA_DIR>/adserver.db` | Explicit SQLite file path (wins over `DATA_DIR`) |
| `STATIC_DIR` | `./dist/client` | Built frontend directory |
| `SEED_DATA` | `true` | `false` starts with an empty database |
| `TRUST_PROXY` | `false` | `true`, hop count, or Express trust-proxy string for reverse proxies |
| `RATE_LIMIT_WINDOW_MS` | `60000` | Rate-limit window |
| `RATE_LIMIT_PUBLIC_MAX` | `300` | Limit per IP for serve/impression/click/privacy |
| `RATE_LIMIT_CONTEXT_MAX` | `30` | Limit per IP for `/api/ads/context` |
| `RATE_LIMIT_ADMIN_MAX` | `120` | Limit per IP for authenticated admin routes |
| `RATE_LIMIT_LOGIN_MAX` | `10` | Limit per IP for `/api/admin/login` |
| `AD_FREQ_CAP_PER_SESSION` | `3` | Max paid ads per session |
| `AD_MIN_INTERVAL_SECONDS` | `15` | Minimum seconds between paid ads for a session |
| `AD_TOKEN_TTL_MINUTES` | `30` | Impression/click token lifetime |
| `ACCESS_LOG` | `true` (not `test`) | Structured JSON access logs (no query strings, bodies, tokens, sessions, or content) |
| `LLM_PROVIDER` | `mock` | `mock` or `openai` (any OpenAI-compatible API) |
| `OPENAI_API_KEY` | — | Required when `LLM_PROVIDER=openai` |
| `OPENAI_BASE_URL` | `https://api.openai.com/v1` | OpenAI-compatible base URL |
| `OPENAI_MODEL` | `gpt-4o-mini` | Model name |
| `OPENAI_TIMEOUT_MS` | `30000` | Upstream request timeout |

---

## Security & production hardening

- Production refuses to boot with the default `ADMIN_TOKEN` (exit code 1, structured `startup_failed` log).
- Security headers: CSP (`script-src 'self'`, `frame-ancestors 'none'`, no `unsafe-eval`), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`, `X-DNS-Prefetch-Control`, `Cache-Control: no-store` on API responses, and HSTS when the request is HTTPS (directly or via a trusted proxy).
- `X-Powered-By` disabled.
- Per-IP, per-bucket in-memory rate limiting (`429` + `Retry-After`).
- Structured JSON access logs omit query strings, request bodies, tokens, session ids, and chat content; startup logs never print tokens.
- Input validation on every route with English error messages and stable error codes.
- Graceful shutdown on `SIGINT`/`SIGTERM` (closes server, SQLite, and force-closes connections after 5 s); `unhandledRejection` is logged.
- Backup script uses `VACUUM INTO` + `PRAGMA wal_checkpoint(TRUNCATE)` and verifies the copy with `PRAGMA integrity_check`.

---

## Testing

```bash
npm test
```

Browser checks (optional, require a local Chromium/Edge and `npm run build` first):

```bash
node qa/e2e.mjs               # end-to-end flows + screenshots (port 8792, plus a default-config instance on 8797)
node qa/contrast-audit.mjs    # computed-style WCAG contrast audit across pages and both themes
node qa/banner-heading-audit.mjs  # consent banner geometry, heading hierarchy, default-config flow
node qa/token-audit.mjs       # design-token contract audit for src/client/styles/ (0 violations)
node qa/capture-redesign.mjs  # optional before/after screenshot matrix (set OLD_STATIC_DIR to an older build)
```

`qa/e2e.mjs` includes a default-config phase (no `AD_MIN_INTERVAL_SECONDS` / `AD_FREQ_CAP_PER_SESSION` overrides) that verifies Reject → non-personalized paid ad, Accept/Customize + chat → personalized ad with "Matched topics" in the Why panel, reload within the cooldown, consent banner geometry, hit targets, heading hierarchy, and mobile copy truncation, plus a regression phase for chat retry/long payloads, language switching, consent-save failure, multi-tab sync, stale consent versions, timezone offsets, and admin re-review. Screenshots default to `renders/e2e/`, `renders/contrast-audit/`, `renders/banner-audit/`, `renders/token-audit/`, and `renders/redesign/`, and can be redirected with `E2E_ART_DIR`.

The Vitest suite (13 files / 154 tests) covers:

- `tests/ads-serving.test.ts` — serving rules, placement/device/language targeting, house fallback, frequency capping, consent gate, GPC.
- `tests/ads-tracking.test.ts` — impression/click idempotency, token expiry, billing integrity after pause/reject/exhaustion (non-billable `410`), CPC/CPM/flat math.
- `tests/applications-admin.test.ts` — USD quotes, topic validation, application submission, admin login/review/activate/pause, dashboard baselines, seed token expiry.
- `tests/chat.test.ts` — English/Chinese mock replies, multi-turn context, prompt isolation (ads/topics never enter LLM context), OpenAI-compatible adapter.
- `tests/privacy-consent.test.ts` — consent persistence, GPC, withdrawal clears topics, delete data, context permissions/limits/truncation, 13 sensitive categories, benign phrase handling ("health check", "race condition"), sticky suppression.
- `tests/personalization-serving.test.ts` — undecided → house only, reject → non-personalized, opt-in matching, multi-topic `why`, no-match, GPC, expiry, sensitive suppression, deletion, caps/budget, personalized impression metrics.
- `tests/serving-timing.test.ts` — default min-interval/frequency-cap timing hints (`next_eligible_at`, `retry_after_ms`), topic-matched campaign priority with contextual fallback.
- `tests/ad-refresh.test.ts` — client refresh coalescing logic: topic diffing, cooldown-aware deferral, min-interval retry, cached paid-ad reuse guards.
- `tests/client-chat.test.ts` — chat payload trimming for long conversations, retry history, code-point-safe truncation, multi-tab session merge/delete.
- `tests/timezone-schedule.test.ts` — timezone-offset-aware scheduling dates and "today" boundaries.
- `tests/flat-budget.test.ts` — flat-rate quote and submit with an empty budget field.
- `tests/consent-version.test.ts` — stale consent versions are ignored and the banner re-appears.
- `tests/deploy-hardening.test.ts` — production token refusal, env parsing, OpenAI config, rate limits, security headers/HSTS, log redaction, Docker/deploy artifact checks, backup create/verify/restore.

---

## Deployment

See **[DEPLOY.md](DEPLOY.md)** for step-by-step instructions:

- Docker (`Dockerfile`, multi-stage, non-root `node` user, healthcheck, `/app/data` volume)
- Docker Compose (`docker-compose.yml`, required `ADMIN_TOKEN`, persistent volumes)
- Fly.io Free plan (1× shared-cpu-1x 512 MB + 1 GB volume)
- Render (Web Service + persistent disk, or Free web service + Neon Postgres for a future multi-instance setup)
- VPS (Ubuntu + Node 24 + systemd + Nginx/Caddy TLS)
- Production checklist, backups/restore, monitoring, and credential handoff

---

## Advertise on CodeGlow

Put your developer product directly above the chat composer in front of developers who are actively writing code.

### Placement

| | |
| --- | --- |
| **Slot** | `chat_top_banner` — directly above the chat composer, between the conversation and the input box |
| **Exclusivity** | Single slot, **100% share of voice** (one paid ad per page view; a house ad fills unfilled requests) |
| **Labeling** | Always rendered as a clearly labeled **"Ad"** card with advertiser name, **"Why this ad?"**, and a close button |
| **Personalization** | **Non-personalized by default.** Topic targeting (up to 5 of 26 developer topics) applies only to users who explicitly opt in to personalization; Global Privacy Control (GPC) always forces non-personalized ads |
| **Frequency** | Capped at 3 paid ads per session with a 15-second minimum interval (both configurable) |
| **Review** | Every creative is reviewed manually before going live |
| **Reporting** | Real-time impressions, clicks, CTR, and spend in the admin console; impressions count once after >=1s of >=50% visibility |

### Rate card (USD)

| Billing model | Price | Minimum budget | Notes |
| --- | --- | --- | --- |
| CPM | **$4.00** per 1,000 impressions | **$40.00** | Billed proportionally per impression ($0.004 each) |
| CPC | **$0.40** per click | **$25.00** | Billed per valid, deduplicated click |
| Flat | **$399.00** per 30-day flight | **$399.00** | Shorter flights prorated per day, rounded up to whole dollars (14 days = $187.00) |

Estimates use a benchmark CTR of 1.5%; actual results vary. A live quote calculator is built into `/advertise`.

### How to apply

1. **Open an ad application issue** using the [Advertise on CodeGlow template](https://github.com/llinok111/codeglow/issues/new?template=advertise.yml) — include your company/product, website, contact email, billing model, budget, schedule, optional topics (max 5), and ad copy (headline 2–40 chars, description 6–120 chars, CTA 2–12 chars, landing URL).
2. **Or email** `advertise@codeglow.example` *(placeholder address — replace with the maintainer's real contact email before accepting live orders)*.
3. We review the creative, confirm the schedule and invoice details, then activate the campaign in `/admin`.

> **Beta note:** CodeGlow is a demo beta. There is **no online payment** — submitting an application is free, and nothing is charged until a human confirms the order and invoices you separately. Demo campaigns and advertisers in the seed database are fictional.

**Want to see your ad here?** [Open an ad application](https://github.com/llinok111/codeglow/issues/new?template=advertise.yml).

---

## Project structure

```text
.github/           CI workflow (Node 24: typecheck, build, test) and issue templates
src/
  client/
    components/    AdSlot, ConsentBanner, Markdown, SubpageShell, ThemeSwitch, Icons
    lib/           adRefresh, api, format (USD/i18n formatting), i18n, privacy, topics, theme
    pages/         ChatPage, AdvertisePage, AdminPage, PrivacyPolicyPage, TermsPage, PrivacySettingsPage
    App.tsx        client routing
    main.tsx       I18nProvider + PrivacyProvider + ThemeProvider
    styles/        tokens.css (single token source), base.css, layout.css, components/*.css, pages/*.css, main.css
  server/
    config.ts      env parsing and production guardrails
    db.ts          SQLite schema + migrations
    seed.ts        English demo data with expired historical tokens
    services/      ads, campaigns, privacy/topics extraction, reporting, topics catalog, rateCard
    routes/        ads, advertise, admin, chat, privacy
    http/          rate limiter, access log
    llm/           mock provider (EN/ZH), OpenAI-compatible provider
    app.ts, index.ts
scripts/           backup-db.mjs, reset-db.mjs
qa/                e2e.mjs (Playwright end-to-end + screenshots), contrast-audit.mjs, banner-heading-audit.mjs, token-audit.mjs, capture-redesign.mjs
tests/             Vitest suites
docs/              index.html (GitHub Pages landing page), assets/, launch-post.md, screenshots/
Dockerfile, docker-compose.yml, .dockerignore, .env.example, DEPLOY.md, LICENSE
```

---

## Known limitations

- **Beta status.** `v0.3.0-beta` is an early preview; APIs, database schema, pricing, and UI may change between releases.
- **No online payments.** Advertisers submit applications; billing is tracked internally and invoiced separately. No card processor is integrated.
- **No real ad network or external demand.** All ads are direct-sold and manually reviewed; the demo seed data is fictional.
- **Legal templates only.** `/privacy` and `/terms` contain placeholders and are not legal advice.
- **Single-node SQLite.** Suitable for a single Fly.io machine or Render instance with a persistent disk; horizontal scaling would require migrating to Postgres (the schema is small and portable).
- **Demo admin token in development.** `capo-admin-2026` is shown on the login page for local demos and is rejected in production.
- **In-memory rate limits** reset on restart and are per instance.
- **Mock LLM by default.** Replies are rule-based until `LLM_PROVIDER=openai` (or another OpenAI-compatible endpoint) is configured with a key.
- **Ad personalization is best-effort.** Topic extraction runs only after an assistant reply and is skipped whenever consent is off, GPC is present, or messages hit sensitive categories.

---

## Roadmap

CodeGlow `v0.3.0-beta` is the third public demo beta (the Violet Dusk UI redesign and modular CSS architecture on top of `v0.2.0-beta`). Planned next:

- **Violet Dusk UI redesign — shipped in `v0.3.0-beta`**: violet design tokens (`tokens.css` single source), a modular CSS architecture, and every page redrawn in light/dark and EN/中文.
- **Online payments & self-serve checkout** — card billing for CPM/CPC/Flat campaigns, receipts, and budget top-ups.
- **Click-through interstitial (中间页)** — an in-app "You are leaving CodeGlow — this is an ad" page between the click and the advertiser's landing page, with a one-time redirect token.
- **Report ad & persistent dismiss** — a per-ad report entry point with an admin review queue, plus server-side dismissals that survive reloads.
- **Advertiser dashboard** — self-serve campaign status, delivery, and spend without admin help.
- **More LLM providers** — first-class adapters beyond the mock and OpenAI-compatible providers.
- **Durable multi-instance storage** — optional Postgres path alongside the single-node SQLite default.
- **Production-ready legal pages** — replace the template placeholders in `/privacy` and `/terms` and have counsel review them.

Have a different priority? Open an issue.

---

## Contributing & feedback

CodeGlow is in Beta, and feedback is the most useful contribution right now.

- **Found a bug?** Open an issue with the [bug report template](https://github.com/llinok111/codeglow/issues/new?template=bug_report.yml).
- **Have an idea?** Use the [feature request template](https://github.com/llinok111/codeglow/issues/new?template=feature_request.yml).
- **Want to advertise?** Use the [ad application template](https://github.com/llinok111/codeglow/issues/new?template=advertise.yml).
- **Sending a pull request?** Run `npm run typecheck && npm run build && npm test` first — CI runs the same three steps on Node 24. Keep changes focused, and never commit `.env` files, `data/`, or real tokens.

Please do not include secrets, tokens, `.env` contents, or private chat data in issues.

---

## Privacy & terms

- [Privacy Policy](/privacy)
- [Terms of Service](/terms)
- [Privacy settings](/privacy-settings)

Ads are separate from AI answers and never change AI responses.

---

## License

[MIT](LICENSE) © 2026 CodeGlow contributors.

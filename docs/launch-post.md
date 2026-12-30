# CodeGlow v0.1.0-beta — Launch & advertiser outreach drafts

> **Internal draft — nothing here has been posted.** Copy, edit the placeholders, and post from your own accounts when you are ready.
>
> Links to use:
> - Repository: https://github.com/llinok111/codeglow
> - Release: https://github.com/llinok111/codeglow/releases/tag/v0.1.0-beta
> - Landing page: https://llinok111.github.io/codeglow/
> - Ad application form: https://github.com/llinok111/codeglow/issues/new?template=advertise.yml
>
> Placeholders to replace before posting:
> - `advertise@codeglow.example` → your real contact email
> - `[BETA-DISCOUNT]` → e.g. "20% off the first month" or remove the line
> - `[TARGET COMMUNITY]` → the specific subreddit / Slack / Discord / newsletter you are posting to

---

## 1. X / Twitter

### Single post (under 280 characters)

> I built CodeGlow (Beta): an open-source AI coding assistant with ONE clearly labeled ad slot above the composer.
>
> Transparent by design: non-personalized by default, consent-gated personalization, no raw prompts stored.
>
> Try it locally or book the slot 👇
> https://github.com/llinok111/codeglow

### Short thread (4 posts)

**1/4**
> Launching CodeGlow v0.1.0-beta — an open-source (MIT) AI coding assistant for developers with a single, clearly labeled ad slot above the chat composer.
>
> Demo + source: https://github.com/llinok111/codeglow

**2/4**
> Why ads above the composer?
>
> • One slot, 100% share of voice — no auction, no ad network
> • Always labeled "Ad" with a "Why this ad?" panel
> • Non-personalized by default; personalization only after opt-in
> • No raw prompts stored — only allowlisted topic tags for 24h

**3/4**
> It is a complete demo end to end:
>
> • Chat workspace (mock LLM by default, bring any OpenAI-compatible key)
> • Consent banner + privacy settings (GPC honored)
> • /advertise with USD rate card + quote calculator
> • /admin with live delivery, billing math, and creative review
>
> Run it in 3 commands: npm ci && npm run build && npm start

**4/4**
> Two ways to get involved:
>
> 🧑‍💻 Try the Beta and tell me what breaks → https://github.com/llinok111/codeglow/issues
> 📣 Advertise on CodeGlow (CPM $4 / CPC $0.40 / Flat $399 per 30 days) → https://github.com/llinok111/codeglow/issues/new?template=advertise.yml
>
> Beta — APIs and data may change.

---

## 2. Reddit — r/SideProject

**Title:** I built an AI coding assistant with one clearly labeled ad slot above the composer — CodeGlow Beta

**Body:**

Hey r/SideProject,

I want to share CodeGlow, a public Beta of an AI coding assistant that experiments with a different ad model for developer tools: instead of an ad network or a feed full of sponsored cards, there is **one clearly labeled "Ad" card above the chat composer**, sold directly to a single advertiser at a time.

**What it does**
- English-first AI chat workspace with Markdown and copyable code blocks (mock LLM by default so it runs with zero API keys; any OpenAI-compatible provider can be plugged in).
- A single composer-top ad slot: "Ad" badge, advertiser name, "Why this ad?" explanation, close button, frequency caps, and a house-ad fallback.
- Consent-gated personalization: no paid ads before you choose; "Reject non-essential" stays non-personalized; Global Privacy Control is honored; personalization uses at most 5 allowlisted topic tags from 26 developer topics for 24 hours — never raw prompts, and 13 sensitive categories wipe all tags.
- A direct-sold ad server and admin console with a USD rate card, live quote calculator, manual creative review, and billing math (CPM / CPC / Flat).

**Try it locally (Node.js 24+)**
```bash
npm ci
npm run build
npm start
# http://127.0.0.1:8787
```
The admin console is at `/admin` with the local demo token `capo-admin-2026` (local demos only — production refuses to start with the default token).

**Why I'm posting**
It is a Beta — there is no online payment yet, the seed advertisers are fictional, and I'm looking for two kinds of feedback:
1. Developers: does the ad slot feel honest and unobtrusive? What breaks?
2. Advertisers / indie founders: would you pay for the single composer-top slot? Rate card is CPM $4.00, CPC $0.40, or Flat $399 per 30 days (Beta discount: [BETA-DISCOUNT]).

Repo: https://github.com/llinok111/codeglow
Landing page: https://llinok111.github.io/codeglow/
Ad applications: https://github.com/llinok111/codeglow/issues/new?template=advertise.yml

Happy to answer anything about the consent flow, the ad serving logic, or the billing implementation. Thanks!

---

## 3. Hacker News — Show HN

**Title:** Show HN: CodeGlow – AI coding assistant with a clearly labeled ad above the composer

**Body:**

Hi HN,

CodeGlow is a public Beta of an AI coding assistant with a deliberately narrow advertising model: one clearly labeled "Ad" card between the conversation and the composer, sold directly to a single advertiser (100% share of voice), with no third-party ad network, no tracking pixels, and no third-party cookies.

A few implementation details that might be interesting:
- **Consent before ads.** Before the user makes a choice, only a house ad or nothing is served. The banner has three equal-weight buttons (Accept all / Reject non-essential / Customize); personalization is off by default. Global Privacy Control forces non-personalized ads.
- **No raw prompts for ads.** With opt-in, up to 3 recent user messages are sent to the server to extract at most 5 topic tags from a 26-topic allowlist. Only the tags and a 24-hour expiry are stored; any of 13 sensitive categories discards all tags. Ads and topics never enter the LLM context.
- **Direct-sold ad server.** USD rate card (CPM $4.00, CPC $0.40, Flat $399 / 30 days), live quotes, manual creative review, frequency capping, idempotent impression/click tracking, and billing integrity checks so paused or rejected campaigns are never billed.
- **Stack:** React 19 + Vite, Express 5, `node:sqlite`, one process, no external services. Mock LLM by default; any OpenAI-compatible endpoint can be configured.

Run it locally (Node 24+):
```
npm ci
npm run build
npm start
```

Repo: https://github.com/llinok111/codeglow
Landing page: https://llinok111.github.io/codeglow/
Release notes: https://github.com/llinok111/codeglow/releases/tag/v0.1.0-beta

Known limitations: no online payments yet (manual invoice), legal pages are templates, mock LLM by default, single-node SQLite, and a click-through interstitial plus ad reporting are on the roadmap.

I'd appreciate feedback on the ad UX and privacy model, and I'm open to ad applications from developer-tool companies (Beta discount: [BETA-DISCOUNT]).

---

## 4. IndieHackers

**Title:** I'm testing a 100% share-of-voice ad slot above the composer in my AI coding assistant (Beta)

**Body:**

Hi IndieHackers,

I've been building CodeGlow, an AI coding assistant for developers, and I'm trying a small experiment on the business side: a single, clearly labeled ad slot directly above the chat composer, sold directly to one advertiser at a time.

The product itself is a working demo end to end:
- AI chat workspace (English-first, EN/中文 switch, light/dark theme)
- One ad slot with an "Ad" badge, "Why this ad?" panel, close button, and frequency caps
- Consent banner and privacy settings: non-personalized by default, opt-in topic targeting, GPC support, no raw prompts stored
- `/advertise` with a USD rate card and live quote calculator
- `/admin` with delivery KPIs, billing, and creative review

Rate card (USD):
- CPM $4.00 per 1,000 impressions (min $40)
- CPC $0.40 per click (min $25)
- Flat $399 per 30 days (prorated per day)

Right now it's a public Beta: no online payments (manual invoice), fictional seed advertisers, and the app runs locally with `npm ci && npm run build && npm start`.

I'm looking for:
1. Developers who want to try it and report bugs or UX issues.
2. Indie founders / developer-tool makers who'd want their product in that slot. Beta pricing: [BETA-DISCOUNT].

Repo: https://github.com/llinok111/codeglow
Landing page: https://llinok111.github.io/codeglow/
Apply for the slot: https://github.com/llinok111/codeglow/issues/new?template=advertise.yml

Would love feedback on whether this feels like a fair trade for developers — and whether the pricing makes sense for a small developer audience.

---

## 5. Advertiser outreach — short blurbs

### English (DM / LinkedIn / newsletter / email)

**Subject:** Put your developer product above the chat composer on CodeGlow (Beta)

Hi [Name],

I'm building CodeGlow, an AI coding assistant for developers, and I'm opening a single ad slot directly above the chat composer to a small number of launch sponsors.

**Why it's different**
- **Single slot, 100% share of voice** — no auction, no ad network, one clearly labeled "Ad" card per page view.
- **Developer-friendly by design** — non-personalized by default, personalization only for users who opt in, no raw prompts stored, GPC honored, and ads never enter the AI's answers.
- **Transparent reporting** — real-time impressions, clicks, CTR, and spend in the admin console.

**Rate card (USD)**
- CPM $4.00 per 1,000 impressions (min $40)
- CPC $0.40 per click (min $25)
- Flat $399 per 30 days (prorated per day)

**Beta offer:** [BETA-DISCOUNT].

CodeGlow is a public Beta: applications are reviewed manually, there is no online payment yet, and billing is invoiced separately after we confirm the schedule.

To apply, fill in the short form: https://github.com/llinok111/codeglow/issues/new?template=advertise.yml
Or reply to this email: advertise@codeglow.example

Repo & demo: https://github.com/llinok111/codeglow · https://llinok111.github.io/codeglow/

Thanks,
[Your name]

### 中文（微信 / 即刻 / 邮件 / 社群）

**标题：CodeGlow Beta 广告位招商 —— 把开发者产品放在 AI 编程助手输入框上方**

你好，

我在做一个面向开发者的 AI 编程助手 CodeGlow（公开 Beta），现在开放**聊天输入框上方唯一广告位**的早期合作名额。

**版位特点**
- **单广告位，100% 独家声量**：不接广告联盟、不做竞价，每次页面浏览只展示一张清晰标注 “Ad” 的卡片。
- **对开发者友好**：默认非个性化；主题定向只对主动同意个性化的用户生效；不保存聊天原文；支持 GPC；广告绝不进入 AI 回答。
- **数据透明**：管理后台实时查看曝光、点击、CTR 与消耗；素材人工审核后上线。

**价目（USD）**
- CPM $4.00 / 千次曝光（最低 $40）
- CPC $0.40 / 点击（最低 $25）
- Flat $399 / 30 天（按天折算）

**Beta 阶段优惠：** [BETA-DISCOUNT]

当前为公开 Beta：申请后人工审核，暂不支持在线支付，确认排期后另行开票结算。

申请方式：填写简短表单 https://github.com/llinok111/codeglow/issues/new?template=advertise.yml
或直接邮件联系：advertise@codeglow.example

项目地址：https://github.com/llinok111/codeglow
落地页：https://llinok111.github.io/codeglow/

谢谢！
[你的名字]

---

## 6. Posting checklist

- [ ] Replace `advertise@codeglow.example` with a real inbox you monitor (README, landing page, issue template are already consistent — update them together).
- [ ] Decide the Beta discount (or remove `[BETA-DISCOUNT]`).
- [ ] Post from your own account; do not automate cross-posting.
- [ ] Reply to every issue and ad application within one business day during launch week.
- [ ] Keep the Beta disclaimer visible: no online payment, fictional demo data, APIs may change.
- [ ] Do not claim customer traction or revenue that does not exist yet.

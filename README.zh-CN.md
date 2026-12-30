# CodeGlow 码光 · AI 编程助手（海外版）

> **Beta — 早期预览版，API 与数据可能变化。** 当前版本 `v0.3.0-beta` 是第三个公开演示 Beta：全新「紫霞（Violet Dusk）」UI 重设计 —— 紫罗兰设计系统、以 `tokens.css` 为单一来源的模块化 CSS 架构、全部页面浅/深色与 EN/中文重绘，后端与 API 零改动。欢迎本地运行试用并在 Issues 反馈问题。  
> 落地页：<https://llinok111.github.io/codeglow/> · 仓库：<https://github.com/llinok111/codeglow> · 发布说明：[v0.3.0-beta](https://github.com/llinok111/codeglow/releases/tag/v0.3.0-beta)

CodeGlow 是面向开发者的英文优先 AI 编程助手：在聊天输入框上方提供**清晰标识的广告位**，内置**自建直客广告服务器**、**同意式个性化广告**，以及实时**管理后台**（订单审核、投放/计费/个性化统计）。

- 界面默认**英文**，一键切换**中文**（`localStorage` 持久化）。
- 全站使用 **USD 美元**计价与展示。
- 法律页面：`/privacy`（隐私政策）、`/terms`（服务条款）、`/privacy-settings`（隐私设置，亦支持 `/settings/privacy` 与 `/privacy#settings`）。
- 不接入第三方广告网络、不使用第三方 Cookie/追踪像素、不集成在线支付。
- **演示管理员令牌：** `capo-admin-2026` 仅用于本地演示；`NODE_ENV=production` 下使用默认令牌会拒绝启动，部署前务必设置强随机 `ADMIN_TOKEN`。

> 法律声明：`/privacy` 与 `/terms` 为英文模板草稿，含 `[Company Name]`、`[Contact Email]`、`[Company Address]`、`[Jurisdiction]` 等占位符，不构成法律意见。上线前请替换占位符并由专业律师审阅。

英文完整文档见 [README.md](README.md)，部署说明见 [DEPLOY.md](DEPLOY.md)，Beta 发布贴与广告主招商文案草稿见 [docs/launch-post.md](docs/launch-post.md)。

---

## v0.3.0-beta 更新

- **紫霞（Violet Dusk）主题**：主色紫罗兰 `#7C3AED`（深色 `#A78BFA`），暖紫中性表面；琥珀色只留给广告披露（Ad 徽标、广告卡与合规说明）；蓝色/靛蓝从设计 token 中移除。
- **工程化 CSS 架构**：`src/client/styles/tokens.css` 为设计 token 单一来源；原单文件样式拆分为 29 个文件（tokens、base、layout、22 个组件、5 个页面、`main.css`），BEM 命名；新增 `qa/token-audit.mjs` 强制 token 契约（0 违规）。
- **全页面重绘**：聊天工作台、广告卡、同意横幅、隐私设置、隐私政策、服务条款、404、`/advertise`、`/admin` 的浅/深色与 EN/中文界面，合规红线与 `data-testid` 全部保留，后端零改动。
- **测试**：Vitest 13 个文件 / 154 个用例，浏览器端到端 QA 303 条断言，对比度审计 0 违规，同意横幅与标题审计 273/273。

上一版本 **v0.2.0-beta**：16 项功能缺陷修复 + UI 配色/细节优化。

---

## 主要功能

### AI 编程助手
- 多轮对话工作台，会话历史保存在浏览器 `localStorage`。
- 默认使用零成本 Mock 模型（`LLM_PROVIDER=mock`，无需 API Key），支持英文/中文回复；可切换任意 OpenAI 兼容接口（`LLM_PROVIDER=openai`）。
- Markdown 渲染、带语言标签的代码块与一键复制。
- 严格隔离：广告文案与主题标签**绝不进入** LLM 上下文，广告绝不改变 AI 回答。

### 输入框上方广告位
- 固定广告位 `chat_top_banner`，位于对话区与输入框之间。
- 每张广告卡片展示 **"Ad"** 徽标、广告主名称、"Why this ad?" 说明与关闭按钮（本标签页会话内隐藏）。
- 全站固定声明：*"Ads are separate from AI answers and never change AI responses."*（广告与 AI 回答相互独立，绝不会改变 AI 的回答。）
- 曝光在可见 ≥1 秒且 ≥50% 露出后上报一次；点击经带签名、会过期的令牌跳转并计费。
- 支持会话频控、最小展示间隔、加权轮播，以及无可用付费广告时的 House Ad（CodeGlow 自有推广）兜底，House Ad 永不计费。

### 同意式个性化广告（仅主动同意后启用）
- **未做出选择前**：不投放任何付费广告，仅展示 house ad 或留白（`reason: "consent_required"`）；不设置广告 Cookie（随机广告会话 ID 仅存于 `sessionStorage`）。
- **首次访问同意横幅**：三个同尺寸、同权重的按钮 —— **Accept all / Reject non-essential / Customize**；无预勾选、无"继续即同意"；Customize 中的个性化开关默认关闭。
- **拒绝非必要**：仅投放非个性化广告（广告位、语言、设备类型、频次控制），不提取主题。
- **接受全部 / 自定义开启个性化**：每次助手回复后，浏览器把最近至多 3 条用户消息（每条截断 500 字符，请求上限 8 KB，30 次/分钟限流）发送到 `POST /api/ads/context`。服务端：
  - 仅从 **26 个白名单主题**中提取至多 **5 个标签**（如 `databases`、`frontend`、`backend`、`api`、`devops`、`ai-ml`）；
  - 一旦命中 **13 类敏感黑名单**（健康、宗教、政治、性取向、种族/民族、工会身份、基因/生物特征、经济困难、未成年人、赌博、烟酒药物、犯罪/法律、其他敏感）则丢弃全部主题，且**不保存任何命中词**；
  - 只保存 `session_id`、`topics_json`、`expires_at`（24 小时 TTL）与 `updated_at`，绝不保存原文、不写日志；
  - 敏感命中后在 24 小时内保持粘性抑制（空主题占位）。
- **匹配**：仅当用户已同意、未触发 GPC 且活动主题与标签有交集时才投放主题定向广告，返回 `personalized: true`、`matched_topics` 与 `why`（如 `Matched topic: Databases`）；否则按非个性化投放。
- **撤回同意 ≤2 次点击**：隐私设置开关或"Do Not Sell or Share My Personal Information"会关闭个性化并立即删除已存主题标签。
- **删除我的广告数据**：删除当前会话的同意记录与已存主题标签。
- **Global Privacy Control**：`Sec-GPC: 1` 或 `navigator.globalPrivacyControl === true` 时强制非个性化、禁用开关并隐藏横幅。

### 直客广告（USD 价目）
| 计费方式 | 单价 | 最低预算 | 说明 |
| --- | --- | --- | --- |
| CPM | **$4.00** / 千次曝光 | **$40.00** | 按曝光比例扣费（每次 $0.004） |
| CPC | **$0.40** / 点击 | **$25.00** | 按有效去重点击扣费 |
| Flat | **$399.00** / 30 天 | **$399.00** | 不足 30 天按天折算并向上取整到美元（如 14 天 = $187.00） |

- 广告主在 `/advertise` 查看价目、实时报价、选择至多 5 个主题定向（共 26 个可选）并提交申请。
- 申请初始为 `pending_review`，经管理员审核通过（可同时激活）后才开始投放。
- 计费完整性：仅对"投放中、在排期内、预算未耗尽、素材已通过"的活动计费；重复/无效事件记录为 `cost = 0` 并标注 `non_billable_reason`；过期令牌返回 `410 TOKEN_EXPIRED`，不可投放活动返回 `410 CAMPAIGN_INACTIVE` 且不跳转。
- 种子/历史演示数据的令牌为随机生成且已过期，不可重放。

### 管理后台（`/admin`）
- 令牌登录（`ADMIN_TOKEN`）；**生产模式使用默认令牌会拒绝启动**。
- 核心指标：付费曝光、点击、CTR、填充率、预估收入（消耗 + 包期合同）、待审核数量。
- 投放漏斗、**个性化投放卡片**（个性化 vs 非个性化曝光及占比，`kpi-personalized` / `kpi-non-personalized`）、House Ad 预览、活动筛选/搜索、主题定向展示与审核弹窗（通过并激活 / 仅通过 / 驳回必填原因）。
- 全部金额以 USD 展示。

### 国际化与体验
- 默认英文，聊天页、广告合作页、管理后台登录/顶栏、法律页均提供 EN / 中文切换。
- 数字/日期本地化，金额统一 USD；桌面、平板（768 px）与移动端（390 px）响应式，无横向溢出。
- **紫霞（Violet Dusk）设计系统**：`src/client/styles/tokens.css` 为设计 token 单一来源，由模块化组件/页面样式（BEM 命名）统一引用；浅/深色共用同一紫罗兰主色（`#7C3AED` / `#A78BFA`），琥珀色仅用于广告披露。
- 浅色 / 深色 / 跟随系统主题切换：聊天侧栏与隐私设置「外观」卡片均可切换，偏好存于 `cg_theme_v1`，首屏渲染前生效、无闪烁。
- 消息操作（复制、重新生成最后一条回复）、代码块一键复制与轻量语法高亮、桌面侧栏可折叠、移动端历史抽屉（焦点圈定 + ESC 关闭）。
- 紧凑的输入框上方广告卡（桌面 84–94 px、移动 88–96 px），桌面端 "Why this ad?" 为浮层、移动端内联展开；骨架屏与加载后卡片等高。
- 首次访问同意横幅在聊天壳底部预留自身高度（不遮挡输入框、广告卡与侧栏底部），说明文案 ≤ 60 词；移动端广告短说明使用紧凑文案，375 px 下不出现省略号截断。
- 广告底部文字与 "Why this ad?" 文本在付费与 house 卡片上均满足 WCAG AA 对比度 ≥ 4.5:1；Why/语言/主题控件命中区桌面 ≥ 32 px、移动 ≥ 40–44 px；每页恰好 1 个 h1（对话态为屏幕阅读器会话标题）；焦点可见轮廓、`role="switch"` 开关、`prefers-reduced-motion` 支持。

---

## 架构

```mermaid
flowchart LR
  subgraph Browser["浏览器（React SPA）"]
    Chat["聊天工作台 /"]
    AdSlot["输入框上方广告位"]
    Consent["同意横幅 + 隐私设置"]
    Adv["广告合作 /advertise"]
    Admin["管理后台 /admin"]
    Legal["隐私政策 / 服务条款 / 隐私设置"]
  end

  subgraph Server["Express 服务（Node 24）"]
    API["REST API /api/*"]
    RL["限流 + 安全头 + JSON 访问日志"]
    AdsSvc["投放与计费服务"]
    PrivSvc["同意与主题提取服务"]
    LLM["LLM 适配层（mock | OpenAI 兼容）"]
    DB[("SQLite（node:sqlite）")]
  end

  Chat -->|POST /api/chat| API
  AdSlot -->|GET /api/ads/serve| API
  AdSlot -->|曝光 / 点击上报| API
  Chat -->|仅在主动同意后 POST /api/ads/context| API
  Consent -->|GET/POST /api/privacy/consent, DELETE /api/privacy/data| API
  Adv -->|rate-card, topics, quote, applications| API
  Admin -->|login, overview, review, activate, pause| API
  API --> RL --> AdsSvc & PrivSvc & LLM
  AdsSvc --> DB
  PrivSvc --> DB
  LLM -.->|配置后调用 OpenAI 兼容接口| Provider["外部模型服务"]
```

---

## 快速开始

环境要求：**Node.js ≥ 24** 与 npm。

```bash
npm ci
npm run build
npm start
# → 服务监听 http://127.0.0.1:8787
```

开发模式（热更新）：

```bash
npm run dev
# API 服务 http://127.0.0.1:8787，Vite 开发服务 http://localhost:5173
```

页面路由：

| 路由 | 说明 |
| --- | --- |
| `/` | 聊天工作台（输入框上方广告位，首次访问显示同意横幅） |
| `/advertise` | 价目、报价计算器、主题定向与广告申请 |
| `/admin` | 广告管理后台（开发环境演示令牌 `capo-admin-2026`） |
| `/privacy` | 隐私政策（英文模板） |
| `/terms` | 服务条款（英文模板） |
| `/privacy-settings` | 同意状态、个性化开关、GPC 状态、已存主题标签、删除广告数据 |

其他脚本：

```bash
npm test            # 全量 Vitest 测试
npm run typecheck   # 客户端 + 服务端类型检查
npm run reset-db    # 删除并重新生成演示数据库
npm run backup      # 使用 VACUUM INTO 生成一致性备份并校验 integrity_check
```

---

## 环境变量（摘要）

完整说明见 [.env.example](.env.example) 与 [DEPLOY.md](DEPLOY.md)。

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `NODE_ENV` | `development` | `production` 下拒绝默认 `ADMIN_TOKEN` 并开启访问日志 |
| `PORT` / `HOST` | `8787` / `127.0.0.1` | 监听端口与地址（容器内使用 `0.0.0.0`） |
| `ADMIN_TOKEN` | `capo-admin-2026`（仅开发） | 管理后台令牌，生产必须更换 |
| `DATA_DIR` / `DATABASE_PATH` | `./data` / `<DATA_DIR>/adserver.db` | SQLite 存储位置 |
| `TRUST_PROXY` | `false` | 反向代理下设为 `1` / `true` 以识别客户端 IP 与 HTTPS |
| `RATE_LIMIT_*` | 见 `.env.example` | 按 IP + 路由分桶限流 |
| `AD_FREQ_CAP_PER_SESSION` / `AD_MIN_INTERVAL_SECONDS` / `AD_TOKEN_TTL_MINUTES` | `3` / `15` / `30` | 频控与令牌有效期 |
| `ACCESS_LOG` | `true` | 结构化 JSON 访问日志（不含 query、body、令牌、会话、内容） |
| `LLM_PROVIDER` | `mock` | `mock` 或 `openai` |
| `OPENAI_API_KEY` / `OPENAI_BASE_URL` / `OPENAI_MODEL` / `OPENAI_TIMEOUT_MS` | — / `https://api.openai.com/v1` / `gpt-4o-mini` / `30000` | OpenAI 兼容模型配置 |

---

## 测试与部署

- `npm test`：覆盖投放规则、追踪与计费完整性（含暂停/驳回/耗尽后不计费）、USD 报价与主题校验、管理审核流程、聊天与 prompt 隔离、同意/GPC/撤回/删除、13 类敏感主题、26 主题提取、个性化投放与统计、生产加固、部署文件与备份恢复。
- 浏览器检查（可选，需本机 Chromium/Edge 且先 `npm run build`）：`node qa/e2e.mjs`（端到端流程 + 截图，自起 8792 端口服务，并在 8797 端口以默认频控配置复验同意后广告刷新链路，另含聊天重试/长对话、语言切换、同意保存失败、多标签同步、旧同意版本、时区偏移与后台重新审核的回归阶段；截图默认写入 `renders/e2e/`，可用 `E2E_ART_DIR` 覆盖）、`node qa/contrast-audit.mjs`（浅/深两套主题的 WCAG 对比度审计，默认输出 `renders/contrast-audit/`）、`node qa/banner-heading-audit.mjs`（同意横幅几何、标题层级与默认配置链路，默认输出 `renders/banner-audit/`）、`node qa/token-audit.mjs`（`src/client/styles/` 设计 token 契约审计，默认输出 `renders/token-audit/`）、`node qa/capture-redesign.mjs`（可选的前后对比截图矩阵，设置 `OLD_STATIC_DIR` 指向旧版构建，默认输出 `renders/redesign/`）。
- 单测补充：`tests/serving-timing.test.ts`（默认频控下的 `next_eligible_at` / `retry_after_ms` 时序提示与主题优先投放）、`tests/ad-refresh.test.ts`（前端刷新合并/冷却等待/缓存复用逻辑）、`tests/client-chat.test.ts`（长对话载荷裁剪、重试历史、码点截断、多标签会话合并/删除）、`tests/timezone-schedule.test.ts`（时区偏移排期与“今天”边界）、`tests/flat-budget.test.ts`（Flat 空预算报价与提交）、`tests/consent-version.test.ts`（旧同意版本重新弹横幅）。
- 部署：参见 [DEPLOY.md](DEPLOY.md)（Docker、Docker Compose、Fly.io Free、Render、VPS、生产检查清单、备份与凭据交接）。

---

## 在 CodeGlow 投放广告

把你的开发者产品直接展示在聊天输入框上方，触达正在写代码的开发者。

### 版位说明

| 项目 | 说明 |
| --- | --- |
| **版位** | `chat_top_banner` —— 紧贴聊天输入框上方、位于对话区与输入框之间 |
| **独占性** | 单广告位，**100% 独家声量（share of voice）**；每次页面浏览最多 1 条付费广告，未成交时由 house ad 兜底 |
| **标识** | 始终以清晰的 **"Ad"** 卡片展示，含广告主名称、"Why this ad?" 说明与关闭按钮 |
| **个性化** | **默认非个性化**；主题定向（26 个开发者主题中最多选 5 个）仅对主动同意个性化的用户生效，GPC 始终强制非个性化 |
| **频控** | 每会话最多 3 条付费广告，最短间隔 15 秒（均可配置） |
| **审核** | 每条素材均人工审核后上线 |
| **数据** | 管理后台实时查看曝光、点击、CTR 与消耗；曝光需可见 ≥1 秒且 ≥50% 露出才计一次 |

### 价目表（USD）

| 计费方式 | 单价 | 最低预算 | 说明 |
| --- | --- | --- | --- |
| CPM | **$4.00** / 千次曝光 | **$40.00** | 按曝光比例扣费（每次 $0.004） |
| CPC | **$0.40** / 点击 | **$25.00** | 按有效去重点击扣费 |
| Flat | **$399.00** / 30 天 | **$399.00** | 不足 30 天按天折算并向上取整到美元（14 天 = $187.00） |

预估按 1.5% 基准 CTR 计算，实际效果因素材与受众而异；`/advertise` 页面内置实时报价计算器。

### 如何申请

1. **提交广告申请 Issue**：使用 [Advertise on CodeGlow 模板](https://github.com/llinok111/codeglow/issues/new?template=advertise.yml)，填写公司/产品、网址、联系邮箱、计费方式、预算、排期、可选主题（最多 5 个）与广告文案（标题 2–40 字符、描述 6–120 字符、CTA 2–12 字符、落地页 URL）。
2. **或发送邮件**至 `advertise@codeglow.example` *（占位邮箱 —— 正式接单前请替换为维护者的真实联系邮箱）*。
3. 人工审核素材、确认排期与开票信息后，在 `/admin` 激活活动即可开始投放。

> **Beta 说明：** 当前为演示 Beta，**不集成在线支付** —— 提交申请免费，人工确认订单后另行开票结算。种子数据中的广告主与活动均为虚构演示内容。

---

## 已知限制

- 当前为 `v0.3.0-beta` 早期预览版，API、数据库结构、价格与 UI 可能随版本变化。
- 未集成在线支付：申请通过后由线下/人工开票结算。
- 不接入真实广告网络；演示数据为虚构内容。
- `/privacy` 与 `/terms` 为英文模板，占位符需替换并经律师审阅。
- 单机 SQLite，适合单实例 + 持久化磁盘；多实例需迁移到 Postgres。
- 开发环境演示令牌 `capo-admin-2026` 在生产会被拒绝启动。
- 默认使用规则 Mock 模型；接入真实模型需配置 `LLM_PROVIDER=openai` 与 API Key。
- 主题个性化在助手回复后尽力而为；未同意、GPC 或敏感话题时自动跳过。

---

## 路线图（Beta 之后）

CodeGlow `v0.3.0-beta` 是第三个公开演示 Beta（在 `v0.2.0-beta` 基础上完成紫霞 Violet Dusk UI 重设计与模块化 CSS 架构）。后续计划：

- **紫霞（Violet Dusk）UI 重设计 —— 已在 `v0.3.0-beta` 上线**：紫罗兰设计 token（`tokens.css` 单一来源）、模块化 CSS 架构，全部页面浅/深色与 EN/中文重绘。
- **在线支付与自助结账**：CPM / CPC / Flat 活动支持卡片支付、收据与预算充值。
- **点击中间页**：点击广告后先展示站内 "You are leaving CodeGlow — this is an ad" 中间页，再以一次性令牌跳转落地页。
- **举报与持久关闭**：广告举报入口 + 后台处理队列；服务端记录关闭状态，刷新后仍然生效。
- **广告主自助看板**：无需管理员协助即可查看活动状态、投放与消耗。
- **更多模型适配**：除 mock 与 OpenAI 兼容接口外的一等适配器。
- **多实例持久化**：在单机 SQLite 之外提供可选 Postgres 方案。
- **可上线的法律页面**：替换 `/privacy` 与 `/terms` 模板占位符并经律师审阅。

---

## 贡献与反馈

- **发现 Bug**：使用 [Bug report 模板](https://github.com/llinok111/codeglow/issues/new?template=bug_report.yml) 提交 Issue。
- **功能建议**：使用 [Feature request 模板](https://github.com/llinok111/codeglow/issues/new?template=feature_request.yml)。
- **广告合作**：使用 [Advertise on CodeGlow 模板](https://github.com/llinok111/codeglow/issues/new?template=advertise.yml)。
- **提交 PR**：请先运行 `npm run typecheck && npm run build && npm test`（CI 在 Node 24 上执行同样三步）；切勿提交 `.env`、`data/` 或真实令牌。

---

## 隐私与条款

- [隐私政策](/privacy)
- [服务条款](/terms)
- [隐私设置](/privacy-settings)

广告与 AI 回答相互独立，绝不会改变 AI 的回答。

---

## 许可证

[MIT](LICENSE) © 2026 CodeGlow contributors。

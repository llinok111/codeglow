# Deploying CodeGlow (Overseas Edition)

This guide covers running CodeGlow in production with Docker, Docker Compose, **Fly.io** (recommended free-tier option), **Render**, or a plain **VPS**. It also lists the production checklist, backup/restore procedure, and the credentials to hand off.

> The app is a single Node.js 24 process with a local SQLite database (`node:sqlite`). Any platform that can run one container with a persistent disk/volume works. No external database, Redis, or ad network is required.

---

## 1. Production requirements

| Requirement | Notes |
| --- | --- |
| Node.js ≥ 24 | Container images use `node:24-alpine`. |
| Persistent disk / volume | Mount at `/app/data` (SQLite database). ~1 GB is plenty. |
| `ADMIN_TOKEN` | Long random secret, e.g. `openssl rand -hex 24`. The server **refuses to start** in production with the default token. |
| HTTPS | Terminate TLS at the platform/proxy and set `TRUST_PROXY=1` (or `true`) so HSTS and client IPs are detected. |
| `HOST=0.0.0.0` | Required inside containers; keep `127.0.0.1` for local/non-container runs. |

Optional:
- `LLM_PROVIDER=openai` + `OPENAI_API_KEY` (any OpenAI-compatible API) for real AI replies; default `mock` is free and keyless.
- Rate-limit and frequency-cap overrides (see `.env.example`).

---

## 2. Docker

The repository ships a multi-stage `Dockerfile`:

- Build stage: `npm ci`, `npm run build`, `npm prune --omit=dev`.
- Runtime stage: `node:24-alpine`, non-root `node` user, `NODE_ENV=production`, `HOST=0.0.0.0`, `PORT=8787`, `DATABASE_PATH=/app/data/adserver.db`.
- `HEALTHCHECK` calls `GET /api/health` every 30 s.
- `VOLUME ["/app/data"]` persists the SQLite database.

```bash
# Build the image
docker build -t codeglow-adcoder:latest .

# Run it
docker run -d --name codeglow \
  -p 127.0.0.1:8787:8787 \
  -e ADMIN_TOKEN="$(openssl rand -hex 24)" \
  -e TRUST_PROXY=1 \
  -v codeglow_data:/app/data \
  --restart unless-stopped \
  codeglow-adcoder:latest

curl -fsS http://127.0.0.1:8787/api/health
```

`.dockerignore` excludes `node_modules`, `dist`, `data`, `.env`, backups, tests, and docs so the image stays small and never contains local secrets or databases.

---

## 3. Docker Compose

`docker-compose.yml` defines the `codeglow` service, two named volumes (`codeglow_data`, `codeglow_backups`), a required `ADMIN_TOKEN`, and a healthcheck.

```bash
cp .env.example .env
# Edit .env: set a strong ADMIN_TOKEN (required), NODE_ENV=production is set by compose,
# optionally set LLM_PROVIDER / OPENAI_API_KEY and TRUST_PROXY=1 behind a reverse proxy.

docker compose up -d --build
docker compose ps
docker compose logs -f codeglow
curl -fsS http://127.0.0.1:8787/api/health
```

Notes:
- Compose binds `127.0.0.1:8787` by default (`BIND_ADDR`/`PORT` can be overridden). Put Nginx/Caddy or a cloud load balancer in front for public HTTPS.
- `ADMIN_TOKEN` is required by compose (`${ADMIN_TOKEN:?...}`) and never baked into the image.
- The container runs as the non-root `node` user; `/app/data` and `/app/backups` are owned by `node`.

---

## 4. Fly.io (recommended free-tier option)

Fly.io's Free plan includes a small shared machine and volume allowance, which fits this single-process SQLite app.

1. Install `flyctl` and sign in: `fly auth login`.
2. From the repository root:

   ```bash
   fly launch --no-deploy
   ```

   Choose a unique app name, a region close to your users, and **do not** add a Postgres database.
3. Create a persistent volume in the same region:

   ```bash
   fly volumes create codeglow_data --size 1 --region <your-region>
   ```

4. Edit the generated `fly.toml` so the app matches the container contract:

   ```toml
   [env]
     NODE_ENV = "production"
     HOST = "0.0.0.0"
     PORT = "8787"
     DATABASE_PATH = "/app/data/adserver.db"
     TRUST_PROXY = "1"
     ACCESS_LOG = "true"
     LLM_PROVIDER = "mock"

   [mounts]
     source = "codeglow_data"
     destination = "/app/data"

   [[services]]
     internal_port = 8787
     protocol = "tcp"
     force_https = true

     [[services.http_checks]]
       interval = "30s"
       timeout = "5s"
       grace_period = "10s"
       method = "GET"
       path = "/api/health"
   ```

5. Set the admin secret (never commit it):

   ```bash
   fly secrets set ADMIN_TOKEN="$(openssl rand -hex 24)"
   # Optional real LLM:
   # fly secrets set LLM_PROVIDER=openai OPENAI_API_KEY=sk-...
   ```

6. Deploy and verify:

   ```bash
   fly deploy
   fly status
   curl -fsS https://<your-app>.fly.dev/api/health
   ```

7. Scale to one machine (`fly scale count 1`) — SQLite must not be shared across multiple machines. Set the machine to auto-stop/auto-start if you want to stay inside the free allowance; the volume persists.

Keep the generated `ADMIN_TOKEN` in a password manager; the login page shows the demo token hint only, and production rejects the default token.

---

## 5. Render

### Option A — Render Web Service + persistent disk (single instance)
1. Push the repository to GitHub/GitLab and create a new **Web Service** on Render.
2. Runtime: **Docker** (uses the repository `Dockerfile`) or Node:
   - Build command: `npm ci && npm run build`
   - Start command: `npm start`
   - Health check path: `/api/health`
3. Environment variables:
   - `NODE_ENV=production`
   - `ADMIN_TOKEN=<strong random secret>`
   - `HOST=0.0.0.0`
   - `PORT=8787` (Render also injects `PORT`; the app reads it automatically)
   - `DATABASE_PATH=/var/data/adserver.db`
   - `TRUST_PROXY=1`
   - `LLM_PROVIDER=mock` (or `openai` + `OPENAI_API_KEY`)
4. Add a **Persistent Disk** mounted at `/var/data` (1 GB is enough), then deploy.
5. Verify `https://<service>.onrender.com/api/health` and sign in at `/admin` with your `ADMIN_TOKEN`.

> Render's free web services do not include a persistent disk. For a zero-cost demo, use the Free web service without a disk (data resets on deploy/sleep) or plan to migrate to Postgres/Neon when you need durability or multiple instances. For a durable single instance, use Fly.io or a small VPS.

### Option B — Render Free + Neon Postgres (future multi-instance path)
The current release stores data in SQLite only. If you need horizontal scaling or durable storage on a free-only stack, migrate the nine tables in `src/server/db.ts` to Neon Postgres and point the data layer at `DATABASE_URL`. This is not implemented in this release; keep SQLite on a single instance until then.

---

## 6. VPS (Ubuntu 22.04/24.04 + Node 24 + systemd + Nginx/Caddy)

```bash
# 1. Install Node 24 and build tools
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt-get install -y nodejs nginx

# 2. Create a dedicated user and app directory
sudo useradd --system --create-home --shell /usr/sbin/nologin codeglow
sudo mkdir -p /opt/codeglow /var/lib/codeglow
sudo chown -R codeglow:codeglow /opt/codeglow /var/lib/codeglow

# 3. Copy the repository and build
sudo -u codeglow git clone <your-repo> /opt/codeglow/app   # or rsync the project files
cd /opt/codeglow/app
sudo -u codeglow npm ci
sudo -u codeglow npm run build
```

Create `/etc/codeglow.env` (mode `600`, owned by root):

```bash
NODE_ENV=production
HOST=127.0.0.1
PORT=8787
ADMIN_TOKEN=<paste output of `openssl rand -hex 24`>
DATABASE_PATH=/var/lib/codeglow/adserver.db
TRUST_PROXY=1
ACCESS_LOG=true
LLM_PROVIDER=mock
```

Create `/etc/systemd/system/codeglow.service`:

```ini
[Unit]
Description=CodeGlow AI coding assistant + ad server
After=network.target

[Service]
Type=simple
User=codeglow
WorkingDirectory=/opt/codeglow/app
EnvironmentFile=/etc/codeglow.env
ExecStart=/usr/bin/node dist/server/index.js
Restart=on-failure
RestartSec=3
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=/var/lib/codeglow

[Install]
WantedBy=multi-user.target
```

Enable and start:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now codeglow
sudo systemctl status codeglow
curl -fsS http://127.0.0.1:8787/api/health
```

Put Nginx or Caddy in front for HTTPS and proxy to `127.0.0.1:8787`, for example with Caddy:

```caddyfile
codeglow.example.com {
  encode zstd gzip
  reverse_proxy 127.0.0.1:8787
}
```

Caddy obtains and renews TLS certificates automatically; the app trusts the proxy (`TRUST_PROXY=1`) and emits HSTS on HTTPS requests. Open ports 80/443 only; keep 8787 bound to loopback.

---

## 7. Production checklist

- [ ] `NODE_ENV=production` and a unique, strong `ADMIN_TOKEN` set as a secret (never in git or the image).
- [ ] Persistent volume/disk mounted at `/app/data` (or `DATABASE_PATH` directory) and writable by the runtime user.
- [ ] `HOST=0.0.0.0` in containers; `127.0.0.1` behind a local reverse proxy.
- [ ] HTTPS enabled and `TRUST_PROXY=1` (or the correct hop count) so HSTS and client IPs are correct.
- [ ] `GET /api/health` returns `200` with `"status":"ok"`.
- [ ] Security headers verified: `Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Strict-Transport-Security` on HTTPS, no `X-Powered-By`.
- [ ] Rate limits tuned for expected traffic (`RATE_LIMIT_*`); frequency caps (`AD_FREQ_CAP_PER_SESSION`, `AD_MIN_INTERVAL_SECONDS`) reviewed.
- [ ] `LLM_PROVIDER` chosen: `mock` (free) or `openai` + `OPENAI_API_KEY` (paid, external calls).
- [ ] Legal pages updated: replace `[Company Name]`, `[Contact Email]`, `[Company Address]`, `[Jurisdiction]` in `/privacy` and `/terms`, have counsel review, and keep the consent version current.
- [ ] Backup job scheduled (see below) and a restore tested.
- [ ] Logs reviewed: structured JSON access logs only; no query strings, bodies, tokens, session ids, or chat content.
- [ ] Admin token stored in a password manager and handed to the operator only.

---

## 8. Backups and restore

The app ships `scripts/backup-db.mjs`, which creates a consistent copy while the server is running using `VACUUM INTO` + WAL checkpoint and verifies the copy with `PRAGMA integrity_check`.

```bash
# Default: ./data/adserver.db → ./backups/adserver-<timestamp>.db
npm run backup

# Custom source and destination
node scripts/backup-db.mjs /app/data/adserver.db /app/backups/adserver-$(date +%F).db

# Inside Docker Compose
docker compose exec codeglow node scripts/backup-db.mjs /app/data/adserver.db /app/backups/adserver-$(date +%F).db
```

The script prints a JSON summary (`ok`, `source`, `backup`, `bytes`, `tables`, `integrity`, `created_at`) and exits non-zero if the source is missing or verification fails.

Restore:

```bash
# 1. Stop the service (systemd, docker compose down, or scale to 0)
sudo systemctl stop codeglow
# 2. Replace the database file
cp /var/backups/codeglow/adserver-2026-12-30.db /var/lib/codeglow/adserver.db
rm -f /var/lib/codeglow/adserver.db-wal /var/lib/codeglow/adserver.db-shm
# 3. Start and verify
sudo systemctl start codeglow
curl -fsS http://127.0.0.1:8787/api/health
```

Schedule a nightly backup, for example with cron:

```cron
15 3 * * * cd /opt/codeglow/app && DATABASE_PATH=/var/lib/codeglow/adserver.db node scripts/backup-db.mjs /var/lib/codeglow/adserver.db /var/backups/codeglow/adserver-$(date +\%F).db >> /var/log/codeglow-backup.log 2>&1
```

Copy backups off the host/volume periodically. The backup contains consent records and aggregate ad events; treat it as confidential data.

---

## 9. Monitoring and operations

- Health: `GET /api/health` (used by Docker/Render/Fly healthchecks). Returns `{ "status": "ok", "time": ..., "provider": ..., "personalization": ..., "consent_version": ... }`.
- Logs: one JSON object per request on stdout (`time`, `level`, `type: "access"`, `method`, `path`, `status`, `duration_ms`). Startup logs report provider and listen address without tokens. Errors are structured and never include chat content, tokens, or session ids.
- Graceful shutdown: `SIGINT`/`SIGTERM` closes the HTTP server and SQLite, force-closing connections after 5 s.
- Reset demo data (destructive): `npm run reset-db` (or `docker compose exec codeglow node scripts/reset-db.mjs`). Never run it on production data.

---

## 10. Credentials and handoff

Record these in your password manager and share only with the operator:

| Item | Where to set | Notes |
| --- | --- | --- |
| `ADMIN_TOKEN` | Platform secret / `.env` / systemd `EnvironmentFile` | Generate with `openssl rand -hex 24`; rotate by updating the secret and restarting. |
| Hosting account | Fly.io / Render / VPS provider | Free plan is sufficient for the single-instance SQLite deployment. |
| Domain + TLS | DNS provider / platform | Point to the app; TLS is automatic on Fly/Render or via Caddy on a VPS. |
| `OPENAI_API_KEY` (optional) | Platform secret | Only needed when `LLM_PROVIDER=openai`. |
| Virtual card (optional) | Provider billing | Only needed if you exceed free allowances or enable a paid LLM provider. |

Operational URLs:
- App: `https://<your-domain>/`
- Advertise: `https://<your-domain>/advertise`
- Admin: `https://<your-domain>/admin`
- Privacy Policy: `https://<your-domain>/privacy`
- Terms of Service: `https://<your-domain>/terms`
- Privacy settings: `https://<your-domain>/privacy-settings`
- Health: `https://<your-domain>/api/health`

Before going live, verify the consent banner, "Reject non-essential" → non-personalized ads, "Accept all" + topic match → personalized ad with "Why this ad?", `/privacy-settings` toggle/delete/GPC behavior, and an end-to-end ad application → review → activation in `/admin`.

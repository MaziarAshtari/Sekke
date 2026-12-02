# Sekke (سکه)

## For AI agents

Before starting any work, read:

- [docs/SPEC.md](docs/SPEC.md) — the full original specification, security requirements and milestone plan.
- [docs/DECISIONS.md](docs/DECISIONS.md) — every clarification and decision made since; it overrides the spec where they differ.

Every future milestone must read both files first and append any new decisions to `docs/DECISIONS.md`
in the same pull request. GitHub Actions is unavailable, so run lint, typecheck, all tests, the
production build and the Docker checks locally and report the results in the PR (details in DECISIONS.md).

---

A single-user, self-hosted productivity token economy. You earn **coins** for focused work, good sleep
and fully logged days, and spend them on leisure time or on a slice of your spending money.

The UI is Persian (RTL, Vazirmatn, Jalali calendar, Persian digits, Asia/Tehran time zone).
Code, comments, logs and this README are in English.

> **Status:** Milestones 1–4 of 5 — setup, Docker deployment, auth, database schema, coin ledger,
> audit log, server-side timers, time entries, coin earning rules, dashboard, todo tasks with
> completion rewards, leisure spending with coin debt, the money module (income split, essential
> expenses, fun purchases paid in coins, investments) and Blu Bank Excel reconciliation.
> Statistics follow in the last milestone.

## Stack

- Next.js 16 (App Router, TypeScript), Tailwind CSS 4, shadcn/ui, Framer Motion
- PostgreSQL 17 + Prisma 7
- Docker Compose: app, PostgreSQL, Caddy (automatic HTTPS), daily `pg_dump` backups

## Design notes

- **Ledger.** Coins live in the append-only `ledger_entry` table. Balance = `SUM(delta)`.
  Rows are never modified; corrections are new rows that reference the corrected row.
- **Audit log.** Every create/edit/delete writes to `audit_log` in the same transaction.
- **Append-only at the database level.** Triggers on `ledger_entry`, `audit_log` and
  `settings_version` reject `UPDATE`, `DELETE` and `TRUNCATE`
  (see `prisma/migrations/*_init/migration.sql`).
- **Versioned settings.** Every rule (coin values, break limits, manual-entry limits…) is stored as a
  new `settings_version` row that takes effect from the **next** Tehran day. Today's rewards are always
  computed with the rules that applied when the day started.
- **One running timer.** A partial unique index guarantees at most one open time entry.
- **Leisure is charged server-side**: a ticker started in `src/instrumentation.ts` writes LEISURE
  ledger rows every 30 s while the timer runs, so the balance can go negative (coin debt).
- **Task estimates and rewards are frozen at creation**; a trigger rejects any change to them.
- **Days** are Asia/Tehran calendar days; weeks start on Saturday.
- **Money** is in Toman. Each income is split into an investment share (record-only) and a
  spending-account share; fun purchases cost
  `(amount − baseline) / reference amount × 100 × coinsPerPercent` coins, with the reference amount
  frozen on each purchase. Amounts, splits and coin terms are frozen by DB triggers.
- **Reconciliation** reads a Blu Bank `.xlsx` statement through a remembered column mapping
  (Rial or Toman, Jalali dates, Persian digits), skips rows already imported (per-row SHA-256
  fingerprints), matches the rest to recorded entries (same amount, date ±1 day) and asks you to
  categorize what is left. Fun withdrawals become coin debt.

## Security

- Single user, password hashed with Argon2id. The initial password comes from `INITIAL_PASSWORD`
  and is only used if no user exists yet.
- Sessions: random 256-bit token in an `httpOnly`, `Secure`, `SameSite=Strict` cookie
  (`__Host-` prefix in production); only its SHA-256 hash is stored.
- Login rate limiting: 5 failures per IP and 20 failures overall per 15 minutes.
- Client IPs: `X-Forwarded-For` is trusted only for requests that carry Caddy's `PROXY_SECRET`
  (see [Network exposure](#network-exposure)); anything else is rate-limited as one shared bucket.
- CSRF: every non-GET request must carry a same-origin `Origin`/`Referer` header (checked in
  `src/proxy.ts`), and API route handlers additionally require a per-session HMAC token header.
- Headers: nonce-based CSP, HSTS, `X-Frame-Options: DENY`, `nosniff`, strict referrer policy.
- Uploaded bank statements (`.xlsx`, max 5 MB) are written with mode 0600 to `UPLOAD_DIR` — the
  `uploads` Docker volume at `/data/uploads`, outside the repository — and deleted after a
  successful import or a cancellation. Abandoned uploads are removed after 24 hours.
- The repository is public: `.env*` (except `.env.example`), backups, uploads and any spreadsheet or
  SQL dump files are git-ignored. The seed contains default settings only.

## Deploying on Ubuntu

These steps assume a fresh Ubuntu 22.04/24.04 server and a domain name you control.

### 1. Point DNS at the server

Create an `A` (and optionally `AAAA`) record for your domain, e.g. `sekke.example.com`, pointing to the
server's public IP. Caddy needs this to obtain a Let's Encrypt certificate.

### 2. Install Docker

```bash
sudo apt-get update
sudo apt-get install -y ca-certificates curl git
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] \
  https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
  | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null
sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo usermod -aG docker "$USER"   # log out and back in afterwards
```

### 3. Open the firewall

```bash
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw allow 443/udp
sudo ufw enable
```

### 4. Get the code and configure it

```bash
git clone https://github.com/MaziarAshtari/Sekke.git
cd Sekke
cp .env.example .env
chmod 600 .env
```

Edit `.env` and replace every placeholder:

| Variable | Notes |
| --- | --- |
| `DOMAIN`, `APP_URL` | Your domain, e.g. `sekke.example.com` and `https://sekke.example.com` |
| `ACME_EMAIL` | Email for Let's Encrypt |
| `POSTGRES_PASSWORD` | Use URL-safe characters only: `openssl rand -hex 32` |
| `SESSION_SECRET` | `openssl rand -base64 48` |
| `PROXY_SECRET` | `openssl rand -hex 32` — shared by Caddy and the app (see below) |
| `INITIAL_PASSWORD` | Your first login password (at least 10 characters) |
| `BACKUP_CRON`, `BACKUP_KEEP` | Defaults: daily at 00:00 UTC (03:30 Tehran), keep 30 |

### 5. Start

```bash
docker compose up -d --build
docker compose ps
docker compose logs -f app
```

On start, the `migrate` service applies database migrations and seeds default settings and the user,
then exits; the app starts once it succeeds. Open `https://<your domain>` and log in.

After the first login you can remove `INITIAL_PASSWORD` from `.env` (it is ignored once the user exists).

### Network exposure

Only Caddy publishes ports (80 and 443). The app container listens on port 3000 inside the Docker
network and is **never** published to the host — keep it that way, and do not add a `ports:` entry to
the `app` service.

This matters for login rate limiting, which is keyed by client IP:

- Caddy ignores any `X-Forwarded-*` headers a client sends and sets `X-Forwarded-For` to the real
  peer address.
- Caddy adds an `X-Sekke-Proxy-Auth: $PROXY_SECRET` header to every proxied request (overwriting any
  client-supplied value).
- The app trusts `X-Forwarded-For` / `X-Forwarded-Proto` / `X-Forwarded-Host` only when that header
  matches. Requests without it (e.g. from another container) share a single rate-limit bucket.

To check nothing but Caddy is exposed: `docker compose ps` should list ports only for `caddy`, and
`sudo ss -tlnp | grep 3000` on the host should print nothing.

### Changing the password

```bash
docker compose run --rm -e NEW_PASSWORD='your-new-password' migrate npm run set-password
```

This also signs out every session.

### Updating

```bash
git pull
docker compose up -d --build
```

### Backups

The `backup` service writes `backups/sekke-YYYYMMDD-HHMMSS.dump` (custom `pg_dump` format) on the
`BACKUP_CRON` schedule and keeps the newest `BACKUP_KEEP` files. To take one immediately:

```bash
docker compose exec backup /usr/local/bin/sekke-backup.sh run
```

Copy the `backups/` directory off the server regularly (e.g. with `rsync` or `rclone`).

To restore into the running database (this replaces existing data):

```bash
docker compose stop app
docker compose exec -T db pg_restore --clean --if-exists --no-owner \
  -U "$POSTGRES_USER" -d "$POSTGRES_DB" < backups/sekke-YYYYMMDD-HHMMSS.dump
docker compose start app
```

(Run `set -a; . ./.env; set +a` first so `$POSTGRES_USER` and `$POSTGRES_DB` are defined.)

## Local development

Requirements: Node.js 22+ and a PostgreSQL database.

```bash
npm install
cat > .env.local <<'EOF'
DATABASE_URL=postgresql://postgres@127.0.0.1:5432/sekke
SESSION_SECRET=a-local-development-secret-of-32-chars-or-more
INITIAL_PASSWORD=local-dev-password
COOKIE_SECURE=false
EOF
set -a; . ./.env.local; set +a
npx prisma migrate deploy
npm run db:seed
npm run dev
```

| Command | Purpose |
| --- | --- |
| `npm run dev` | Development server |
| `npm test` | Unit tests (Vitest). Set `TEST_DATABASE_URL` to a migrated DB to also run database tests |
| `npm run lint` / `npm run typecheck` | Static checks |
| `npm run db:migrate` | Create a new migration during development |
| `npm run fixture:blu` | Write a fake Blu-style statement (`.xlsx`) to the temp directory for trying reconciliation |

In development, uploaded statements go to `$TMPDIR/sekke-uploads` unless `UPLOAD_DIR` is set (keep
it outside the repository).

## Project structure

```
prisma/              schema, migrations (with hand-written triggers), seed
src/app/             routes: /login, /(app)/... pages, /api/health, /api/reconcile/upload
src/components/      UI (shadcn/ui primitives in components/ui)
src/lib/             pure helpers: time and Jalali parsing, formatting, settings schema, auth helpers,
                     rules (coins, money, reconciliation)
src/server/          server-only services: auth, ledger, audit, settings, timer, tasks, money, reconcile
src/proxy.ts         auth gate, CSRF origin check, CSP nonce
docker/              backup script
tests/               unit tests, database-level tests and the generated fake Blu statement fixture
```

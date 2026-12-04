# Sekke (سکه)

## For AI agents

Before starting any work, read:

- [docs/SPEC.md](docs/SPEC.md) — the full original specification, security requirements and milestone plan.
- [docs/DECISIONS.md](docs/DECISIONS.md) — every clarification and decision made since; it overrides the spec where they differ.

Every future milestone must read both files first and append any new decisions to `docs/DECISIONS.md`
in the same pull request.

### AI agent workflow

GitHub Actions is unavailable, and the development laptop is slow, so verification is split between
the laptop and the Ubuntu server:

- **What AI agents run locally**: only `npm run lint`, `npm run typecheck`, and unit tests
  (`npm test` without `TEST_DATABASE_URL`, so DB tests are skipped). Do **not** run Docker commands
  or `npm run build` locally.
- **What the user runs on the Ubuntu server**: heavy checks are run via
  `./scripts/remote-check.sh <branch>`, which clones/fetches into `/root/dev/sekke-ci` (never
  touching `/opt/sekke`) and runs everything inside Docker — `npm ci`, lint, typecheck, full unit
  and DB tests against a throwaway `postgres:17` container, `npm run build`, standalone and
  behind-proxy compose config + port checks, and `docker build` for `builder` and `runner` targets
  — then cleans up and saves full logs to `/root/dev/sekke-ci-logs/`.
- **Feedback loop**: the user pastes the `remote-check.sh` output back to the agent, and those
  results are reported in the PR (details in `docs/DECISIONS.md`).

---

A single-user, self-hosted productivity token economy. You earn **coins** for focused work, good sleep
and fully logged days, and spend them on leisure time or on a slice of your spending money.

The UI is Persian (RTL, Vazirmatn, Jalali calendar, Persian digits, Asia/Tehran time zone).
Code, comments, logs and this README are in English.

> **Status:** all five milestones: setup, Docker deployment, auth, database schema, coin ledger,
> audit log, server-side timers, time entries, coin earning rules, dashboard, todo tasks with
> completion rewards, leisure spending with coin debt, the money module (income split, essential
> expenses, fun purchases paid in coins, investments), Blu Bank Excel reconciliation, statistics,
> and an installable PWA with background (Web Push) notifications.

## Stack

- Next.js 16 (App Router, TypeScript), Tailwind CSS 4, shadcn/ui, Framer Motion
- PostgreSQL 17 + Prisma 7
- Recharts for the statistics, `web-push` for background notifications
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
- **Statistics** are aggregated per Tehran day in SQL: entries are split at each midnight by
  joining them to the day windows, found through a GiST index on each entry's time span.
  Week / Jalali month / custom ranges, a yearly work heatmap (Saturday-first weeks) and
  week-over-week summary cards.
- **PWA**: web app manifest, a service worker that shows an offline page when the server is
  unreachable (nothing is cached or written offline), and Web Push. A scheduler in the app
  process sends session end, break end, leisure-balance-zero and "still on leisure?"
  notifications to every subscribed device, even with no tab open; each event is recorded in
  `push_delivery` before sending so it goes out once.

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

These steps assume a fresh Ubuntu 22.04/24.04 server and a domain name you control. If the server
already runs Nginx (or another web server) on ports 80/443, follow
[Behind an existing reverse proxy (Nginx)](#behind-an-existing-reverse-proxy-nginx) instead.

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
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | Web Push key pair, see [Background notifications](#background-notifications-web-push). Leave both empty to turn push off |
| `VAPID_SUBJECT` | Contact for push services: `mailto:you@example.com` (or an `https://` URL) |
| `BACKUP_CRON`, `BACKUP_KEEP` | Defaults: daily at 00:00 UTC (03:30 Tehran), keep 30 |

### 5. Generate the Web Push keys

Background notifications need a VAPID key pair, generated once per installation:

```bash
docker run --rm node:24-alpine npx -y web-push@4 generate-vapid-keys
```

Copy the printed public and private keys into `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`. The private
key is a secret: keep it only in `.env`. (After the first build you can also run
`docker compose run --rm --no-deps migrate npx web-push generate-vapid-keys`.)

### 6. Start

```bash
docker compose up -d --build
docker compose ps
docker compose logs -f app
```

On start, the `migrate` service applies database migrations and seeds default settings and the user,
then exits; the app starts once it succeeds. Open `https://<your domain>` and log in. The app log
should show `[leisure] Ticker started` and `[push] Scheduler started`.

After the first login you can remove `INITIAL_PASSWORD` from `.env` (it is ignored once the user exists).

### 7. Install the app and turn on notifications

- **Android (Chrome)**: open the site, then menu → *Install app* (or *Add to Home screen*).
- **Desktop (Chrome/Edge)**: the install icon at the end of the address bar.
- **iPhone/iPad (Safari, iOS 16.4+)**: Share → *Add to Home Screen*, then open Sekke from the home
  screen. Push works only in the installed app on iOS.

Then go to **Settings → اعلان‌های پس‌زمینه**, switch it on for this device, allow notifications and
press **ارسال اعلان آزمایشی** (send test notification). Repeat on every device that should get alerts.

### Background notifications (Web Push)

The app process checks the running timer every 15 seconds and sends a push to every subscribed device
when a focus session ends, a break reaches its maximum length, the leisure balance reaches zero, or a
leisure timer needs the "still on leisure?" check. It works with every browser tab closed. Events the
server notices more than 5 minutes late (for example because it was down) are skipped.

- The app container needs outbound HTTPS to the browsers' push services (Google FCM, Mozilla,
  Apple). It has it through the `web` network; no inbound port is needed.
- Generating new VAPID keys invalidates every existing subscription: switch notifications off and on
  again on each device afterwards.
- `docker compose logs app | grep '\[push\]'` shows deliveries and failures (only the push service
  host is logged, never the subscription URL).

### Network exposure

Only Caddy publishes ports (80 and 443; behind an existing reverse proxy only `127.0.0.1:8088`, see
below). The app container listens on port 3000 inside the Docker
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
`sudo ss -tlnp | grep 3000` on the host should print nothing. The same check as in CI:
`docker compose config --format json | node scripts/check-compose-ports.mjs`.

### Behind an existing reverse proxy (Nginx)

Use this mode when host Nginx already serves other sites on ports 80/443. Nginx terminates TLS
(Let's Encrypt via certbot) and proxies to Caddy, which listens on `127.0.0.1:8088` only and serves
plain HTTP. Everything else stays the same: Caddy still adds the proxy secret and the security
headers (HSTS included), and the app is still never published.

```
browser --HTTPS--> host Nginx :443 --HTTP--> 127.0.0.1:8088 Caddy --> app:3000
```

The override [docker-compose.behind-proxy.yml](docker-compose.behind-proxy.yml) replaces Caddy's
ports with `127.0.0.1:${CADDY_HOST_PORT:-8088}:80`, mounts
[Caddyfile.behind-proxy](Caddyfile.behind-proxy) (`auto_https off`) and pins the subnet of the `web`
network. Caddy accepts `X-Forwarded-For` / `-Proto` / `-Host` only from that network's gateway (the
address host connections to the published port come from) and from loopback; from anywhere else
they are replaced, as in standalone mode. It passes the app a single `X-Forwarded-For` value: the
client address Nginx saw.

1. **DNS.** Create the `A` (and optionally `AAAA`) record for your domain pointing at the server. On
   Cloudflare, set the record to **DNS only (grey cloud)**, at least while certbot issues the
   certificate: with the orange cloud (proxied), the HTTP-01 challenge goes to Cloudflare instead of
   your server, and every request would reach Nginx from a Cloudflare IP, so all clients would share
   one login rate-limit bucket.
2. **Docker.** Install it as in [step 2](#2-install-docker). The firewall needs no new rule: Nginx
   already uses 80/443, and port 8088 is bound to `127.0.0.1`, so it is not reachable from outside.
   Do not open 8088.
3. **Code and `.env`.** Follow [step 4](#4-get-the-code-and-configure-it) and
   [step 5](#5-generate-the-web-push-keys). Set `DOMAIN` to your domain and `APP_URL` to
   `https://<your domain>` (the HTTPS address users open, also used by the CSRF check). `ACME_EMAIL`
   is not used in this mode but must not be empty; leave any address. Then add:

   ```bash
   # Every `docker compose` command (ps, logs, backups...) now uses the override as well.
   COMPOSE_FILE=docker-compose.yml:docker-compose.behind-proxy.yml
   # Optional: another loopback port for Caddy (then change 8088 in the Nginx site too).
   # CADDY_HOST_PORT=8088
   # Optional: only if 172.31.250.0/24 is already used on this server (check `ip route`).
   # SEKKE_WEB_SUBNET=172.31.250.0/24
   # SEKKE_WEB_GATEWAY=172.31.250.1
   ```

4. **Start the stack** and check Caddy answers on loopback only:

   ```bash
   docker compose up -d --build
   docker compose ps                          # caddy: 127.0.0.1:8088->80/tcp, nothing on 80/443
   curl -s -H "Host: sekke.example.com" http://127.0.0.1:8088/api/health   # {"status":"ok"}
   ```

   Switching an existing standalone installation? Run `docker compose down` first (volumes and data
   are kept): the `web` network must be recreated with the pinned subnet.
5. **Certificate.** Install certbot's Nginx plugin and get a certificate (replace the domain). The
   plugin answers the HTTP-01 challenge through your running Nginx on port 80:

   ```bash
   sudo apt-get install -y certbot python3-certbot-nginx
   sudo certbot certonly --nginx -d sekke.example.com --deploy-hook "systemctl reload nginx"
   ```

6. **Nginx site.** Install [deploy/nginx/sekke.conf.example](deploy/nginx/sekke.conf.example), which
   redirects HTTP to HTTPS, proxies to `127.0.0.1:8088` with `Host` and `X-Forwarded-*` set (the
   client's own `X-Forwarded-For` is overwritten), passes WebSocket upgrades and allows 20 MB request
   bodies:

   ```bash
   sudo cp deploy/nginx/sekke.conf.example /etc/nginx/sites-available/sekke.conf
   sudo sed -i 's/sekke\.example\.com/your.domain/g' /etc/nginx/sites-available/sekke.conf
   sudo ln -s /etc/nginx/sites-available/sekke.conf /etc/nginx/sites-enabled/sekke.conf
   sudo nginx -t && sudo systemctl reload nginx
   ```

   Do not add security headers to this site: Caddy sends them and they would appear twice.
7. **Check** from your own machine, then log in at `https://<your domain>` and continue with
   [step 7](#7-install-the-app-and-turn-on-notifications):

   ```bash
   curl -sI https://sekke.example.com/login | grep -iE 'strict-transport|x-frame|content-security'
   sudo certbot renew --dry-run    # on the server: renewals run from certbot.timer
   ```

Updating, backups and restoring work as described below; thanks to `COMPOSE_FILE` the commands are
the same. Any process on the server can reach `127.0.0.1:8088` and set forwarding headers, so this
mode trusts the host itself (as the Nginx it runs already is). To return to standalone mode, remove
`COMPOSE_FILE` from `.env`, disable the Nginx site, run `docker compose down` and
`docker compose up -d`.

### Changing the password

```bash
docker compose run --rm -e NEW_PASSWORD='your-new-password' migrate npm run set-password
```

This also signs out every session.

### Updating

Take a backup first (migrations only move forward), then pull and rebuild:

```bash
cd Sekke
docker compose exec backup /usr/local/bin/sekke-backup.sh run
git pull
docker compose up -d --build
docker compose ps                 # migrate: exited (0); app, db, caddy: running/healthy
docker compose logs --tail=50 app
docker image prune -f             # remove the previous, now unused images
```

`up --build` rebuilds the images, runs the new migrations in the one-shot `migrate` service and only
then replaces the app container. If `migrate` fails, the old app keeps running; read
`docker compose logs migrate`. Check `.env.example` after pulling for new variables.

To go back to an earlier version: `git checkout <commit>` and `docker compose up -d --build`. If the
newer version had applied migrations, restore the backup taken before the update (below) as well.

### Backups

The `backup` service writes `backups/sekke-YYYYMMDD-HHMMSS.dump` (custom `pg_dump` format) on the
`BACKUP_CRON` schedule and keeps the newest `BACKUP_KEEP` files. To take one immediately:

```bash
docker compose exec backup /usr/local/bin/sekke-backup.sh run
ls -lh backups/
```

The dumps contain everything (ledger, audit log, money records, push subscriptions), so treat them
like the database itself. Copy the `backups/` directory off the server regularly, for example from
your own machine:

```bash
rsync -av --delete user@server:Sekke/backups/ ~/sekke-backups/
```

(or with `rclone` to encrypted cloud storage). Also keep a copy of `.env` somewhere safe: without
`SESSION_SECRET` and the VAPID keys you can still restore, but all sessions and push subscriptions
must be recreated.

### Restoring

Load the environment so `$POSTGRES_USER` and `$POSTGRES_DB` are defined, stop the app, restore, and
start it again (this replaces all existing data):

```bash
set -a; . ./.env; set +a
docker compose stop app
docker compose exec -T db pg_restore --clean --if-exists --no-owner \
  -U "$POSTGRES_USER" -d "$POSTGRES_DB" < backups/sekke-YYYYMMDD-HHMMSS.dump
docker compose start app
```

To restore on a new server: follow the deployment steps 1–5 with the same `.env`, start only the
database with `docker compose up -d db`, run the restore commands above, then `docker compose up -d
--build`. The `migrate` service applies any migrations newer than the backup.

To test a backup without touching the live data, restore it into a scratch database:

```bash
docker compose exec db createdb -U "$POSTGRES_USER" restore_test
docker compose exec -T db pg_restore --no-owner -U "$POSTGRES_USER" -d restore_test \
  < backups/sekke-YYYYMMDD-HHMMSS.dump
docker compose exec db psql -U "$POSTGRES_USER" -d restore_test -c "SELECT count(*) FROM ledger_entry"
docker compose exec db dropdb -U "$POSTGRES_USER" restore_test
```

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

Web Push works on `http://localhost` (browsers treat it as secure): generate keys with
`npx web-push generate-vapid-keys` and add `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` to
`.env.local`. `node scripts/make-icons.mjs` re-renders the PWA icons in `public/icons` from
`src/app/icon.svg`.

In development, uploaded statements go to `$TMPDIR/sekke-uploads` unless `UPLOAD_DIR` is set (keep
it outside the repository).

## Project structure

```
prisma/              schema, migrations (with hand-written triggers), seed
src/app/             routes: /login, /(app)/... pages, /api/health, /api/reconcile/upload,
                     /offline, manifest.webmanifest
src/components/      UI (shadcn/ui primitives in components/ui)
src/lib/             pure helpers: time and Jalali parsing, formatting, settings schema, auth helpers,
                     rules (coins, money, reconciliation, statistics, push scheduling)
src/server/          server-only services: auth, ledger, audit, settings, timer, tasks, money, reconcile,
                     stats, push (and the push scheduler started from src/instrumentation.ts)
src/proxy.ts         auth gate, CSRF origin check, CSP nonce
public/sw.js         service worker (offline page, push display)
public/icons/        PWA icons (rendered by scripts/make-icons.mjs)
docker/              backup script
deploy/nginx/        example host Nginx site for the behind-proxy mode
scripts/             icons, password reset, Blu fixture, compose port guard, remote CI runner (remote-check.sh)
tests/               unit tests, database-level tests and the generated fake Blu statement fixture
```

# Sekke — Specification

This is the original product specification, kept as the source of truth for all milestones.
Clarifications and choices made during implementation are recorded in [DECISIONS.md](DECISIONS.md);
where the two differ, DECISIONS.md wins.

---

Build a single-user, self-hosted web app called "Sekke" (Persian: سکه) — a personal productivity
token-economy system. The user earns "coins" by focused work and spends them on leisure time or on a
percentage of his spending money. The UI must be beautiful, modern, and motivating.

## Tech stack

- Next.js (App Router, TypeScript), Tailwind CSS, shadcn/ui, Framer Motion for subtle animations.
- PostgreSQL + Prisma ORM.
- Recharts for charts.
- Docker Compose deployment (app + postgres + Caddy reverse proxy with automatic HTTPS). Target server: Ubuntu.
- Include a daily pg_dump backup container/cron writing to a mounted volume (keep last 30).
- All code comments, logs, and console output must be in English.

## Localization

- UI fully in Persian, RTL layout (dir="rtl"), font: Vazirmatn.
- All dates shown in Jalali (Shamsi) calendar (use date-fns-jalali or dayjs with jalali plugin). Week starts on Saturday.
- Timezone: Asia/Tehran. Display numbers with Persian digits.
- Currency: configurable label (default: Toman), thousands separators.
- Light and dark themes (dark default). Must be mobile-friendly and installable as a PWA.

## Auth

- Single user. Password login (argon2 hashing), secure httpOnly session cookie, rate-limited login.
  Initial password set via environment variable.

## Core concept: time entries

Every minute of the day belongs to one category: WORK, BREAK, WASTE, SLEEP, LEISURE (paid with coins), or UNLOGGED.

- Timers are server-side: starting a timer stores start time in DB, so closing the browser does not
  lose it. Only one active timer at a time.
- Focus session: default 50 minutes. User picks an optional linked todo task before starting. At the
  end the user must write a one-line summary (required) and answer the checkbox "I did not check
  social media during this session".
- After a session, a BREAK timer starts automatically. First 10 minutes are free; break may last up to
  15 minutes; anything beyond 15 minutes is automatically recorded as WASTE.
- WASTE can also be logged manually. Waste has no penalty, it is only recorded.
- Sleep: two big buttons "خوابیدم" (went to sleep) and "بیدار شدم" (woke up).
- Manual (non-timer) entries: allowed only for time within the last 2 hours, max 60 manual minutes per
  day (both configurable).
- Day lock: each day becomes read-only 24 hours after it ends.
- Every create/edit/delete is written to an append-only audit log (no delete/update allowed on audit
  table; enforce at DB level with a trigger). Show audit history in UI.

## Coin earning rules (all values configurable in settings)

1. Full 50-minute session: 10 coins. Shorter session: 0.2 coins per minute, only if >= 25 minutes; otherwise 0.
2. No-social-media checkbox: +2 coins per session.
3. From the 5th session onward on the same day: session coins x1.25.
4. Todo tasks: user sets estimated hours when creating a task; reward = 5 coins per estimated hour.
   Estimate is locked once the task is created (or once the first session is linked). The reward is
   granted on completion only if linked actual WORK time >= 50% of the estimate.
5. Sleep: +5 coins if wake-up is within ±30 min of target wake time; +5 coins if going to sleep is
   within ±30 min of target bed time.
6. Full-day logging: +3 coins if UNLOGGED time during waking hours is <= 30 minutes.

## Coin spending

1. Leisure time: 1 coin = 2 minutes. Spent via a LEISURE timer that deducts coins live. If balance
   hits zero, show a clear alert; continuing goes into negative balance (coin debt).
2. Money: 20 coins = 1% of the "reference amount".
   reference amount = average monthly deposits to the spending account over the last 3 complete
   Jalali months (if less history exists, use available months; if none, use the current month).
3. Fun purchases: user records amount, description, and an optional "baseline" amount (e.g. normal
   meal price). Only (amount - baseline) costs coins:
   coins = (amount - baseline) / reference_amount * 100 * 20.
   Show the coin cost before confirming.

## Money module

- Income entry: amount, source, date. Automatically split: 50% to "investment" (record only, never
  spendable) and 50% to "spending account" (ratio configurable).
- Essential expenses (rent, normal food, bills): recorded without coins, deducted from spending account.
- Monthly reconciliation: upload the Blu Bank Excel statement (.xlsx). Since the exact format may
  vary, provide a column-mapping step (date, amount, description, debit/credit) and remember the
  mapping. Parse Jalali dates. Match withdrawals to already recorded expenses/purchases (by amount and
  date ±1 day). For each unmatched withdrawal the user must categorize it: essential, fun, or
  investment. Unmatched fun expenses are converted into coin debt.

## Ledger

- Coins are stored in an append-only ledger (each row: timestamp, delta, reason, reference to source
  entity). Balance = sum of ledger. Never mutate past rows; corrections are new rows.

## Settings

- All numbers above are editable, but changes take effect from the next day and are recorded in the audit log.

## Pages

1. Dashboard: big coin balance, active timer, today's timeline (colored bar by category), quick action
   buttons, current streak, today's earned vs spent coins.
2. Timer page: large circular countdown, task picker, end-of-session summary dialog.
3. Todo list: tasks with estimate, linked time, progress bar, status.
4. Money: income, expenses, fun purchases, spending account balance, investment total, reference
   amount, value of 1 coin in currency.
5. Reconciliation: Excel upload and categorization.
6. Statistics: stacked daily hours by category (week/month), GitHub-style yearly heatmap of work
   hours, coins earned/spent over time, sleep/wake times chart, session count and no-social-media
   rate, top tasks.
7. History/audit log.
8. Settings.

## Deliverables

- Clean project structure, Prisma schema and migrations, seed script with default settings.
- docker-compose.yml, Dockerfile, Caddyfile, .env.example.
- README (English) with step-by-step deployment on Ubuntu.
- Unit tests for coin calculation, reference amount, break-to-waste conversion, and manual-entry limits.

## Repository is PUBLIC — security requirements

- Never commit secrets. Add a .gitignore that excludes: .env*, except .env.example; backups/;
  uploads/; any *.xlsx/*.xls/*.csv/*.sql dump files; node_modules; build output.
- .env.example must contain only placeholder values.
- Seed data must not contain any real personal or financial data.
- Uploaded bank statements must be stored outside the repo (mounted volume) and deleted after successful import.
- Add security headers (CSP, HSTS, X-Frame-Options) and CSRF protection for all mutating requests.

## Delivery plan

Work in milestones, one pull request per milestone:

1. Project setup, Docker, auth, DB schema, ledger, audit log.
2. Timers, time entries, coin earning rules, dashboard.
3. Todo list, leisure spending.
4. Money module and Excel reconciliation.
5. Statistics and charts, PWA, final polish.

Stop after each milestone and wait for review before continuing.

### Milestone 2 brief (as requested)

- Server-side timers (only one active), focus sessions (default 50 min) with optional linked task,
  required one-line summary and the no-social-media checkbox at the end.
- Automatic BREAK after each session: 0-15 min is BREAK, anything beyond 15 min becomes WASTE automatically.
- Manual WASTE entries, sleep buttons, and manual entries limited to the last 2 hours and max 60 min/day.
- Day lock 24 hours after the day ends; all changes go to the audit log.
- All coin earning rules from the spec (sessions, no-social-media bonus, x1.25 from the 5th session,
  sleep targets, full-day logging bonus), written to the ledger. Target bed/wake times editable in settings.
- Dashboard: active timer, today's colored timeline, quick action buttons, streak, today's earned vs spent coins.
- Timer page with a large circular countdown and the end-of-session dialog. Sound and a browser
  notification when a session or break ends.
- Unit tests for coin calculation, break-to-waste conversion and manual-entry limits.

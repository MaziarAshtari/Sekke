# Decisions

Clarifications and implementation choices that refine [SPEC.md](SPEC.md). Where they differ from the
spec, these entries win. Append new decisions at the end of the relevant section (or add a section);
do not rewrite history — if a decision is reversed, add a new entry that supersedes the old one.

Format: **Decision** — rationale. *(source, milestone)*
Source is either "owner" (confirmed by the repository owner) or "implementation" (chosen during
implementation and presented for review in the milestone PR).

## Process

- **GitHub Actions is unavailable on the owner's account; all checks run locally.** Before every PR
  update, run and report in the PR: `npm run lint`, `npm run typecheck`, `npm test` with
  `TEST_DATABASE_URL` pointing at a migrated Postgres (so DB tests run), `npm run build`, and the
  Docker checks (`docker compose config --quiet`, the "only Caddy publishes ports" guard,
  `docker build --target builder` and `--target runner`, plus a `docker compose up` smoke test).
  CI failures on GitHub are expected and can be ignored. *(owner, M2)*
- **One PR per milestone; stop after each for review.** PRs are never merged by the agent. *(owner, M1)*
- **Future milestones must read SPEC.md and this file first and append any new decisions here.** *(owner, M2)*
- **Agents run only light checks locally; heavy checks run on the Ubuntu server via
  `scripts/remote-check.sh` (supersedes the M2 "all checks run locally" entry).** Because the
  development laptop is slow, agents now run only `npm run lint`, `npm run typecheck`, and unit
  tests (`npm test` without `TEST_DATABASE_URL`) locally — no Docker and no production build.
  Heavy checks (`npm ci`, lint, typecheck, full unit + DB tests against a throwaway `postgres:17`
  container on a dedicated Docker network, `npm run build`, default and behind-proxy compose config
  + port checks, and `docker build` of `builder` and `runner` targets) are run by the owner on the
  Ubuntu server with `./scripts/remote-check.sh <branch>` (cloned in `/root/dev/sekke-ci`, never
  touching `/opt/sekke` or production `sekke-*` resources, with full logs in
  `/root/dev/sekke-ci-logs/`), and the output is pasted back to the agent. *(owner, remote-check)*

## Time tracking

- **Break: minutes 0–15 are all BREAK; only time beyond 15 minutes becomes WASTE.** Minutes 10–15
  are a grace period (shown amber in the UI) but are recorded as BREAK. *(owner, M1/M2)*
- **The overflow WASTE is created when the break ends** (stopped manually, by starting the next
  session, or by going to sleep) as a separate `AUTO` entry linked to the break via `parent_id`.
  While a break is still running, the timeline already shows the part beyond 15 minutes as WASTE. *(implementation, M2)*
- **Fixed session length.** Every session uses the `focusMinutes` setting (default 50); there is no
  per-session length picker. *(implementation, M2)*
- **A session is capped at its planned length.** Writing the summary late does not count as extra
  work; the automatic break starts at the planned end time. Ending early records the actual time. *(implementation, M2)*
- **Session summary**: required, one line, at most 200 characters. *(implementation, M2)*
- **Only one timer at a time**, enforced by a partial unique index and by a Postgres advisory lock
  around every timer mutation. Going to sleep or stopping is refused while a focus session still
  needs its summary. *(implementation, M1/M2)*
- **Manual entries** may be WASTE, BREAK or WORK; they must lie within the last `manualWindowMinutes`
  (120), must not overlap other entries or the running timer, and count against
  `manualMaxMinutesPerDay` (60) per Tehran day — an entry crossing midnight is split per day. *(implementation, M2)*
- **Only manual entries can be deleted** (soft delete, audited), and only until their day locks.
  Timer and automatic entries cannot be edited in M2. *(implementation, M2)*
- **Day lock**: a Tehran day becomes read-only `dayLockHours` (24) after it ends. *(spec, M2)*
- **Day boundaries** are Asia/Tehran calendar days; weeks start on Saturday. A session's coins and
  session number belong to the day it started. *(implementation, M1/M2)*

## Coin rules

- **The no-social-media bonus (+2) applies only to qualifying sessions (≥ 25 minutes)**, so very
  short sessions cannot farm it. The ×1.25 multiplier does not apply to the bonus. *(implementation, M2)*
- **The ×1.25 multiplier counts qualifying sessions only** (≥ 25 minutes): it applies from the 5th
  qualifying session of the day. *(implementation, M2)*
- **Session minutes are whole minutes** (floor). *(implementation, M2)*
- **Manually logged WORK earns no coins.** It fills the timeline (helping the full-day bonus) but
  never pays session coins or bonuses. *(implementation, M2)*
- **Nap threshold for sleep bonuses**: a sleep shorter than `minSleepMinutesForBonus` (default 180
  minutes) earns no bed/wake bonus. Each bonus is granted at most once per target day; targets are
  matched across midnight (going to bed at 00:10 against a 23:30 target is 40 minutes late). *(implementation, M2)*
- **Full-day logging bonus** is evaluated when "خوابیدم" is pressed, over the waking period since
  the previous wake-up; it requires that period to be at least `fullDayMinWakingMinutes` (default
  360 minutes) and its unlogged time to be ≤ `fullDayMaxUnloggedMinutes` (30). It is attributed to
  the wake-up day and granted at most once per day. *(implementation, M2)*
- **Rewards are idempotent**: every ledger reward has a unique dedupe key
  (`session:<id>`, `nsm:<id>`, `sleep-bed:<day>`, `sleep-wake:<day>`, `full-day:<day>`). *(implementation, M1/M2)*

## Settings

- **Settings are versioned and append-only**; a change always takes effect from the next Tehran day
  and is audited. If several changes are scheduled the same day, the newest wins. *(spec + implementation, M1)*
- **All rules are editable in the settings page**, including target bed/wake times and the two
  thresholds added in M2 (`minSleepMinutesForBonus`, `fullDayMinWakingMinutes`). *(owner + implementation, M2)*

## Security and deployment

- **Client IP for rate limiting**: `X-Forwarded-For` (and `X-Forwarded-Proto/Host`) are trusted only
  when the request carries the `X-Sekke-Proxy-Auth` header matching `PROXY_SECRET`. Caddy sets this
  header on every proxied request (overwriting any client value) and ignores client-supplied
  `X-Forwarded-*`. Requests without it share one rate-limit bucket (`untrusted`). *(owner, M1)*
- **Only Caddy publishes ports** (80/443); the app port 3000 is never published to the host. A
  port-guard check enforces this. *(owner, M1)*
- **Login rate limit**: 5 failures per IP and 20 failures overall per 15 minutes. *(implementation, M1)*
- **CSRF**: every non-GET request must have a same-origin `Origin`/`Referer` (checked in the proxy);
  API route handlers additionally require a per-session HMAC token header. Session cookie is
  `SameSite=Strict`. *(implementation, M1)*
- **CSP** uses per-request script nonces; `style-src` allows `'unsafe-inline'` because React/Framer
  Motion set inline style attributes. *(implementation, M1)*
- **Password changes** use `npm run set-password` (reads `NEW_PASSWORD`), which also signs out every
  session; `INITIAL_PASSWORD` is used only when no user exists. *(implementation, M1)*
- **Backups**: daily `pg_dump` in custom format to `./backups`, keeping the newest 30. *(spec, M1)*

## Stack

- **Next.js 16 (App Router, `proxy.ts` instead of middleware), Prisma 7 with the `pg` driver
  adapter, Tailwind 4, shadcn/ui (radix, RTL), Vitest.** Read the Next.js docs bundled in
  `node_modules/next/dist/docs/` before using framework APIs — they differ from older versions. *(implementation, M1)*
- **Sounds are synthesized with the Web Audio API** (no audio files, CSP-friendly). Browser
  notifications currently require an open tab; background notifications come with the PWA service
  worker in M5. *(implementation, M2)*

## Tasks (M3)

- **Reward terms are frozen at creation.** `reward_coins` (= `coinsPerTaskHour` × estimated hours,
  rounded to cents) and `min_work_ratio` (`taskMinWorkRatio`, default 0.5) are copied from the
  settings in effect on the creation day, so a later settings change never alters an existing
  task's reward. *(implementation, M3)*
- **Estimates** are entered in hours and stored as whole minutes; allowed range 15 minutes to 200
  hours. *(implementation, M3)*
- **The estimate is locked at creation** (the owner's M3 brief; stricter than the spec's "or once
  the first session is linked"). The edit dialog shows it read-only; a request that tries to
  change it is refused and written to the audit log as `ESTIMATE_CHANGE_REJECTED` (committed
  separately, so the record survives the refusal). A `task_guard` trigger also rejects any
  `UPDATE` of `estimate_minutes`, `reward_coins` or `min_work_ratio`. *(owner + implementation, M3)*
- **Linked work** is the total of WORK focus sessions linked to the task (each capped at its
  planned length, as in M2), including short sessions that earned no coins. Manual entries
  cannot be linked to tasks. *(implementation, M3)*
- **Completion**: the reward is granted only if linked work ≥ `min_work_ratio` × estimate.
  Otherwise the shortfall is shown and the user can keep working (starts a focus session on the
  task) or complete without reward. A task cannot be completed or cancelled while one of its
  sessions is running. *(owner + implementation, M3)*
- **No double payment**: the ledger row uses dedupe key `task:<id>`; DONE and CANCELLED are final
  (the trigger rejects leaving them) and the `rewarded` flag cannot be reset. Completion runs under
  the timer advisory lock with the task row locked. *(implementation, M3)*
- **Cancelled tasks earn nothing** and cannot be reopened or picked for new sessions. *(owner, M3)*
- **Statuses shown are open / done / cancelled.** The `IN_PROGRESS` enum value from M1 is unused
  (progress is derived from linked work) and treated as open. Only the title and description can
  be edited, and only while open; tasks cannot be deleted in M3. *(implementation, M3)*
- **Dashboard "top open tasks"**: up to 5 open tasks, closest to their reward (highest work /
  estimate) first, then newest. *(implementation, M3)*

## Leisure (M3)

- **Rate**: `leisureMinutesPerCoin` (default 2, i.e. 1 coin = 2 minutes), taken from the settings
  in effect on the day the leisure timer started. *(spec + implementation, M3)*
- **One active timer**: starting leisure ends a running break (with the usual break → waste
  split); it is refused during a focus session (summary first) or sleep. Starting a focus
  session, going to sleep or pressing stop ends leisure. *(owner + implementation, M3)*
- **Server-side deduction**: a ticker started from `src/instrumentation.ts` settles the running
  leisure timer every 30 seconds, charging whole elapsed minutes; stopping charges the exact
  remainder. Each ledger row carries the cumulative charge in its dedupe key
  (`leisure:<entry>:<cents>`) and cumulative amounts are rounded once, so repeated settlement
  never double-charges and rounding never drifts. A charge never spans a Tehran midnight: time is
  attributed to the day it was spent. After downtime, the next settlement catches up.
  *(owner + implementation, M3)*
- **Live balance in the UI** is computed from the balance excluding the running timer's own
  charges, so it drains smoothly between settlements and matches the ledger after each one.
  *(implementation, M3)*
- **Zero balance**: when the live balance crosses zero, a modal alert (stop / continue with debt)
  appears with a warning sound and a browser notification, once per leisure timer. If the
  crossing happened while the app was closed, the dialog still appears on return, without sound.
  Continuing makes the balance negative; the debt is shown in red on the dashboard and the timer.
  *(owner + implementation, M3)*
- **Starting leisure with no coins** (balance ≤ 0) needs an explicit confirmation and accrues debt
  immediately; no zero-crossing alert is shown for that timer. *(implementation, M3)*
- **Dashboard "Start leisure"** shows the whole leisure minutes the current balance buys.
  *(owner + implementation, M3)*
- **Approved at M3 review**: reward terms frozen at creation, no completing/cancelling while a
  linked session runs, and the confirmation before starting leisure with no coins. *(owner, M3)*
- **Leisure charges are grouped for display only.** The ledger keeps one row per 30-second
  settlement. The coin-ledger tab of the history page and the dashboard's "today's coins" card
  show one row per leisure session (total minutes and total coins) that expands to the individual
  rows; pagination counts these display rows. The dashboard card covers the current Tehran day,
  so a session crossing midnight shows only that day's minutes and coins. The audit-event tab
  stays strictly chronological and folds only *consecutive* charge events of the same session, so
  a session can appear in several pieces there when other events happen in between.
  *(owner + implementation, M3)*
- **Forgotten leisure timer**: once a LEISURE timer has run `leisureConfirmAfterMinutes` (default
  180, editable in settings), the app asks "still on leisure?" with a browser notification and
  sound, plus a dialog (stop / yes, continue). The timer is never stopped automatically and keeps
  charging. Confirming is written to the audit log as `LEISURE_CONFIRMED` and the question comes
  back after another `leisureConfirmAfterMinutes`. Closing the dialog without answering brings it
  back on the next page load; the notification and sound fire once per check (no sound if the
  check fell due more than 5 minutes before the app was opened). Like the other alerts, it needs
  an open tab until the M5 service worker. *(owner + implementation, M3)*

## Money (M4)

- **The app currency is Toman.** All stored amounts are Toman with two decimals and handled in
  integer cents in code; `currencyLabel` is only a display label. *(owner + implementation, M4)*
- **Spending account and investment pot are virtual balances.** Spending balance = Σ income
  spending shares − Σ essential and fun expenses (full amount, baseline included). Investment is
  record-only: "allocated" = Σ income investment shares, "invested" = Σ investment records,
  "pending to invest" = allocated − invested. *(owner + implementation, M4)*
- **Marking money as invested** is a separate record (amount, date, optional note; stored as an
  `INVESTMENT` expense), not a flag on an income, so partial and combined transfers work. The form
  defaults to the pending amount. It never touches the spending account. *(implementation, M4)*
- **Income split** uses the `investmentRatio` in effect on the day the income is *recorded*
  (also for back-dated entries), rounded to the cent with the investment share rounded half up;
  the two shares always sum to the amount. Amount, date and split are frozen by a DB trigger
  (`income_guard`). *(implementation, M4)*
- **Dates** are entered as Jalali text (`۱۴۰۵/۰۹/۱۱`, Persian or ASCII digits) with today/yesterday
  shortcuts; future dates are refused. *(implementation, M4)*
- **Essential expenses** have a required category (rent, food, bills, transport, other) and an
  optional description; no coins. *(owner, M4)*
- **Reference amount** = average of monthly spending-account deposits (the spending share of
  incomes, by income date) over the last `referenceMonths` (3) complete Jalali months before today.
  History starts at the month of the first deposit, so with less history fewer months are averaged;
  a month without deposits inside that range counts as zero. With no complete month, the current
  month's deposits so far are used. The average is rounded to the cent. *(spec + implementation, M4)*
- **Fun purchases**: coins = (amount − baseline) / reference × 100 × `coinsPerPercent`, rounded to
  cents; baseline is optional and may not exceed the amount. The purchase also has a date
  (default today). The reference amount, `coinsPerPercent` and coin cost are frozen on the
  purchase (`expense_guard` trigger). The ledger row (`FUN_PURCHASE`, dedupe key `fun:<expense>`)
  is attributed to the day it is recorded. *(owner + implementation, M4)*
- **Fun purchase confirmation**: the cost is shown live and again in a confirmation dialog with the
  balance before/after. If the balance would go negative, the dialog says so and the button
  becomes "record with coin debt"; the server refuses debt without that explicit consent. If the
  reference amount changed since the page loaded, the server returns the new cost for a second
  confirmation instead of charging a different amount. With no reference amount (no income yet),
  fun purchases are refused. *(owner + implementation, M4)*
- **Value of one coin** = reference / 100 / `coinsPerPercent`; the Money page also shows 1% of the
  reference. *(spec, M4)*
- **Corrections are delete + re-enter.** Manual entries can be soft-deleted (audited); deleting a
  fun purchase refunds its coins with a `CORRECTION` row that references the charge. Entries linked
  to a bank transaction cannot be deleted. There is no edit in M4. *(implementation, M4)*

## Reconciliation (M4)

- **Upload**: `.xlsx` only (zip signature checked), at most 5 MB, sent to `POST
  /api/reconcile/upload` (session + CSRF token). The file is stored as `<import uuid>.xlsx` with mode
  0600 in `UPLOAD_DIR` (`/data/uploads`, the `uploads` Docker volume; outside the repository; the OS
  temp directory in development). It is deleted after a successful import or when the import is
  cancelled. Only one import is pending at a time (a new upload cancels the previous one), and
  pending imports older than 24 hours are discarded with their files on the next upload, which also
  removes any stray file. *(spec + implementation, M4)*
- **The first sheet is read** with `read-excel-file`; `write-excel-file` is a dev dependency used
  only for the test fixture. *(implementation, M4)*
- **Column mapping**: header row (auto-detected), date, optional time, optional description,
  either one signed amount column (negative = withdrawal) or separate withdrawal/deposit columns,
  optional balance, and the statement unit (Rial, default, or Toman; Rial is divided by 10). The
  first mapping is guessed from Persian/English header names. The mapping is remembered (one per
  bank, `blu`) when the user applies it, and re-applied to later files by header text, so
  reordered columns still map. *(owner + implementation, M4)*
- **Parsing**: Jalali (or Gregorian) dates as y/m/d or d/m/y with `/ - .`, compact yyyymmdd,
  Persian/Arabic digits, trailing times and spreadsheet date cells; impossible dates (e.g.
  31 Mehr, 30 Esfand in a common year) are rejected. Amounts accept Persian digits, `,` `٬` `،`
  separators, the Persian decimal mark, currency words, minus signs and parentheses. Blank lines
  and lines with neither a date nor an amount are skipped; lines with only one of them (e.g. a
  totals row) are listed as unreadable and not imported. *(implementation, M4)*
- **Duplicate prevention**: every row's fingerprint is SHA-256 of bank, date, time, direction,
  amount, balance and normalized description, plus its occurrence number among identical rows in
  the same file (so two identical coffees stay distinct while overlapping statements still produce
  the same fingerprints). Fingerprints are unique in `bank_transaction`; known rows are shown as
  "already imported" and skipped. Changing the description column or the unit between imports
  changes fingerprints. *(owner + implementation, M4)*
- **Matching**: withdrawals match recorded expenses of any kind (essential, fun, investment) and
  deposits match recorded incomes, with the same amount to the cent and a date at most ±1 day
  apart, one-to-one, exact dates preferred, earlier-recorded entries first. An entry linked to a
  bank row is never matched again (unique `expense_id`/`income_id`). Matches are applied
  automatically; a wrong match cannot be undone in M4 (delete the entry before importing instead).
  *(spec + implementation, M4)*
- **Categorizing unmatched rows**: withdrawals → essential (with category), fun (optional
  baseline), investment, or transfer between own accounts (stored for duplicate detection,
  otherwise ignored); deposits → income (optional source, defaults to the statement description;
  split as usual) or transfer. Every unmatched row must be categorized before confirming;
  shortcut buttons set all remaining withdrawals to essential or deposits to transfer.
  *(owner + implementation, M4)*
- **Fun withdrawals become coin debt** with the fun formula, priced with today's reference amount
  *including* the incomes created by the same import, and charged as `RECONCILIATION` ledger rows
  (dedupe `fun:<expense>`). The confirmation dialog shows totals per category, the reference
  amount, the total coin cost and the balance afterwards (red when it creates debt). The server
  recomputes everything on confirm and refuses if the total differs from what was shown.
  *(owner + implementation, M4)*
- **Confirming is one transaction** under an advisory lock: all new rows are stored, entries
  created and linked, and the import is marked completed with its counts (audited); the file is
  deleted afterwards. *(implementation, M4)*
- **The sample statement is generated, not committed.** `tests/fixtures/blu-statement.ts` builds a
  fake Blu-like workbook (Persian headers, Jalali dates with Persian digits, Rial, title and totals
  rows) for the tests; `npm run fixture:blu` writes it to the temp directory for manual testing.
  This keeps the repository free of spreadsheet files (all `*.xlsx` stay git-ignored).
  *(implementation, M4)*

## M4 review changes

- **Row fingerprint uses only date, time, signed amount and balance after the transaction.**
  SHA-256 of bank, normalized date, normalized time, the signed amount and the balance exactly
  as printed on the statement (Blu statements are in Rial, so this is the Rial amount), plus the
  occurrence number among identical rows in the same file. It does not depend on the description
  column or the Rial/Toman selector. The raw printed value is used, not a value converted with
  the selector, so changing the selector can never re-import old rows. Mapping a different
  date, time, amount or balance column still changes it. This replaces the M4 fingerprint
  (format tag `v2`; nothing was imported with `v1`). *(owner + implementation, M4 review)*
- **Money entries can be deleted only while their day is unlocked.** Same rule as time entries:
  the entry's date (Tehran) becomes read-only `dayLockHours` (24) after that day ends, using the
  settings in effect on that day. After that, nothing can be deleted; corrections are made with a
  new entry. Entries linked to a bank transaction can never be deleted. The Money list shows a
  lock icon instead of the delete button. *(owner, M4 review)*
- **Deleting a fun purchase never removes its charge.** A compensating `CORRECTION` ledger row
  (refunding the coins, `corrects_id` = the charge, dedupe `reverse:<id>`) is written in the same
  transaction. The `DELETE` audit row records the refund row id and amount. *(owner, M4 review)*
- **Automatic matches can be undone before confirming.** In the categorization step each
  automatic match has an "undo match" button. The row moves to the uncategorized list and must
  be categorized like any unmatched row; "restore match" puts it back. The server receives the
  undone row keys on preview and confirm and treats those rows as unmatched. The entry they had
  matched stays unlinked and is not re-matched to another row in that import. The number of
  undone matches is recorded in the import's audit row. *(owner + implementation, M4 review)*
- **The import audit row counts only matches that were really undone.** `matchesUndone` is the number
  of submitted row keys that had an automatic match in that analysis; keys of rows that were
  unmatched anyway (or already imported) are ignored and not counted. *(implementation, M4 review)*

## Statistics (M5)

- **Aggregation runs in SQL per Tehran day.** Day windows are computed in TypeScript (same
  `startOfDay` as everywhere else) and passed to Postgres as arrays; each completed entry is
  joined to every day window it overlaps and clipped to it, so an entry crossing midnight
  counts on both days. A GiST index on each entry's span (`time_entry_span_idx`, hand-written
  in the M5 migration) finds entries overlapping a range, including ones that started before
  it. Entries never overlap (one timer, checked manual entries), so per-day totals are sums.
  *(implementation, M5)*
- **The running timer is counted as it will be recorded**: a focus session as WORK up to its
  planned end and then as the automatic break (BREAK up to `breakMaxMinutes`, WASTE after), a
  break as BREAK then WASTE, anything else up to now. *(implementation, M5)*
- **UNLOGGED** is the elapsed part of each day not covered by any entry; today is partial and
  future days are empty. *(implementation, M5)*
- **Range switch**: week (Jalali, Saturday to Friday), Jalali month, or a custom Jalali
  range of at most 366 days (reversed bounds are swapped, invalid input falls back to the last
  30 days). Week and month have previous/next navigation and cannot go into the future. The
  range lives in the URL (`?range=month&offset=-1`, `?range=custom&from=…&to=…`).
  *(implementation, M5)*
- **Coins chart**: earned (positive ledger rows) and spent (negative rows) per attributed day,
  exactly like the dashboard card; corrections and refunds count as earned. The balance line is
  the balance at the end of each day (all rows attributed up to that day). *(implementation, M5)*
- **Sessions chart** counts qualifying focus sessions (≥ the day's `minSessionMinutes`) by
  start day, like the dashboard, and the share of them marked "no social media".
  *(implementation, M5)*
- **Sleep chart**: one point per wake-up day, from that day's night sleep, the longest
  completed sleep ending on it that lasts at least `minSleepMinutesForBonus` (naps are left out,
  as for the bonuses). Both series share one axis measured from 18:00 of the previous evening,
  so bedtimes around midnight and morning wake times are continuous. Targets are drawn per day
  from the settings in effect that day. *(implementation, M5)*
- **Top tasks**: up to 8 tasks ranked by linked WORK time inside the selected range (sessions
  clipped to the range; a running session counts up to now, capped at its planned length).
  Done and cancelled tasks are included and labeled. *(implementation, M5)*
- **Heatmap**: WORK hours for one Jalali year (1 Farvardin to the end of Esfand), columns are
  Saturday-first weeks, right to left. Fixed buckets: none, under 2 h, under 4 h, under 6 h,
  6 h or more (fixed so colors mean the same across years). Previous years are reachable with
  `?year=`. On narrow screens it scrolls to today. *(implementation, M5)*
- **Summary cards compare this week so far with the same weekdays of last week** (Saturday to
  today against Saturday to the same weekday a week earlier, whole days), so a partial week is
  not compared with a full one. Cards: work hours, coins earned (spent shown below), waste hours
  (an increase is shown red) and average wake-up time (earlier is shown green).
  *(implementation, M5)*

## PWA and background notifications (M5)

- **Installable PWA**: `app/manifest.ts` (name «سکه», `lang: fa`, `dir: rtl`, standalone,
  dark theme color, 192/512 PNG icons and a maskable icon, Apple touch icon). The PNGs are
  rendered from the coin mark by `scripts/make-icons.mjs` and committed. *(implementation, M5)*
- **Service worker (`public/sw.js`) caches only the offline page and its icon.** Page loads go
  to the network; when it fails, the cached `/offline` page is shown. API calls, server actions
  and assets are never intercepted, so nothing can be written offline and no stale data is
  shown. `/offline` is static HTML with inline styles and no scripts (works under the CSP).
  *(spec + implementation, M5)*
- **Web Push via VAPID** (`web-push` package). `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and
  `VAPID_SUBJECT` come from the environment; without all three, push is off and the settings
  card says so. Malformed keys (e.g. the `.env.example` placeholders) also only turn push off,
  with a warning in the log, instead of stopping the app. *(owner + implementation, M5)*
- **The server schedules the notifications**: a scheduler started from `instrumentation.ts`
  checks the running timer every 15 s and sets a one-off timeout when the next event is closer
  than that. Events: session end (planned end), break end (`breakMaxMinutes` after the break
  started; from then on it is waste), leisure balance reaching zero (not when leisure started
  at or below zero, matching the in-app alert) and each "still on leisure?" check (a
  confirmation moves the next one). *(owner + implementation, M5)*
- **Each event is sent once**: its key (e.g. `session-end:<entry>`, `leisure-check:<entry>:<due
  ms>`) is inserted into `push_delivery` before sending; a second tick, a parallel process or a
  restart finds the key and skips it. Events first noticed more than 5 minutes late (server was
  down) are dropped, as in-tab alerts are. A delivery that fails temporarily is not retried.
  Delivery rows older than 30 days are purged hourly. *(implementation, M5)*
- **Messages go to every subscribed device** with a 10-minute TTL and high urgency.
  Subscriptions the push service reports as gone (404/410) are deleted (audited with reason
  `expired`); other failures increment `failure_count`. *(implementation, M5)*
- **Subscriptions are per device** (`push_subscription`, unique endpoint). Creating, replacing
  keys and deleting are audited with the push-service host and user agent only, never the
  endpoint path or keys. Endpoints must be public HTTPS hosts on the default port (no IP
  literals, localhost or internal names), so a stored subscription cannot make the server call
  internal services. *(implementation, M5)*
- **Settings card**: a per-device switch (takes effect immediately; it is not a versioned
  setting) and a "send test notification" button that sends only to this device. It explains
  when the browser blocks notifications or does not support push (on iPhone: add to the home
  screen first). *(owner + implementation, M5)*
- **No duplicate alerts**: in-tab alerts use the same texts and tags as the pushes. On a
  device with push enabled (remembered in localStorage) the tab plays the sound but skips its
  own notification. In-tab notifications are shown through the service worker when one is
  active, which also makes them work on Android Chrome. *(implementation, M5)*

## Polish (M5)

- **Every app page has a loading skeleton (`loading.tsx`), an error state (`(app)/error.tsx`
  with retry, plus `global-error.tsx`) and a not-found page.** Empty lists use one shared
  `EmptyState` component. *(implementation, M5)*
- **Animations**: one short page entrance (`(app)/template.tsx`) and fade-ins for empty states
  and cards; Framer Motion and Recharts follow the OS "reduce motion" setting.
  *(implementation, M5)*
- **Accessibility basics**: skip link to the main content, `aria-current` on navigation and
  tab links, visible focus rings on custom links, labeled charts (`role="img"` with a Persian
  description), labeled heatmap cells and legend, `aria-live` status on the push switch.
  *(implementation, M5)*

## Deployment behind an existing reverse proxy

- **Second supported deployment mode: host Nginx terminates TLS, Caddy stays in the stack.**
  `docker-compose.behind-proxy.yml` (an override on top of `docker-compose.yml`) replaces Caddy's
  ports with `127.0.0.1:${CADDY_HOST_PORT:-8088}:80` (`ports: !override`, so 80/443 are never
  published) and mounts `Caddyfile.behind-proxy`, which serves plain HTTP for `DOMAIN` with
  `auto_https off`. Caddy is kept rather than pointing Nginx at the app, so the proxy secret, the
  `X-Forwarded-*` handling and the security headers stay in one place for both modes and the app
  sees identical requests. The default standalone mode is unchanged. `DOMAIN` is reused for the
  site name (no new variable). *(owner + implementation, behind-proxy)*
- **Forwarding headers are trusted only from the Docker host gateway and loopback.** The override
  pins the `web` network to `SEKKE_WEB_SUBNET` / `SEKKE_WEB_GATEWAY` (default `172.31.250.0/24`,
  gateway `.1`) because connections from the host to the published port reach Caddy from that
  gateway; Caddy's `servers > trusted_proxies static` lists that `/32`, `127.0.0.1/32` and `::1/128`
  (not `private_ranges`, which would include the app container and any LAN). With
  `trusted_proxies_strict` the client IP is read from the right of `X-Forwarded-For`, and Caddy
  passes the app exactly one address (`header_up X-Forwarded-For {client_ip}`), because the app's
  rate limiter uses the last entry and would otherwise see the gateway for everyone. Untrusted
  sources get `X-Forwarded-*` replaced as in standalone mode. Any process on the host can reach the
  loopback port; this mode trusts the host, like the Nginx running on it.
  *(owner + implementation, behind-proxy)*
- **The proxy secret and all security headers are unchanged in this mode.** Caddy still overwrites
  `X-Sekke-Proxy-Auth` and sends HSTS, `nosniff`, `X-Frame-Options`, `Referrer-Policy` and removes
  `Server`; the CSP still comes from the app. Nginx must not add them again. *(owner, behind-proxy)*
- **CSRF origin behind Nginx.** The app builds the request origin from `X-Forwarded-Proto` /
  `X-Forwarded-Host` (only with the proxy secret), so with Nginx sending `https` and the public host
  the origin is `https://DOMAIN`; `APP_URL=https://DOMAIN` is accepted as well. The logic moved to a
  pure `publicRequestOrigin` in `src/lib/auth/shared.ts` (unit-tested), which now uses only the
  first value of a comma-joined header and ignores protocols other than `http`/`https` and
  malformed hosts. *(implementation, behind-proxy)*
- **Example Nginx site** (`deploy/nginx/sekke.conf.example`): HTTP → HTTPS redirect, `proxy_pass
  http://127.0.0.1:8088`, `Host` / `X-Forwarded-Host` = `$host`, `X-Forwarded-Proto` = `$scheme`,
  `X-Forwarded-For` = `$remote_addr` (overwritten, never appended), client copies of
  `X-Sekke-Proxy-Auth` cleared, WebSocket upgrade via a prefixed `map`, `client_max_body_size 20m`,
  `proxy_buffering off` for streamed responses, `listen 443 ssl http2` (works on Ubuntu's Nginx 1.18
  and 1.24; newer versions print a deprecation warning). Certificates come from
  `certbot certonly --nginx` with a reload deploy hook. Cloudflare records must be DNS only (grey
  cloud) so the HTTP-01 challenge and the real client IPs reach the server.
  *(owner + implementation, behind-proxy)*
- **Port guard is a Node script** (`scripts/check-compose-ports.mjs`, unit-tested) instead of the
  `jq` one-liner, so it runs the same locally on Windows and in CI. Standalone: only `caddy` may
  publish ports. With `--loopback-only` (used for the merged override config) every published port
  must also be bound to `127.0.0.1`. The local Docker checks now also include
  `docker compose -f docker-compose.yml -f docker-compose.behind-proxy.yml config --quiet` and the
  loopback-only guard. *(owner + implementation, behind-proxy)*

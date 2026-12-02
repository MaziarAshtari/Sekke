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

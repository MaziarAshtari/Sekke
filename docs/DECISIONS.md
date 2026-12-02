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

# Project memory

The whole picture in one read, so agents do not have to scan the code. Keep it current: any change
to architecture, data, commands, routes, or conventions updates this file in the same change.
Last updated: 2026-12-04.

## What it is

A local job-application bot for one user on one machine. It reads the user's CV, searches remote
job boards, filters and scores jobs with an LLM, and applies with a real browser (Playwright),
stopping for the user when it needs them. A local web dashboard runs and schedules all of it.

## How a run flows

```
cv.pdf + instructions.txt
  profile  src/profile/extract.ts   LLM → data/profile.json + data/criteria.json (cached by CV hash)
  search   src/sources/*.ts         job boards → jobs table (APIs; LinkedIn guest; Indeed/Toptal via browser;
                                    YC/Wellfound role pages; HN thread; Greenhouse/Lever/Ashby per company;
                                    Adzuna/Jooble/Findwork with keys). Registry + setup state: sources/index.ts
  filter   src/filter/*.ts          deterministic rules: remote, type, location, rate, applicants, AI-training gigs
  match    src/match/matcher.ts     LLM score 0–100 + reasons → matches table
  cv       src/cv/tailor.ts         optional tailored CV PDF per job → data/cvs/<job>/
  apply    src/apply/*.ts           browser fills forms (LLM maps fields), cover letter, asks before submit
  report   src/report.ts
```

`src/pipeline.ts` wires these steps; `src/cli.ts` (commander) exposes them as `jobbot <command>`:
`profile`, `search`, `match`, `apply`, `cv`, `run` (all steps), `report`, `dashboard`,
`service install|uninstall|status`, `password reset`, `login <yc|wellfound|linkedin|indeed>` (sign in
once in the bot's browser; also a dashboard run from Settings → Job sites; never scheduled).

## Processes

- **Dashboard** (`jobbot dashboard`, port 4310): `src/dashboard/server.ts` (plain `node:http`, a
  route table of `[method, regex, handler, flags?]`), static page in `src/dashboard/public/`
  (vanilla JS SPA `app.js`, `app.css`, `index.html`, hash routes `#/overview|jobs|runs|schedules|settings`;
  Settings sub-pages `#/settings` (General; `#/settings/cv` scrolls to the CV), `#/settings/sites` (sign-ins, API keys, company boards), and `#/settings/security`).
- **Runs**: the dashboard never runs bot code in-process. `src/runner/runs.ts` (`RunManager`) spawns
  `node src/cli.ts <command>` as a child, streams its output over SSE, relays "questions" (the bot
  asks on stdin) to the page, and stores logs. **One run at a time** (`RunBusyError`); terminal runs
  hold `data/run.lock` (`src/runner/lock.ts`).
- **Schedules**: `src/runner/scheduler.ts` (croner). A schedule that fires while busy, or without a
  CV, is recorded as a skipped run. Scheduled runs never ask questions.
- **Background service (macOS)**: `src/service.ts` installs a launchd agent `com.jobbot.node-service`
  that runs the dashboard through `~/Applications/JobBot Node Service.app` (so macOS shows that
  name). Crash restart only; graceful SIGTERM stops the active run first.
- **Notifications**: `src/notify.ts` (osascript) when an interactive run waits for an answer.

## Data (`data/`, gitignored; override with `JOBBOT_DATA_DIR`)

- `state.sqlite` (`src/store/state.ts`, `StateStore`): `jobs`, `matches`, `applications`,
  `rejections`, `notes`, profile hash. `queryMatches()` does server-side filter, sort, search, paging.
- `jobbot.sqlite` (`src/store/control.ts`, `ControlStore`): `settings` (key `run` = `RunSettings`,
  key `auth` = password hash + lock policy, key `sources` = API keys + company slugs
  (`src/sources/settings.ts`, masked to the page), key `logins` = last sign-in check per site),
  `schedules`, `runs` (with logs).
- `profile.json`, `criteria.json` (editable), `cvs/`, `cover-letters/`, `screenshots/`,
  `browser-profile/` (persistent Playwright login), `logs/dashboard.log`.
- Project folder: `cv.pdf` (uploaded from Settings or copied in; `resume.pdf` also accepted),
  `instructions.txt`, `.env` (`ANTHROPIC_API_KEY`, `JOBBOT_PROVIDER`, `JOBBOT_MODEL`, Ollama vars).

## Dashboard security model

- `guard()`: Host must be `127.0.0.1:<port>`/`localhost:<port>`, cross-origin refused, writes must
  be `application/json` (only `PUT /api/cv` also takes `application/pdf`). This is the CSRF and
  DNS-rebinding defence; keep it on every route.
- Optional password (`src/dashboard/auth.ts`): scrypt hash in `ControlStore`; in-memory sessions; the
  tab keeps its token in `sessionStorage` and sends `Authorization: Bearer`; `/api/file` and the SSE
  route accept `?t=`. Sessions end on idle (policy), 3 min without requests, lock, password change,
  or restart. Sensitive routes need a 5-minute "confirm" window (`403 code: confirm`). Login
  throttled after 5 failures.
  Page-side deterrents (not a boundary): `body.booting` hides the shell until auth is known; a locked
  tab empties `#view`; tampering with `#lock` reloads; a `debugger`-timing check locks the tab while
  developer tools are open unless `JOBBOT_ALLOW_DEVTOOLS=true` (`devtoolsAllowed` in `GET /api/auth`). Error codes: `locked` 401, `bad_password` 401, `confirm` 403,
  `throttled` 429, `no_cv` 409.
- Files are only served from `data/screenshots`, `data/cover-letters`, `data/cvs`.

## LLM

`src/llm/` has `anthropic.ts` (default model in `src/config.ts`) and `ollama.ts`, behind one `LLM`
interface (`src/llm/types.ts`). Run settings (Settings page) choose provider and model per run.

## Conventions

- TypeScript run directly by Node (type stripping; imports use `.ts`). ESM. zod at every boundary.
- Tests in `tests/*.test.ts` (vitest), fakes in `tests/fakeBot.ts` and `tests/helpers.ts`; the
  dashboard is tested over real HTTP on port 0.
- `pnpm check` = `tsc --noEmit` + `oxlint` + `oxfmt --check` + `vitest run`; zero warnings.
- User-facing copy: plain, sentence case, says what happens ("Back in the queue", not jargon).
- Feature work: spec → plan → tasks with checkboxes (see `AGENTS.md`). Milestones: `docs/roadmap.md`.

## Gotchas

- `node:sqlite` is used directly (no native addon). WAL mode, so a terminal and the dashboard can
  share the databases.
- `tests/fixtures` are byte-exact captures and excluded from oxfmt (it rewrote HTML attributes once).
- Keyed sources must never put the request URL in errors: Adzuna/Jooble carry the key in it.
- Jooble ids are 64-bit; they are kept as strings before JSON parsing.
- The page is plain JS with no build; event handling is delegated (`document` click/change/submit
  listeners dispatch on `data-*` attributes).
- `findCv` looks for `cv.pdf`, `resume.pdf`, `CV.pdf`, `Resume.pdf` in the project folder, in that order.
- Background tabs get throttled timers: the 8 s summary poll can slow to once a minute, which is why
  the session heartbeat expiry is 3 minutes.

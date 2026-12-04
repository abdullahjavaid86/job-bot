# More Platforms Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking. Tick each box as soon as its step is done.

**Goal:** Nine new job sources, dashboard configuration for keys and company boards, and a one-time sign-in flow for login sites.

**Architecture:** Each source is one file in `src/sources/` implementing `JobSource`, with exported pure mappers tested from fixtures. Configuration lives in `ControlStore` (`sources`, `logins` keys) and reaches sources through the options object `allSources()` already takes. Sign-in is a new run task (`login`) so it shares the browser lock, the question relay, and notifications.

**Tech Stack:** Node 24, zod, Playwright (sign-in only), vitest.

**Spec:** `docs/superpowers/specs/2026-12-04-more-platforms-design.md`

## Global Constraints

- Source names: `ycombinator`, `hackernews`, `wellfound`, `greenhouse`, `lever`, `ashby`, `adzuna`, `jooble`, `findwork`. Job ids `<name>:<external id>`.
- No new dependencies. HTTP through `fetchText`/`fetchJson` (20 s timeout).
- Login sites: `yc`, `wellfound`, `linkedin`, `indeed`. No site passwords stored.
- Slugs `^[a-z0-9][a-z0-9-]{0,62}$`, max 50 per board. Secrets never leave the server unmasked.
- `pnpm check` green after every task.

## Review Focus

- A keyed source with a wrong key: the run log must say "Adzuna rejected the key (HTTP 401)", not a stack trace, and other sources continue.
- A company slug that does not exist (404): one warning naming the company, the rest of that board continues.
- HN comments that are replies, deleted (`text: null`), or have no `|` header: skipped, never a crash.
- Wellfound 403 (bot check): warning, partial results kept.
- Saving the Job sites form without touching a secret must keep it (absent ≠ cleared).

---

### Task 1: Settings storage

**Files:** Create `src/sources/settings.ts`; Modify `src/store/control.ts`; Test `tests/sourceSettings.test.ts`

**Interfaces — produces:**

- `SourceSettings` (zod) with the shape in the spec; `ADZUNA_COUNTRIES`.
- `maskSourceSettings(s): MaskedSourceSettings`; `applySourcePatch(s, patch: unknown): SourceSettings` (throws ZodError).
- `LoginSite = "yc" | "wellfound" | "linkedin" | "indeed"`; `LoginStatus = { signedIn: boolean; checkedAt: string }`.
- `ControlStore.getSourceSettings()`, `setSourceSettings(s)`, `getLogins(): Partial<Record<LoginSite, LoginStatus>>`, `setLogin(site, status)`.

- [x] Step 1: Tests: defaults; masking shows `last4` only; patch sets, keeps (absent), clears (`null`); bad slug, >50 slugs, unknown key, bad country rejected; damaged JSON reads as defaults; logins round-trip.
- [x] Step 2: Implement; tests pass.

### Task 2: Keyless HTTP sources (YC, HN, Wellfound, Greenhouse, Lever, Ashby)

**Files:** Create `src/sources/{ycombinator,hackernews,wellfound,boards}.ts`, `src/sources/roles.ts`, fixtures in `tests/fixtures/sources/`; Test `tests/sources2.test.ts`

**Interfaces — produces:** per source `parse…`/`map…` pure functions and a `JobSource`; boards export `greenhouseSource(slugs)`, `leverSource(slugs)`, `ashbySource(slugs)`; `rolesFor(keywords, site): string[]`.

- [x] Step 1: Capture trimmed live fixtures (YC list + job page, HN story + items, Wellfound role + job page, one board each).
- [x] Step 2: Tests: each mapper yields a valid `Job` (`Job.parse`), correct id, work mode, employment type, salary text, apply URL; HN header parsing and skips; Wellfound company from parent; `rolesFor` mapping; board 404 → warning and continue.
- [x] Step 3: Implement; tests pass.

### Task 3: Keyed sources (Adzuna, Jooble, Findwork)

**Files:** Create `src/sources/keyed.ts` (one module: the three share the key-safe fetch); Test `tests/sources2.test.ts`

- [x] Step 1: Tests with documented-shape fixtures: mapping; request URL/headers/body built correctly (injected fetch); 401/403 → "rejected the key" message.
- [x] Step 2: Implement; tests pass.

### Task 4: Registry and configuration wiring

**Files:** Modify `src/sources/index.ts`, `src/pipeline.ts`, `src/dashboard/server.ts`; Test `tests/sources2.test.ts`, `tests/dashboard.test.ts`

**Interfaces — produces:** `allSources(opts: { dataDir; headless; settings: SourceSettings })`; `sourceCatalog(settings)` → `{ name, needsBrowser, setup: "ready" | "needs_key" | "needs_companies" }[]`; routes `GET/PUT /api/sources/settings` (PUT sensitive).

- [x] Step 1: Tests: unconfigured sources skipped silently, error when named; catalog `setup` states; routes mask, merge, validate (400), confirm when password set.
- [x] Step 2: Implement; tests pass.

### Task 5: Sign-in task

**Files:** Create `src/login.ts`; Modify `src/runner/tasks.ts`, `src/cli.ts`; Test `tests/login.test.ts`, `tests/control.test.ts`

**Interfaces — produces:** `LOGIN_SITES: Record<LoginSite, { label; signInUrl; checkUrl }>`; `looksSignedOut(url: string): boolean`; task `{ command: "login", site }`, `TASK_LABELS.login`, `taskArgs` → `["login", site]`; `/api/meta` commands exclude `login`.

- [x] Step 1: Tests: `taskArgs`; `looksSignedOut` for each site's sign-in redirect shapes; meta excludes login; scheduler cannot be given a login task (schema).
- [x] Step 2: Implement the CLI command (browser, ask, check, `setLogin`); tests pass.
- [x] Step 3: Live check of the signed-out redirect for each site in a fresh profile.

### Task 6: Dashboard Job sites page

**Files:** Modify `src/dashboard/public/app.js`, `app.css`

- [x] Step 1: `#/settings/sites` sub-page: sign-in list with status and Sign in buttons, API keys form, company boards form.
- [x] Step 2: Run form source chips mark unconfigured sources.
- [x] Step 3: `pnpm check` passes.

### Task 7: Verify and document

- [x] Step 1: Live smoke search for each keyless source (`jobbot search --sources …` against a data copy).
- [x] Step 2: Browser check of the Job sites page (save keys, masked display, slugs, Sign in starts a run), 390 px.
- [x] Step 3: README (platform table, setup), `.env.example` untouched, `docs/memory.md`, `docs/roadmap.md`.

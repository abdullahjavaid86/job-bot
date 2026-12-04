# Password Protection Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking. Tick a box in this file as soon as its step is done; this file is the task tracker.

**Goal:** Optional dashboard password with per-tab unlock, idle lock, focus lock, and password re-entry for sensitive changes.

**Architecture:** A dependency-free `src/dashboard/auth.ts` (scrypt hashing, in-memory sessions with an injectable clock, login throttle) plugged into the existing route table in `src/dashboard/server.ts` as a check before each `/api/*` handler. The password hash lives in `ControlStore`'s `settings` table under `auth`. The vanilla JS page keeps its token in `sessionStorage`.

**Tech Stack:** Node 22+ (`node:crypto`, `node:sqlite`), zod, vanilla JS, vitest.

**Spec:** `docs/superpowers/specs/2026-12-04-password-protection-design.md`

## Global Constraints

- No new dependencies. scrypt params N=16384, r=8, p=1, salt 16 bytes, key 64 bytes.
- Password length 8–200. Idle minutes 0–1440 (default 15, 0 = never). Focus grace 0–600 s (default 30). Focus lock default off. Sudo window 5 min. Heartbeat expiry 3 min. Sweep every 30 s. Throttle: 5 free failures, then 30 s doubling, cap 15 min.
- Error bodies: `{ error, code }` with codes `locked` (401), `confirm` (403), `throttled` (429, plus `retryAfter` seconds), `bad_password` (401).
- With no password set, every existing test and behaviour is unchanged.
- `pnpm check` passes with zero warnings after every task.

## Review Focus

- A token in a reloaded tab: reload must stay unlocked (sessionStorage survives), not show the lock screen.
- Background polling must not keep an idle session alive (only `/api/auth/activity` and non-GET requests count).
- Changing the password while two tabs are open: the other tab must be locked on its next request.
- The live-log `EventSource` must be closed when its session ends, not keep streaming.
- `jobbot password reset` while the dashboard runs: the next request must treat protection as off.

---

### Task 1: Auth core module

**Files:**

- Create: `src/dashboard/auth.ts`
- Test: `tests/auth.test.ts`

**Interfaces:**

- Produces:
  - `AuthPolicy` (zod): `{ idleMinutes: number, lockOnBlur: boolean, blurGraceSeconds: number }` with the defaults above.
  - `StoredAuth = AuthPolicy & { hash: string }`.
  - `hashPassword(pw: string): Promise<string>`, `verifyPassword(pw: string, stored: string): Promise<boolean>`.
  - `class Sessions(now?: () => number)`: `create(): string`, `get(token, policy, opts: { activity: boolean }): Session | null` (null = missing or expired; expired ones are dropped), `revoke(token)`, `revokeAll()`, `confirm(token)`, `confirmed(token): boolean`, `attachStream(token, close: () => void)`, `sweep(policy)`.
  - `class LoginThrottle(now?)`: `check(): number` (seconds to wait, 0 = allowed), `fail()`, `succeed()`.

- [x] Step 1: Tests: hash round-trip and wrong password; stored format starts `scrypt$16384$8$1$`; malformed stored string returns false. Sessions: idle expiry at `idleMinutes`, no idle expiry when 0, heartbeat expiry at 3 min even when idle is 0, GET-style `get(..., {activity:false})` does not extend idle, revoke closes attached streams, sudo window ends at 5 min. Throttle: 5 failures allowed, 6th waits 30 s, then 60 s, cap 900 s, success resets.
- [x] Step 2: Run `pnpm vitest run tests/auth.test.ts`; expect failures (module missing).
- [x] Step 3: Implement `src/dashboard/auth.ts`.
- [x] Step 4: Run the test file; expect pass.

### Task 2: Store the auth value

**Files:**

- Modify: `src/store/control.ts` (next to `getSettings`)
- Test: `tests/control.test.ts`

**Interfaces:**

- Consumes: `StoredAuth` from Task 1.
- Produces: `ControlStore.getAuth(): StoredAuth | null`, `ControlStore.setAuth(value: StoredAuth | null): void`.

- [x] Step 1: Tests: null by default; set then get; set(null) removes; `updateSettings({ auth: … })` throws (strict schema) and does not touch the auth row; an invalid stored JSON reads as null.
- [x] Step 2: Implement with the `settings` table key `auth`.
- [x] Step 3: Run `pnpm vitest run tests/control.test.ts`; expect pass.

### Task 3: Server enforcement and auth routes

**Files:**

- Modify: `src/dashboard/server.ts`
- Test: `tests/dashboard.test.ts`

**Interfaces:**

- Consumes: Tasks 1–2.
- Produces: the routes in the spec's API table. `HttpError(status, message, code?)`. `Route` gains an optional 4th element `{ sensitive?: true; open?: true; queryToken?: true }`. `DashboardHandle.close()` also stops the sweep timer.

- [x] Step 1: Tests: with no password every route works as before; set password returns a token; without token `/api/summary` → 401 `locked`; with token → 200; wrong login → 401 `bad_password`; 6th wrong login → 429 with `retryAfter`; lock ends the session; change password ends other sessions; remove needs `current`; `PUT /api/settings` → 403 `confirm` until `/api/auth/confirm`; `/api/file?t=` works and header-less `/api/file` without `t` → 401; `/api/runs/:id/events?t=` accepted; `GET /api/auth` reports `unlocked`.
- [x] Step 2: Implement: auth check in `handleRequest` after `guard`; sensitive flag on `PUT /api/settings`, `PUT /api/criteria`, schedule `POST`/`PUT`/`DELETE`, `PUT /api/auth/policy`; `queryToken` on `/api/file` and `/api/runs/:id/events`; stream registration in `streamRun`; 30 s `setInterval(...).unref()` sweep.
- [x] Step 3: Run `pnpm vitest run tests/dashboard.test.ts`; expect pass.

### Task 4: Terminal reset and private notifications

**Files:**

- Modify: `src/cli.ts`
- Test: `tests/notify.test.ts` (message builder)

**Interfaces:**

- Produces: `jobbot password reset`; `waitingNotice(runId: number, port: number, question: string, private: boolean): Notice` exported from `src/notify.ts`.

- [x] Step 1: Test: `waitingNotice` with `private=true` omits the question; with `false` keeps "Answer at URL: question".
- [x] Step 2: Implement; dashboard `onQuestion` passes `control.getAuth() !== null`.
- [x] Step 3: `pnpm check` passes.

### Task 5: Page: lock screen, token handling, timers, Settings panel

**Files:**

- Modify: `src/dashboard/public/app.js`, `src/dashboard/public/app.css`, `src/dashboard/public/index.html`

**Interfaces:**

- Consumes: the API from Task 3.
- Produces (page-internal): `auth = { enabled, policy, token }`, `authedUrl(url)`, `showLock()`, `promptConfirm(): Promise<boolean>`, `lockNow()`.

- [x] Step 1: `api()` sends the bearer token; 401 `locked` → `showLock()` and reject; 403 `confirm` → `promptConfirm()` then retry once.
- [x] Step 2: Lock screen (full-screen form, error text, throttle countdown); unlocking stores the token, restarts polling, re-renders the route.
- [x] Step 3: Activity tracking (pointer, key, scroll, throttled to 30 s) and the local idle timer; focus lock with grace (`blur` / `visibilitychange`, cancelled by `focus`).
- [x] Step 4: `authedUrl` on every `/api/file` link and image and the `EventSource` URL.
- [x] Step 5: Settings "Password and lock" panel (set / change / remove; idle minutes; focus lock and grace) and a "Lock now" rail button shown only when enabled.
- [x] Step 6: `pnpm check` passes.

### Task 6: Docs and browser verification

**Files:**

- Modify: `README.md`, `docs/memory.md`

- [x] Step 1: README: Dashboard section explains the password, what it does not protect, and `jobbot password reset`.
- [x] Step 2: Headless browser check on a copy of the data: set password → reload stays unlocked → new tab asks → wrong password message → idle lock (policy 1 min, clock shortened via short idle) → focus lock → confirm dialog on saving settings → change and remove password. No console errors, no horizontal overflow at 390 px.
- [x] Step 3: Update `docs/memory.md` and `docs/roadmap.md`.

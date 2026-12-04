# Lock Hardening Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking. Tick each box as soon as its step is done.

**Goal:** No dashboard flash before the lock screen, nothing usable behind it, and no use with developer tools open (unless overridden).

**Architecture:** One server option (`allowDevtools`) surfaced in `GET /api/auth`; the rest is in the page: a `booting` body class, a cleared view on lock, a `MutationObserver` guard, and a `debugger`-timing check.

**Tech Stack:** Node, vanilla JS, vitest, Playwright (CDP for the devtools simulation).

**Spec:** `docs/superpowers/specs/2026-12-04-lock-hardening-design.md`

## Global Constraints

- Env: `JOBBOT_ALLOW_DEVTOOLS=true` (exact string) enables the override.
- Detection interval 1000 ms, threshold 100 ms. Lock message: "Developer tools are open. Close them, then unlock."
- Applies only when a password is set.

## Review Focus

- A page load with no password must show the dashboard after one request, not stay hidden.
- After unlocking, the observer must stop (normal UI changes must not reload).
- The `debugger` statement must never run when no password is set or the override is on.

---

### Task 1: Server option

**Files:** Modify `src/dashboard/server.ts`, `src/cli.ts`; Test `tests/dashboardAuth.test.ts`

- [x] Step 1: Test: `GET /api/auth` has `devtoolsAllowed: false` by default and `true` with `allowDevtools: true`.
- [x] Step 2: Add `DashboardOptions.allowDevtools?: boolean`; cli passes `process.env.JOBBOT_ALLOW_DEVTOOLS === "true"`.
- [x] Step 3: Tests pass.

### Task 2: Page

**Files:** Modify `src/dashboard/public/index.html`, `app.js`, `app.css`

- [x] Step 1: `booting` class on `<body>`, removed by `boot()` once it has decided.
- [x] Step 2: `showLock()` clears `#view` and banners; tamper observer started in `showLock()`, stopped in `unlock()`.
- [x] Step 3: `watchDevtools()` interval with the `debugger` timing; `devtoolsOpened()` locks with the message.
- [x] Step 4: `pnpm check` passes.

### Task 3: Verify and document

- [x] Step 1: Browser checks from the spec's Testing section (CDP pause; override via a second dashboard on another port).
- [x] Step 2: README, `.env.example`, `docs/memory.md`, `docs/roadmap.md` (M5).

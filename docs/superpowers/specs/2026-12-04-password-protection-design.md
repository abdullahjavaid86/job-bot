# Dashboard password protection: design

Date: 2026-12-04 · Milestone M1 · Plan: `docs/superpowers/plans/2026-12-04-password-protection.md`

## Goal

An optional password for the dashboard. With no password set, the dashboard behaves exactly as
today. With one set:

1. Every tab asks for the password when it first opens the dashboard (per tab, like
   `sessionStorage`: a reload keeps the tab unlocked, a new tab or a reopened browser asks again).
2. It locks after a configurable time without user activity (default 15 minutes, 0 = never).
3. Optionally it locks when the window loses focus or the tab is hidden, after a grace period
   (default off, 30 seconds grace), so switching tabs to paste a cover letter does not lock at once.
4. Sensitive changes ask for the password again, then stay allowed for 5 minutes
   (like `sudo`): run settings, search criteria, schedules (create, edit, delete), the CV upload,
   and the security settings themselves.

## Non-goals

- Encrypting `data/` or `.env`. Anything running as the same macOS user can still read them, and
  the `jobbot` terminal commands do not ask for the password. The README says so.
- Multiple users, usernames, password recovery by email.

## Threat model

Someone at the unlocked computer opens or uses the dashboard. Other local software is out of scope
(it can read the database directly). The existing guard (loopback Host, same origin, JSON-only
writes) still applies to every request.

## Design

**Storage.** `ControlStore` keeps one JSON value in the existing `settings` table under the key
`auth`: `{ hash, idleMinutes, lockOnBlur, blurGraceSeconds }`. `PUT /api/settings` only touches the
`run` key, so it can never write the hash. No row means no password.

**Hash.** `scrypt` from `node:crypto` (N=16384, r=8, p=1, 16-byte random salt, 64-byte key),
stored as `scrypt$16384$8$1$<salt b64>$<key b64>`, compared with `timingSafeEqual`. Passwords are
8–200 characters. No new dependency.

**Sessions.** In memory in the dashboard process (a restart locks every tab). A login returns a
random 32-byte token. The tab keeps it in `sessionStorage` and sends `Authorization: Bearer <token>`.
Two routes that the browser itself requests (`EventSource` for the live log, `/api/file` links and
images) take the token as `?t=` instead; tokens are short-lived and revoked on lock, so a copy in
browser history is useless later.

A session expires when any of these is true:

- no user activity for `idleMinutes` (activity = `POST /api/auth/activity`, sent at most every
  30 s while the user types, clicks, or scrolls, plus any non-GET request; background polling does
  not count),
- no request at all for 3 minutes (the tab was closed; open tabs poll every 8 s),
- the user locked it, changed or removed the password (all sessions end), or the process restarted.

Expired sessions are swept every 30 s; their open live-log streams are closed.

**Sudo window.** `POST /api/auth/confirm {password}` marks the session confirmed for 5 minutes.
Sensitive routes answer `403 {code: "confirm"}` outside that window; the page asks for the password
and retries the request once.

**Login throttle.** After 5 wrong passwords in a row, logins are refused for 30 s, doubling per
further failure, capped at 15 minutes (`429 {code: "throttled", retryAfter}`). A correct password
resets it. Held in memory.

**API.**

| Route                       | Auth             | Body → result                                                        |
| --------------------------- | ---------------- | -------------------------------------------------------------------- |
| `GET /api/auth`             | open             | `{ enabled, unlocked, policy }` (`unlocked` checks the sent token)   |
| `POST /api/auth/login`      | open             | `{password}` → `{token}`; 401 wrong, 429 throttled                   |
| `POST /api/auth/lock`       | token            | ends this session                                                    |
| `POST /api/auth/activity`   | token            | marks user activity                                                  |
| `POST /api/auth/confirm`    | token            | `{password}` → opens the sudo window                                 |
| `PUT /api/auth/password`    | token if enabled | `{current?, next}` → `{token}`; sets or changes, ends other sessions |
| `DELETE /api/auth/password` | token            | `{current}`; turns protection off, ends all sessions                 |
| `PUT /api/auth/policy`      | token + sudo     | `{idleMinutes?, lockOnBlur?, blurGraceSeconds?}`                     |

Every other `/api/*` route returns `401 {code: "locked"}` without a valid session when a password
is set. Static files (`/`, `/app.js`, `/app.css`) stay open; they hold no data.

**Page.**

- On load the page calls `GET /api/auth`. If protection is on and the tab is not unlocked, it
  shows a full-screen lock form instead of the dashboard and pauses polling.
- A 401 `locked` from any request shows the lock screen; after unlocking, the current page reloads.
- A 403 `confirm` opens a password dialog, then retries the original request.
- The idle timer and the focus timer run in the page too, so it locks on time even if no request
  is made.
- Settings get a "Password and lock" panel: set, change, or remove the password; lock after
  N minutes; lock when the window loses focus and its grace period; a "Lock now" button in the
  sidebar.

**Notifications.** When a password is set, the macOS "waiting for you" notification leaves out
the question text (it can contain job details) and only says a run is waiting.

**Terminal.** `jobbot password reset` removes the password (for a forgotten one). A running
dashboard sees the change on the next request.

## Testing

Unit tests for hashing, the session and throttle rules (with an injected clock), and the
`ControlStore` auth value. Server tests for each route, the 401 / 403 / 429 codes, the `?t=` routes,
sudo expiry, and that `PUT /api/settings` cannot write `auth`. A headless browser check of the lock
screen, idle lock, focus lock, the confirm dialog, and set / change / remove.

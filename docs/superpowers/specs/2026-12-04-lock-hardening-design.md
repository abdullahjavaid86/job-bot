# Lock hardening: design

Date: 2026-12-04 · Milestone M5 · Plan: `docs/superpowers/plans/2026-12-04-lock-hardening.md`

## Goal

With a password set:

1. No flash of the dashboard before the lock screen on page load.
2. Nothing readable behind the lock screen, and tampering with it (removing or hiding the overlay,
   removing `inert`) reloads the page.
3. The dashboard stops working while browser developer tools are open, unless
   `JOBBOT_ALLOW_DEVTOOLS=true` is set for the dashboard process (development).

## Honest limits

The security boundary is the server: a locked tab has no valid token, so every `/api` request is
refused. Items 2 and 3 are deterrents. Developer tools cannot be detected reliably by a page;
anyone can bypass a client-side check (for example by deactivating breakpoints). The README says so.

## Design

**No flash.** `<body class="booting">` hides `.shell` (`visibility: hidden`) until `boot()` knows
whether to show the dashboard or the lock screen. With no password the delay is one local request.

**Nothing behind the lock.** `showLock()` empties `#view`, the CV banner, and the ask banner, and
closes the sheet. `unlock()` re-renders the route. While locked, a `MutationObserver` watches
`#lock` (removed, or `hidden` / `style` / `class` changed) and `.shell` (`inert` removed); any of
these reloads the page, which comes back locked because the token is gone.

**Developer tools.** Detection by `debugger` timing: once a second, time a `debugger` statement.
It only pauses when developer tools are open, so a gap over 100 ms means they are. No false
positives from zoom, side panels, or window size (which is why the window-size heuristic is not
used). On detection: end the session (`/api/auth/lock`), show the lock screen with
"Developer tools are open. Close them, then unlock." Unlocking with them still open locks again
at the next check.

Applies only when a password is set (without one, anyone can use the dashboard anyway).

**Override.** `JOBBOT_ALLOW_DEVTOOLS=true` (env or `.env`) → `DashboardOptions.allowDevtools` →
`GET /api/auth` returns `devtoolsAllowed: true` → the page skips the check.

## Testing

Server: `/api/auth` reports `devtoolsAllowed` from the option. Browser (CDP `Debugger.enable`
makes `debugger` pause like open developer tools): detection locks the tab and ends the server
session; with the override it does not. Load with a slowed `/api/auth`: the shell stays hidden.
Removing `#lock` or un-hiding it reloads; a tab locked after use has an empty `#view`.

# Settings Sections Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking. Tick each box as soon as its step is done.

**Goal:** Settings becomes two sub-pages: General and Password and security.

**Architecture:** Page-only change in `src/dashboard/public/`: `viewSettings` reads the sub-path from the hash and renders either the general panels or `securityPanel()`, under a shared sub-navigation.

**Tech Stack:** vanilla JS, CSS.

**Spec:** `docs/superpowers/specs/2026-12-04-settings-sections-design.md`

## Global Constraints

- Routes: `#/settings` and `#/settings/cv` → General; `#/settings/security` → security; anything else under settings → General.
- Sub-nav labels: "General", "Password and security" with a state tag "On" / "Off".
- No server change; `pnpm check` stays green.

## Review Focus

- The CV redirect (`#/settings/cv`) must still land on and focus the CV panel.
- Setting or removing the password re-renders the security panel and the "On"/"Off" tag.
- The sidebar Settings item stays current on `#/settings/security`.

---

### Task 1: Sub-pages

**Files:**

- Modify: `src/dashboard/public/app.js` (`viewSettings`, `authForm`), `src/dashboard/public/app.css`

- [x] Step 1: `settingsSection(): "general" | "security"` from `location.hash`; `settingsNav(section)` renders the two links with `aria-current` and the On/Off tag.
- [x] Step 2: `viewSettings` renders the nav plus only that section's panels; the security section skips the settings/criteria/CV requests.
- [x] Step 3: `authForm` refreshes the nav tag after set / remove.
- [x] Step 4: CSS for `.subnav` (reuses the `.seg` look, wraps at 390 px); the security panel no longer needs its top margin.
- [x] Step 5: `pnpm check` passes.

### Task 2: Verify and document

- [x] Step 1: Update the e2e browser flow for the new URL; run it; check both sections at 1280 and 390 px.
- [x] Step 2: README (Settings mention), `docs/memory.md` (routes), `docs/roadmap.md` (M4 done).

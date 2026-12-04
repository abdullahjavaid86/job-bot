# Settings sections: design

Date: 2026-12-04 · Milestone M4 · Plan: `docs/superpowers/plans/2026-12-04-settings-sections.md`

## Goal

Split Settings into two sub-pages so security options are not mixed with everyday settings:

- **General** (`#/settings`, and `#/settings/cv` which scrolls to the CV): Your CV, How runs work,
  What to look for.
- **Password and security** (`#/settings/security`): the password and lock panel, nothing else.

## Behaviour

- A sub-navigation under the Settings heading with two links, "General" and "Password and
  security". The current one has `aria-current="page"`. Links, not toggle buttons: each section
  has its own URL, so back/forward and bookmarks work.
- The security link shows the state ("On" / "Off") so it is visible from General.
- The security page only calls `/api/auth`-backed state already in the page; it does not load
  run settings or criteria.
- Unknown sub-paths (`#/settings/xyz`) show General.
- The sidebar "Settings" item stays highlighted on both sections.

## Non-goals

No server or API change. No new settings.

## Testing

Browser check: both URLs render the right panels only, the sub-nav marks the current section,
`#/settings/cv` still lands on the CV panel, set / change / remove password still work from the
security page, 390 px has no horizontal overflow.

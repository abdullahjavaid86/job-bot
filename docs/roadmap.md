# Roadmap

Each milestone has a spec and a plan before any code. The plan's checkboxes are the task tracker:
tick each step when it is done, and update the status here when a milestone changes state.

| #   | Milestone                                                                                             | Status                    | Spec                                                               | Plan                                                        |
| --- | ----------------------------------------------------------------------------------------------------- | ------------------------- | ------------------------------------------------------------------ | ----------------------------------------------------------- |
| M1  | Password protection                                                                                   | Done (2026-12-04)         | [spec](superpowers/specs/2026-12-04-password-protection-design.md) | [plan](superpowers/plans/2026-12-04-password-protection.md) |
| M2  | CV upload and CV-required gate                                                                        | Done (2026-12-04)         | [spec](superpowers/specs/2026-12-04-cv-upload-design.md)           | [plan](superpowers/plans/2026-12-04-cv-upload.md)           |
| M3  | Electron desktop app (macOS Intel + Apple Silicon, Windows, Linux)                                    | Not started; needs a spec |                                                                    |                                                             |
| M4  | Settings split into General and Password and security                                                 | Done (2026-12-04)         | [spec](superpowers/specs/2026-12-04-settings-sections-design.md)   | [plan](superpowers/plans/2026-12-04-settings-sections.md)   |
| M5  | Lock hardening: no flash, tamper reload, developer tools block                                        | Done (2026-12-04)         | [spec](superpowers/specs/2026-12-04-lock-hardening-design.md)      | [plan](superpowers/plans/2026-12-04-lock-hardening.md)      |
| M6  | More platforms (YC, HN, Wellfound, Greenhouse, Lever, Ashby, Adzuna, Jooble, Findwork) + sign-in once | Done (2026-12-04)         | [spec](superpowers/specs/2026-12-04-more-platforms-design.md)      | [plan](superpowers/plans/2026-12-04-more-platforms.md)      |

M3 notes from the estimate (2026-12-04): about 1.5–2 weeks; risks are Playwright's browser inside a
packaged app (prefer the installed Chrome/Edge), `node:sqlite` in Electron's Node, moving `data/` and
`.env` to the per-user app data folder, and paid code signing (Apple Developer Program; a Windows
certificate). It replaces the launchd service.

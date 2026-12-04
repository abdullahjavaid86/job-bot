# CV upload and CV-required gate: design

Date: 2026-12-04 · Milestone M2 · Plan: `docs/superpowers/plans/2026-12-04-cv-upload.md`

## Goal

Upload the CV from the dashboard instead of copying a file into the project folder, and make it
obvious that nothing works without one.

## Behaviour

- **Upload.** Settings opens with a "Your CV" panel (anchor `#/settings/cv`): the current file's
  name, size, and when it changed, and a PDF picker. Uploading replaces `./cv.pdf` in the project
  folder (the first name `findCv` looks for, so it wins over `resume.pdf`). Only PDFs up to 10 MB
  that start with `%PDF-` are accepted. The file is written to a temporary name and renamed, so a
  failed upload never leaves a half-written CV. The next run re-reads the CV automatically (the
  profile cache is keyed on the CV's hash); the panel also offers "Read CV now".
- **Required.** Without a CV:
  - a banner on every page says the CV is missing, with an "Upload CV" button that goes to the
    upload panel;
  - on page load the dashboard shows a toast and goes to the upload panel;
  - every start control is disabled with the reason "Upload your CV first";
  - the server refuses to start runs, cover letters, and tailored CVs with `409 {code: "no_cv"}`,
    and the page answers that code with the same toast and navigation;
  - a schedule that fires is recorded as skipped: "Skipped at the scheduled time: no CV uploaded".
- With a password set (M1), the upload is a sensitive change and asks for the password.

## API

| Route              | Body → result                                                        |
| ------------------ | -------------------------------------------------------------------- |
| `GET /api/cv`      | `{ present, name, size, updatedAt }` (`name` etc. null when missing) |
| `PUT /api/cv`      | raw PDF bytes, `content-type: application/pdf` → the same shape      |
| `GET /api/summary` | gains `cv` with the same shape                                       |

The request guard allows `application/pdf` only on `PUT /api/cv`. A cross-site page cannot send
that content type without a CORS preflight, which the dashboard never grants, so the
JSON-only CSRF defence still holds.

## Testing

Unit tests for `cvStatus` / `saveCv` (missing, valid, not a PDF, too large, replaces an existing
file). Server tests for the routes, the 409 gates, and the content-type rule. Scheduler test for
the skip. A headless browser check of the banner, redirect, upload, and disabled start buttons.

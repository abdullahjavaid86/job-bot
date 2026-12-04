---
name: dashboard-feature
description: Use when adding or changing a dashboard API route or anything in src/dashboard/public (the page) - covers the route table, guard, auth flags, page conventions, and how to test both.
---

# Dashboard feature

## Server (`src/dashboard/server.ts`)

- Add a tuple to `routes()`: `[METHOD, /^\/api\/...$/, handler, flags?]`. A handler returns the JSON
  body, or writes the response itself (`json(res, 201, ...)`).
- Flags: `{ sensitive: true }` for changes to settings, criteria, schedules, the CV, or security
  (asks for the password again when one is set); `{ open: true }` only for auth bootstrap routes;
  `{ queryToken: true }` only for URLs the browser loads itself (links, `<img>`, `EventSource`).
- Parse every input with zod via `parse(schema, value)`; throw `HttpError(status, message, code?)`.
  Use `queryParams(url)` for query strings (drops empty values).
- Never weaken `guard()`. Writes are JSON; a raw-bytes route must name its content type explicitly.
- Long work (LLM, browser) belongs in a run (`RunManager`), not in a request handler, except the
  per-job cover letter and tailored CV that already exist.

## Page (`src/dashboard/public/`)

- Plain JS, no build. Views are `async function viewX(view)` in `VIEWS`; hash routes `#/name/sub`.
- Always call the server through `api(path, method, body, signal)`; it adds the token and handles
  `locked`, `confirm`, and `no_cv` responses. Wrap browser-loaded `/api/...` URLs in `authedUrl()`.
- Escape everything with `esc()`; untrusted links through `safeHref()`.
- Events are delegated: add a branch to the `document` click/change/submit/input listeners keyed on
  a `data-*` attribute or form id. Do not attach per-element listeners inside renders.
- Copy: sentence case, plain verbs, the button says what happens.
- Toggle visibility with `el.hidden`. Check 390 px width and both colour schemes.

## Tests

- `tests/dashboard.test.ts` starts the real server on port 0 with temp data. Add a test per route
  covering success, bad input (400), missing item (404), and auth behaviour when relevant.
- Then verify in a headless browser (see `verify-change`).

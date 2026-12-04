# More job platforms: design

Date: 2026-12-04 · Milestone M6 · Plan: `docs/superpowers/plans/2026-12-04-more-platforms.md`

## Goal

Search nine more platforms, configure the ones that need keys or company lists from the dashboard,
and sign in to login sites once from the dashboard.

## Decisions (from the user, 2026-12-04)

- Platforms: Y Combinator + Hacker News, company career boards (Greenhouse, Lever, Ashby), keyed
  job APIs (Adzuna, Jooble, Findwork), Wellfound.
- Login sites: **sign in once in the bot's browser** (persistent profile, as LinkedIn works today).
  No site password is stored anywhere.

## Sources

All are plain HTTP for search (checked live on 2026-12-04, except the keyed APIs, which need a key
to call; their mappers follow the providers' documented response shapes and are tested with
fixtures). Every source filters by the search terms and respects `ctx.limit`.

| name          | Search                                                                                                                                                                                          | Needs                       | Apply                                                                                          |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- | ---------------------------------------------------------------------------------------------- |
| `ycombinator` | `ycombinator.com/jobs/role/<role>[/remote]` pages: Inertia `data-page` JSON (`jobPostings`); description from each job page (`props.job.description`)                                           | nothing                     | YC account: apply link `workatastartup.com` login → sign in once                               |
| `hackernews`  | latest "Ask HN: Who is hiring?" via `hn.algolia.com/api/v1` (`author_whoishiring` story, then `items/<id>` children); one job per top-level comment, first line `Company \| Role \| Location …` | nothing                     | first external link in the post, else the HN comment (applying is usually by email: needs you) |
| `wellfound`   | `wellfound.com/role/r/<role>` `__NEXT_DATA__` Apollo state (`JobListingSearchResult` + parent `StartupResult`); description from `wellfound.com/jobs/<id>-<slug>`                               | nothing to search           | Wellfound login → sign in once                                                                 |
| `greenhouse`  | `boards-api.greenhouse.io/v1/boards/<company>/jobs?content=true`                                                                                                                                | company list                | posting's `absolute_url`                                                                       |
| `lever`       | `api.lever.co/v0/postings/<company>?mode=json`                                                                                                                                                  | company list                | `applyUrl`                                                                                     |
| `ashby`       | `api.ashbyhq.com/posting-api/job-board/<company>?includeCompensation=true`                                                                                                                      | company list                | `applyUrl`                                                                                     |
| `adzuna`      | `api.adzuna.com/v1/api/jobs/<country>/search/1?app_id&app_key&what=<kw>&results_per_page=50`                                                                                                    | app ID + key, country       | `redirect_url`                                                                                 |
| `jooble`      | `POST jooble.org/api/<key>` `{keywords, location}`                                                                                                                                              | API key (location optional) | `link`                                                                                         |
| `findwork`    | `findwork.dev/api/jobs/?search=<kw>&remote=true`, header `Authorization: Token <token>`                                                                                                         | token                       | `url`                                                                                          |

Role pages (YC, Wellfound) are chosen from the search terms with a fixed keyword → role map
(engineering words → software engineer roles; design, product, marketing, sales, operations, data).
Wellfound answers bot checks with 403 at times: the source logs it and returns what it has.

A source that is **not configured** (no key, no companies) is skipped with one log line, not an
error, unless it was named explicitly in `--sources`, which then fails with "<name> is not set up:
add … in Settings → Job sites".

## Configuration

`ControlStore` settings key `sources`:

```
{ adzuna: { appId, appKey, country (gb|us|ca|au|de|fr|in|nl|…) }, jooble: { apiKey, location },
  findwork: { token }, greenhouse: [slug], lever: [slug], ashby: [slug] }
```

- `GET /api/sources/settings` returns secrets masked (`{ set: true, last4: "1a2b" }`), never the value.
- `PUT /api/sources/settings` merges a patch; for a secret, a string sets it, `null` clears it,
  absent keeps it. Company slugs: `^[a-z0-9][a-z0-9-]{0,62}$`, at most 50 per board. Sensitive
  (password confirm when a password is set).
- Runs read the same value from `ControlStore` in the child process.
- Secrets sit in `data/jobbot.sqlite` like the rest of the bot's data; README says so.

## Sign in once

- New task `login` with `site: yc | wellfound | linkedin | indeed`, and CLI `jobbot login <site>`.
  It opens the bot's browser (the persistent profile) at the site's sign-in page, asks "Sign in to
  <site> in the browser window, then press Done", then checks a members-only page: a redirect to a
  sign-in URL means not signed in. Result saved under settings key `logins`
  `{ <site>: { signedIn, checkedAt } }` and printed in the run log.
- Needs an interactive run (it is a run, so the one-run-at-a-time rule and notifications apply).
  Hidden from the run and schedule pickers; schedules reject it. It does not need a CV.
- `GET /api/sources/logins` → `{ sites: [{ site, label, status | null }] }` for the page.
- Signed in means the members page stayed on its own host with no sign-in path and no
  return-to parameter (`continue`, `session_redirect`, `after_sign_in`, …). Checked live
  2026-12-04 for the signed-out side of all four sites.

## Dashboard

New Settings sub-page **Job sites** (`#/settings/sites`), next to General and Password and security:

- **Sites you sign in to**: YC, Wellfound, LinkedIn, Indeed, each with status ("Signed in, checked
  3 days ago" / "Not signed in" / "Never checked") and a **Sign in** button (starts the login run).
- **API keys**: Adzuna (app ID, key, country), Jooble (key, location), Findwork (token). Saved
  values show as "Saved (…1a2b)" with Replace and Remove.
- **Company career boards**: Greenhouse, Lever, Ashby, each a comma/newline list of company slugs,
  with a hint where to find the slug in the board URL.
- The run form's source chips show unconfigured sources as "needs setup" with a link here.

## Testing

Mappers and parsers with fixtures captured from the live endpoints (trimmed). Not-configured skip
and explicit-name error. Settings masking, merge, clear, validation, sensitive flag. Login task:
`taskArgs`, the pickers exclude it, and the sign-in check URL logic. Browser check of the Job
sites page and a Sign in run start. One live smoke search per keyless source.

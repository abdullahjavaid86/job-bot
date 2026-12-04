---
name: storage-change
description: Use when changing SQLite tables, ControlStore/StateStore methods, settings keys, or files under data/ in this repo.
---

# Storage change

- Two databases in `data/` (see `docs/memory.md`): `state.sqlite` via `StateStore`
  (`src/store/state.ts`) for job data, `jobbot.sqlite` via `ControlStore` (`src/store/control.ts`)
  for dashboard state. Both use `node:sqlite` `DatabaseSync`, WAL mode.
- Schema lives in the `SCHEMA` string as `CREATE TABLE IF NOT EXISTS` / `CREATE INDEX IF NOT EXISTS`.
  There are no migrations: new tables and indexes are fine; changing an existing column needs an
  explicit, tested upgrade step on open. Never drop user data.
- Small singleton values go in `ControlStore`'s `settings` key/value table as validated JSON
  (`run`, `auth`). Read them with `safeParse` and fall back safely on bad JSON.
- SQL: always bound parameters. Dynamic `ORDER BY` only from a whitelist map (see `MATCH_SORT_SQL`).
  `LIKE` searches escape `%`, `_`, `\` and use `ESCAPE '\'`.
- Files: write to a temp name and `renameSync` into place. Anything served to the page must live in
  the `sendDataFile` allow-list directories.
- Tests: `tests/state.test.ts`, `tests/control.test.ts` with a `fs.mkdtempSync` data dir. Update
  `docs/memory.md` "Data" when tables, keys, or files change.

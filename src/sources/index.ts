import { log } from "../log.ts";
import type { JobSource } from "./types.ts";
import type { BrowserSourceOptions } from "./indeed.ts";
import { arbeitnow } from "./arbeitnow.ts";
import { ashbySource, greenhouseSource, leverSource } from "./boards.ts";
import { hackernews } from "./hackernews.ts";
import { himalayas } from "./himalayas.ts";
import { indeedSource } from "./indeed.ts";
import { jobicy } from "./jobicy.ts";
import { adzunaSource, findworkSource, joobleSource } from "./keyed.ts";
import { linkedin } from "./linkedin.ts";
import { remoteok } from "./remoteok.ts";
import { remotive } from "./remotive.ts";
import type { SourceSettings } from "./settings.ts";
import { toptalSource } from "./toptal.ts";
import { wellfound } from "./wellfound.ts";
import { weworkremotely } from "./weworkremotely.ts";
import { workingnomads } from "./workingnomads.ts";
import { ycombinator } from "./ycombinator.ts";

export interface SourceOptions extends BrowserSourceOptions {
  /** Keys and company lists from Settings → Job sites. */
  settings: SourceSettings;
}

/** Whether a source can run: some need an API key or a list of companies first. */
export type SourceSetup = "ready" | "needs_key" | "needs_companies";

const MISSING: Record<Exclude<SourceSetup, "ready">, string> = {
  needs_key: "an API key",
  needs_companies: "companies",
};

const companies = (list: string[]): SourceSetup => (list.length ? "ready" : "needs_companies");
const key = (...values: string[]): SourceSetup => (values.every(Boolean) ? "ready" : "needs_key");
const ready = (source: JobSource) => ({ source, setup: "ready" as SourceSetup });

function allSources(opts: SourceOptions): Array<{ source: JobSource; setup: SourceSetup }> {
  const s = opts.settings;
  return [
    ...[
      remotive,
      remoteok,
      himalayas,
      arbeitnow,
      jobicy,
      weworkremotely,
      workingnomads,
      linkedin,
      ycombinator,
      hackernews,
      wellfound,
    ].map(ready),
    { source: greenhouseSource(s.greenhouse), setup: companies(s.greenhouse) },
    { source: leverSource(s.lever), setup: companies(s.lever) },
    { source: ashbySource(s.ashby), setup: companies(s.ashby) },
    { source: adzunaSource(s.adzuna), setup: key(s.adzuna.appId, s.adzuna.appKey) },
    { source: joobleSource(s.jooble), setup: key(s.jooble.apiKey) },
    { source: findworkSource(s.findwork), setup: key(s.findwork.token) },
    ready(indeedSource(opts)),
    ready(toptalSource(opts)),
  ];
}

/**
 * The sources to search. With no names: every source that is set up (the rest are skipped with a
 * note). With names: exactly those, and an error for one that is unknown or not set up.
 */
export function selectSources(
  names: string[] | undefined,
  opts: SourceOptions,
  includeBrowser: boolean,
): JobSource[] {
  const all = allSources(opts).filter((e) => includeBrowser || !e.source.needsBrowser);
  if (!names || names.length === 0) {
    const unset = all.filter((e) => e.setup !== "ready").map((e) => e.source.name);
    if (unset.length)
      log.info(`search: not set up, skipped: ${unset.join(", ")} (Settings → Job sites)`);
    return all.filter((e) => e.setup === "ready").map((e) => e.source);
  }
  const wanted = new Set(names.map((n) => n.toLowerCase()));
  const unknown = [...wanted].filter((n) => !all.some((e) => e.source.name === n));
  if (unknown.length)
    throw new Error(
      `Unknown source(s): ${unknown.join(", ")}. Known: ${all.map((e) => e.source.name).join(", ")}`,
    );
  const picked = all.filter((e) => wanted.has(e.source.name));
  for (const e of picked)
    if (e.setup !== "ready")
      throw new Error(
        `${e.source.name} is not set up: add ${MISSING[e.setup]} in Settings → Job sites`,
      );
  return picked.map((e) => e.source);
}

/** Source names and setup state for pickers; building the sources has no side effects. */
export function sourceCatalog(
  settings: SourceSettings,
): Array<{ name: string; needsBrowser: boolean; setup: SourceSetup }> {
  return allSources({ dataDir: "", headless: true, settings }).map((e) => ({
    name: e.source.name,
    needsBrowser: e.source.needsBrowser === true,
    setup: e.setup,
  }));
}

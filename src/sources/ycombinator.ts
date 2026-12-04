import type { Job } from "../types.ts";
import { log } from "../log.ts";
import {
  decodeEntities,
  fetchText,
  noSalary,
  normalizeEmployment,
  normalizeWorkMode,
  salaryFields,
  truncate,
} from "./common.ts";
import { rolesFor } from "./roles.ts";
import type { JobSource, SearchContext } from "./types.ts";

/** A posting as listed on ycombinator.com/jobs role pages. */
export interface YcPosting {
  id: number;
  title: string;
  url: string;
  applyUrl: string;
  location: string;
  type: string;
  roleSpecificType?: string | null;
  salaryRange: string;
  skills: string[];
  companyName: string;
  companyOneLiner?: string | null;
  createdAt: string;
}

const BASE = "https://www.ycombinator.com";

/** The Inertia page props embedded in `data-page`. */
function pageProps(html: string): Record<string, unknown> {
  const raw = /data-page=(["'])([\s\S]*?)\1/.exec(html)?.[2];
  if (!raw) throw new Error("ycombinator: no job data on the page (layout changed?)");
  const page = JSON.parse(decodeEntities(raw)) as { props?: Record<string, unknown> };
  return page.props ?? {};
}

export function parseYcList(html: string): YcPosting[] {
  return (pageProps(html).jobPostings as YcPosting[] | undefined) ?? [];
}

export function parseYcJob(html: string): { description: string } {
  const job = pageProps(html).job as { description?: string } | undefined;
  return { description: job?.description ?? "" };
}

/** "17 days" / "about 1 month" / "3 hours" before `now`, as an ISO date; null when unreadable. */
export function postedFromAge(age: string, now = new Date()): string | null {
  const m = /(\d+)\s*(minute|hour|day|week|month|year)/i.exec(age);
  if (!m) return null;
  const n = Number(m[1]);
  const d = new Date(now);
  const unit = m[2]!.toLowerCase();
  if (unit === "minute") d.setUTCMinutes(d.getUTCMinutes() - n);
  else if (unit === "hour") d.setUTCHours(d.getUTCHours() - n);
  else if (unit === "day") d.setUTCDate(d.getUTCDate() - n);
  else if (unit === "week") d.setUTCDate(d.getUTCDate() - 7 * n);
  else if (unit === "month") d.setUTCMonth(d.getUTCMonth() - n);
  else d.setUTCFullYear(d.getUTCFullYear() - n);
  return d.toISOString();
}

export function mapYc(p: YcPosting, description: string, now = new Date()): Job {
  const summary = [p.companyOneLiner, p.roleSpecificType, p.skills.join(", ")]
    .filter(Boolean)
    .join("\n");
  return {
    id: `ycombinator:${p.id}`,
    source: "ycombinator",
    title: p.title.trim(),
    company: p.companyName,
    url: `${BASE}${p.url}`,
    // YC's sign-in page, which continues to the application once signed in.
    applyUrl: p.applyUrl,
    location: p.location,
    workMode: normalizeWorkMode(p.location, "onsite"),
    employmentType: normalizeEmployment(p.type),
    ...(p.salaryRange ? salaryFields(p.salaryRange) : noSalary()),
    applicants: null,
    postedAt: postedFromAge(p.createdAt, now),
    description: truncate(description || summary),
    tags: p.skills,
  };
}

export const ycombinator: JobSource = {
  name: "ycombinator",
  needsBrowser: false,
  async search(ctx: SearchContext): Promise<Job[]> {
    const onsiteToo = ctx.criteria.workModes.some((m) => m !== "remote");
    const pages = rolesFor(ctx.keywords, "yc").flatMap((role) =>
      onsiteToo
        ? [`${BASE}/jobs/role/${role}/remote`, `${BASE}/jobs/role/${role}`]
        : [`${BASE}/jobs/role/${role}/remote`],
    );
    const postings = new Map<number, YcPosting>();
    for (const page of pages) {
      for (const p of parseYcList(await fetchText(page))) postings.set(p.id, p);
      if (postings.size >= ctx.limit) break;
    }
    const jobs: Job[] = [];
    for (const p of [...postings.values()].slice(0, ctx.limit)) {
      let description = "";
      try {
        description = parseYcJob(await fetchText(`${BASE}${p.url}`)).description;
      } catch (err) {
        log.warn(`ycombinator: ${p.title}: ${(err as Error).message}`);
      }
      jobs.push(mapYc(p, description));
    }
    return jobs;
  },
};

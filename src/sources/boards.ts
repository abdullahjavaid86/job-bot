import type { Job, WorkMode } from "../types.ts";
import { log } from "../log.ts";
import {
  decodeEntities,
  fetchJson,
  htmlToText,
  isoDate,
  noSalary,
  normalizeEmployment,
  normalizeWorkMode,
  salaryFields,
  truncate,
} from "./common.ts";
import { titleFits } from "./roles.ts";
import type { JobSource, SearchContext } from "./types.ts";

/** "palantir" → "Palantir", "scale-ai" → "Scale Ai": Lever and Ashby do not send the company name. */
const companyName = (slug: string) =>
  slug.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

export interface GreenhouseJob {
  id: number;
  title: string;
  company_name?: string;
  absolute_url: string;
  location: { name: string };
  content: string;
  updated_at: string;
  first_published?: string | null;
  departments?: Array<{ name: string }>;
}

export function mapGreenhouse(j: GreenhouseJob, slug: string): Job {
  // The board API sends the description as entity-escaped HTML.
  const description = htmlToText(decodeEntities(j.content ?? ""));
  return {
    id: `greenhouse:${slug}:${j.id}`,
    source: "greenhouse",
    title: j.title.trim(),
    company: j.company_name || companyName(slug),
    url: j.absolute_url,
    applyUrl: j.absolute_url,
    location: j.location.name,
    workMode: normalizeWorkMode(j.location.name),
    employmentType: normalizeEmployment(description.slice(0, 1500)),
    ...noSalary(),
    applicants: null,
    postedAt: isoDate(j.first_published ?? j.updated_at),
    description: truncate(description),
    tags: (j.departments ?? []).map((d) => d.name),
  };
}

export interface LeverJob {
  id: string;
  text: string;
  hostedUrl: string;
  applyUrl: string;
  createdAt: number;
  workplaceType?: string;
  categories: { commitment?: string; location?: string; team?: string; allLocations?: string[] };
  descriptionPlain?: string;
  lists?: Array<{ text: string; content: string }>;
  additionalPlain?: string;
  salaryRange?: { min: number; max: number; currency: string; interval: string } | null;
}

const WORKPLACE: Record<string, WorkMode> = {
  remote: "remote",
  hybrid: "hybrid",
  onsite: "onsite",
};

export function mapLever(j: LeverJob, slug: string): Job {
  const location = (j.categories.allLocations ?? []).join("; ") || j.categories.location || "";
  const lists = (j.lists ?? []).map((l) => `${l.text}\n${htmlToText(l.content)}`).join("\n\n");
  const pay = j.salaryRange
    ? `${j.salaryRange.currency} ${j.salaryRange.min}–${j.salaryRange.max} ${j.salaryRange.interval}`
    : "";
  return {
    id: `lever:${slug}:${j.id}`,
    source: "lever",
    title: j.text.trim(),
    company: companyName(slug),
    url: j.hostedUrl,
    applyUrl: j.applyUrl,
    location,
    workMode: WORKPLACE[(j.workplaceType ?? "").toLowerCase()] ?? normalizeWorkMode(location),
    employmentType: normalizeEmployment(j.categories.commitment),
    ...(pay ? salaryFields(pay) : noSalary()),
    applicants: null,
    postedAt: isoDate(j.createdAt),
    description: truncate(
      [j.descriptionPlain, lists, j.additionalPlain].filter(Boolean).join("\n\n"),
    ),
    tags: j.categories.team ? [j.categories.team] : [],
  };
}

export interface AshbyJob {
  id: string;
  title: string;
  department?: string;
  team?: string;
  employmentType?: string;
  location: string;
  isRemote?: boolean;
  workplaceType?: string | null;
  publishedAt?: string;
  jobUrl: string;
  applyUrl: string;
  descriptionPlain?: string;
  compensation?: { compensationTierSummary?: string | null } | null;
}

export function mapAshby(j: AshbyJob, slug: string): Job {
  // Ashby sets isRemote on hybrid jobs as well; the workplace type is the precise one.
  const type = (j.workplaceType ?? "").toLowerCase().replace(/[^a-z]/g, "");
  const workMode: WorkMode =
    WORKPLACE[type] ?? (j.isRemote ? "remote" : normalizeWorkMode(j.location));
  const pay = j.compensation?.compensationTierSummary ?? "";
  return {
    id: `ashby:${slug}:${j.id}`,
    source: "ashby",
    title: j.title.trim(),
    company: companyName(slug),
    url: j.jobUrl,
    applyUrl: j.applyUrl,
    location: j.location,
    workMode,
    employmentType: normalizeEmployment(j.employmentType),
    ...(pay ? salaryFields(pay) : noSalary()),
    applicants: null,
    postedAt: isoDate(j.publishedAt),
    description: truncate(j.descriptionPlain ?? ""),
    tags: [j.department, j.team].filter((t): t is string => Boolean(t)),
  };
}

/** One board per company; a company that fails (renamed, gone) is reported and skipped. */
function boardSource(
  name: string,
  slugs: string[],
  load: (slug: string) => Promise<Job[]>,
): JobSource {
  return {
    name,
    needsBrowser: false,
    async search(ctx: SearchContext): Promise<Job[]> {
      const out: Job[] = [];
      for (const slug of slugs) {
        try {
          const jobs = await load(slug);
          out.push(...jobs.filter((j) => titleFits(j.title, ctx.keywords)));
        } catch (err) {
          log.warn(`${name}: ${slug}: ${(err as Error).message}`);
        }
        if (out.length >= ctx.limit) break;
      }
      return out.slice(0, ctx.limit);
    },
  };
}

export const greenhouseSource = (slugs: string[]) =>
  boardSource("greenhouse", slugs, async (slug) =>
    (
      await fetchJson<{ jobs: GreenhouseJob[] }>(
        `https://boards-api.greenhouse.io/v1/boards/${slug}/jobs?content=true`,
      )
    ).jobs.map((j) => mapGreenhouse(j, slug)),
  );

export const leverSource = (slugs: string[]) =>
  boardSource("lever", slugs, async (slug) =>
    (await fetchJson<LeverJob[]>(`https://api.lever.co/v0/postings/${slug}?mode=json`)).map((j) =>
      mapLever(j, slug),
    ),
  );

export const ashbySource = (slugs: string[]) =>
  boardSource("ashby", slugs, async (slug) =>
    (
      await fetchJson<{ jobs: AshbyJob[] }>(
        `https://api.ashbyhq.com/posting-api/job-board/${slug}?includeCompensation=true`,
      )
    ).jobs.map((j) => mapAshby(j, slug)),
  );

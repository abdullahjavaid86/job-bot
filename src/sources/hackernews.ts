import type { Job } from "../types.ts";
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

export interface HnComment {
  id: number;
  created_at: string;
  author: string | null;
  text: string | null;
  parent_id: number;
}

const API = "https://hn.algolia.com/api/v1";

/** Header parts that describe the job's terms rather than its title. */
const TERMS =
  /remote|on[\s-]?site|hybrid|full[\s-]?time|part[\s-]?time|contract|freelance|intern|visa|equity|[$€£]\s?\d|\d+\s?k\b|salary|relocat/i;
/** "REMOTE (US)", "ONSITE", or a "City, Region" place (case matters for the last one). */
const isPlace = (p: string) => /remote|on[\s-]?site|hybrid/i.test(p) || /^[^,]+, [A-Z]/.test(p);

/**
 * Posts start with "Company | Role | Location | …". The role is the first part that is not a
 * term or place; a post listing only terms ("Company | ONSITE | City") is about several roles.
 */
export function parseHnHeader(
  html: string,
): { company: string; title: string; location: string; header: string } | null {
  const header = decodeEntities(html.split(/<p>/i)[0]!.replace(/<[^>]+>/g, "")).trim();
  if (!header.includes("|")) return null;
  const parts = header
    .split("|")
    .map((p) => p.trim())
    .filter(Boolean);
  const company = parts[0];
  if (!company) return null;
  const rest = parts.slice(1);
  const title = rest.find((p) => !TERMS.test(p) && !isPlace(p)) ?? `${company}: open roles`;
  const location = rest.find(isPlace) ?? "";
  return { company, title, location, header };
}

const firstLink = (html: string) =>
  [...html.matchAll(/href="([^"]+)"/g)]
    .map((m) => decodeEntities(m[1]!))
    .find((u) => /^https?:\/\//.test(u) && !u.includes("news.ycombinator.com"));

/** One job per top-level comment of the thread; null for replies, deleted, or headerless posts. */
export function mapHn(c: HnComment, storyId: number): Job | null {
  if (c.parent_id !== storyId || !c.text) return null;
  const head = parseHnHeader(c.text);
  if (!head) return null;
  const pay = head.header.split("|").find((p) => /[$€£]\s?\d/.test(p));
  const url = `https://news.ycombinator.com/item?id=${c.id}`;
  return {
    id: `hackernews:${c.id}`,
    source: "hackernews",
    title: head.title,
    company: head.company,
    url,
    applyUrl: firstLink(c.text) ?? url,
    location: head.location,
    workMode: normalizeWorkMode(head.header),
    employmentType: normalizeEmployment(head.header),
    ...(pay ? salaryFields(pay.trim()) : noSalary()),
    applicants: null,
    postedAt: isoDate(c.created_at),
    description: truncate(htmlToText(c.text)),
    tags: [],
  };
}

export const hackernews: JobSource = {
  name: "hackernews",
  needsBrowser: false,
  async search(ctx: SearchContext): Promise<Job[]> {
    const { hits } = await fetchJson<{ hits: Array<{ objectID: string; title: string }> }>(
      `${API}/search_by_date?tags=story,author_whoishiring&hitsPerPage=5`,
    );
    const thread = hits.find((h) => /who is hiring/i.test(h.title));
    if (!thread) return [];
    const story = await fetchJson<{ id: number; children: HnComment[] }>(
      `${API}/items/${thread.objectID}`,
    );
    return story.children
      .map((c) => mapHn(c, story.id))
      .filter((j): j is Job => j !== null)
      .filter((j) => titleFits(`${j.title} ${j.description.slice(0, 400)}`, ctx.keywords))
      .slice(0, ctx.limit);
  },
};

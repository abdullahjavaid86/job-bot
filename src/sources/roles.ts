/**
 * YC and Wellfound list jobs by role page, not by free-text search, and company boards list every
 * job a company has. These rules turn the user's search terms into role pages, and decide whether
 * a job title belongs to what they search for.
 */
type Family = "eng" | "data" | "design" | "product" | "marketing" | "sales" | "ops" | "recruiting";

interface Rule {
  match: RegExp;
  family: Family;
  yc: string[];
  wellfound: string[];
}

// First match wins per search term, so the specific rules come first.
const RULES: Rule[] = [
  {
    match: /devops|\bsre\b|site reliability|infrastructure|platform engineer|cloud/i,
    family: "eng",
    yc: ["software-engineer"],
    wellfound: ["devops-engineer"],
  },
  {
    match: /mobile|android|\bios\b|react native|flutter|swift|kotlin/i,
    family: "eng",
    yc: ["software-engineer"],
    wellfound: ["mobile-engineer"],
  },
  {
    match: /react|front[\s-]?end|vue|angular|svelte|javascript|typescript|\bcss\b|next\.?js/i,
    family: "eng",
    yc: ["software-engineer"],
    wellfound: ["software-engineer", "frontend-engineer", "full-stack-engineer"],
  },
  {
    match: /full[\s-]?stack/i,
    family: "eng",
    yc: ["software-engineer"],
    wellfound: ["software-engineer", "full-stack-engineer"],
  },
  {
    match:
      /node|back[\s-]?end|python|golang|\bgo\b|\bjava\b|ruby|rails|php|laravel|rust|elixir|django|\.net|c#/i,
    family: "eng",
    yc: ["software-engineer"],
    wellfound: ["software-engineer", "backend-engineer", "full-stack-engineer"],
  },
  {
    match: /data scien|machine learning|\bml\b|\bai\b|data engineer|analyst|analytics/i,
    family: "data",
    yc: ["software-engineer"],
    wellfound: ["data-scientist"],
  },
  {
    match: /design|\bux\b|\bui\b/i,
    family: "design",
    yc: ["designer"],
    wellfound: ["designer"],
  },
  {
    match: /product manager|product owner|product lead/i,
    family: "product",
    yc: ["product-manager"],
    wellfound: ["product-manager"],
  },
  {
    match: /marketing|growth|\bseo\b|content/i,
    family: "marketing",
    yc: ["marketing"],
    wellfound: ["marketing-manager"],
  },
  {
    match: /sales|account executive|business development/i,
    family: "sales",
    yc: ["sales"],
    wellfound: ["sales-manager"],
  },
  { match: /operations|\bops\b/i, family: "ops", yc: ["operations"], wellfound: [] },
  { match: /recruit|talent/i, family: "recruiting", yc: ["recruiting"], wellfound: [] },
  {
    match: /engineer|developer|programmer|software|coder/i,
    family: "eng",
    yc: ["software-engineer"],
    wellfound: ["software-engineer"],
  },
];

const TITLES: Record<Family, RegExp> = {
  eng: /engineer|developer|programmer|architect|\bsre\b|devops|full[\s-]?stack/i,
  data: /data|scientist|machine learning|\bml\b|analyst|\bai\b/i,
  design: /design/i,
  product: /product (manager|owner|lead)/i,
  marketing: /marketing|growth|\bseo\b|content/i,
  sales: /sales|account executive|business development/i,
  ops: /operations/i,
  recruiting: /recruit|talent/i,
};

/** Words too common in search terms to say anything about a title. */
const STOP = new Set([
  "developer",
  "engineer",
  "senior",
  "junior",
  "lead",
  "remote",
  "and",
  "the",
  "for",
  "with",
]);

const ruleFor = (term: string) => RULES.find((r) => r.match.test(term));

/** Role pages to read on a site, in first-seen order; engineering when nothing matches. */
export function rolesFor(keywords: string[], site: "yc" | "wellfound"): string[] {
  const roles = new Set<string>();
  for (const k of keywords) for (const role of ruleFor(k)?.[site] ?? []) roles.add(role);
  return roles.size ? [...roles] : ["software-engineer"];
}

/** Whether a job title is in the role family of a search term, or names one of its skills. */
export function titleFits(title: string, keywords: string[]): boolean {
  if (keywords.length === 0) return true;
  const families = new Set(keywords.map((k) => ruleFor(k)?.family).filter(Boolean) as Family[]);
  if ([...families].some((f) => TITLES[f].test(title))) return true;
  const lower = title.toLowerCase();
  return keywords
    .flatMap((k) => k.toLowerCase().split(/\s+/))
    .some((w) => w.length >= 3 && !STOP.has(w) && lower.includes(w));
}

import type { Job } from "../types.ts";

/**
 * Postings that recruit people to produce AI training data (solve and grade tasks, record
 * interviews, review model output) rather than to hire them. Phrases here are specific to that
 * work, so one is enough.
 */
const STRONG: RegExp[] = [
  /\bai (trainers?|tutors?)\b/,
  /\bai training (projects?|tasks?|work|programs?|roles?|opportunit(y|ies))\b/,
  /\bhelp(ing|s)? (to )?(train|teach|improve|evaluate) (ai|llms?|large language models?|language models?|ai models?|frontier models?|generative ai)\b/,
  /\bpaid per (task|submission|annotation|approved task)\b/,
  /\brlhf (contributor|expert|specialist|annotator)s?\b/,
  /\b(responses|recordings|answers|interviews?) (will|may) be used to (train|improve) (our )?(ai|models?)\b/,
];

/**
 * Signals that appear in real jobs too (an ML team may do RLHF; some companies screen with an
 * AI interviewer), so it takes two of them.
 */
const WEAK: RegExp[] = [
  /\bai[- ]interview(er)?\b/,
  /\brlhf\b/,
  /\b(annotation|data annotators?|data labell?(ers?|ing))\b/,
  /\b(review|evaluat\w*|grad\w*|rat\w*) (ai|model|llm)[- ]generated\b/,
  /\bevaluat\w* (ai|model|llm) (responses|outputs)\b/,
  /\bminimum (number of )?tasks\b/,
  /\bexperts? (are )?paid\b/,
  /\bhuman data\b/,
  /\bfrontier (ai )?(labs?|models)\b/,
  /\bstart .{0,40}within (24|48) hours\b/,
];

/** Job titles that name the gig outright; checked against the title only, since descriptions list them among other roles. */
const GIG_TITLE = /\b(data annotators?|data labell?ers?|ai (data )?trainers?|ai tutors?|rlhf)\b/;

/** Platforms whose listings are mostly AI-training contract work. One weak signal by themselves. */
const PLATFORMS =
  /^(micro1|mercor|outlier( ai)?|dataannotation(\.tech)?|data annotation|alignerr|remotasks|invisible technologies|surge ?ai|handshake ai|snorkel expert network)$/i;

/** The phrases that flag a job as AI-training work, or null when it looks like a normal hire. */
export function trainingGigSignals(
  job: Pick<Job, "title" | "company" | "description">,
): string[] | null {
  const text = `${job.title}\n${job.description}`.toLowerCase().replace(/’/g, "'");
  const match = (re: RegExp) => re.exec(text)?.[0] ?? null;
  const strong = STRONG.map(match).filter((m): m is string => m !== null);
  const title = GIG_TITLE.exec(job.title.toLowerCase())?.[0];
  if (title && !strong.includes(title)) strong.unshift(title);
  if (strong.length > 0) return strong;
  const weak = WEAK.map(match).filter((m): m is string => m !== null);
  if (PLATFORMS.test(job.company.trim())) weak.push(`posted by ${job.company.trim()}`);
  return weak.length >= 2 ? weak : null;
}

export function trainingGigReason(signals: string[]): string {
  return `looks like AI-training data work, not a hire (${signals.map((s) => `"${s}"`).join(", ")})`;
}

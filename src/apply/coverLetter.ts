import fs from "node:fs";
import path from "node:path";
import type { LLM } from "../llm/types.ts";
import type { Criteria, Job, Profile } from "../types.ts";

/**
 * Phrases that make recruiters assume a letter was generated. Listed in the prompt and checked
 * after generation, because models reach for them even when told not to.
 */
export const CLICHES = [
  "i am writing to",
  "i am excited",
  "i'm excited",
  "thrilled",
  "passionate",
  "passion for",
  "leverage",
  "leveraging",
  "proven track record",
  "track record of",
  "fast-paced",
  "synergy",
  "delve",
  "spearheaded",
  "robust",
  "seamless",
  "testament",
  "cutting-edge",
  "align perfectly",
  "aligns perfectly",
  "aligns well",
  "perfect fit",
  "ideal candidate",
  "i am confident",
  "i'm confident that",
  "hit the ground running",
  "wealth of experience",
  "extensive experience",
  "extensive hands-on",
  "look forward to the opportunity",
  "valuable addition",
  "eager to contribute",
  "esteemed",
  "furthermore",
  "moreover",
  "in today's",
] as const;

/** Shared by cover letters and free-text form answers so both sound like the same person. */
export const VOICE = `Voice: write the way an experienced engineer types a short email to a hiring manager they respect. Plain words, contractions (I've, I'm, didn't), sentences of varied length, some short. Concrete over general: name the actual system, stack, or result from the profile instead of adjectives about yourself. Don't restate the job ad back at them and don't list every skill. No em dashes or en dashes; use commas or full stops. No bullet points, no markdown, no exclamation marks.
Never use these words or phrases: ${CLICHES.join(", ")}.`;

const SYSTEM = `Write a cover letter in the candidate's first-person voice for the given job. 110-170 words, 3 short paragraphs.
- Facts come only from the profile. Do not invent achievements, employers, numbers, or tools.
- Paragraph 1: one or two sentences on why this specific role or company caught their attention, using one concrete detail from the posting (product, stack, problem). No "I am applying for the X position at Y" opener.
- Paragraph 2: one or two pieces of past work from the profile that map directly to what the posting needs. Specific beats broad.
- Paragraph 3: a single line on availability (remote, from the candidate's location, which employment types suit them) and an easy next step, e.g. happy to talk this week.
- The candidate works remotely from the location given under CANDIDATE LOCATION. Never say they are in, live in, or will move to the job's location.
- Sign off with "Thanks," or "Best," on its own line, then the candidate's full name. No subject line, no placeholders, no "Dear Hiring Manager" unless the posting names a person; "Hi <Company> team," is fine.

${VOICE}`;

const EM_DASH_RE = /\s*[—–]\s*/g;

/** Mechanical fixes the model sometimes ignores: dashes, markdown emphasis, stray whitespace. */
export function tidyProse(text: string): string {
  return text
    .replace(EM_DASH_RE, ", ")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function findCliches(text: string): string[] {
  const lower = text.toLowerCase().replace(/’/g, "'");
  return CLICHES.filter((c) => new RegExp(`\\b${c}\\b`).test(lower));
}

export function slug(s: string): string {
  return s
    .replace(/[^a-z0-9]+/gi, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase()
    .slice(0, 60);
}

export function coverLetterPath(dataDir: string, jobId: string): string {
  return path.join(dataDir, "cover-letters", `${slug(jobId)}.txt`);
}

export async function writeCoverLetter(
  llm: LLM,
  model: string,
  profile: Profile,
  criteria: Criteria,
  job: Job,
): Promise<string> {
  const location = [profile.city, profile.country || criteria.candidateCountry]
    .filter(Boolean)
    .join(", ");
  const content = `PROFILE\n${JSON.stringify(profile, null, 2)}\n\nCANDIDATE LOCATION\n${location}, working remotely. Open to: ${criteria.employmentTypes.join(", ")}.\n\nJOB\n${JSON.stringify({ title: job.title, company: job.company, location: job.location, employmentType: job.employmentType }, null, 2)}\n\nDESCRIPTION\n${job.description.slice(0, Math.min(6000, llm.maxInputChars))}`;
  const draft = tidyProse(await llm.text({ model, system: SYSTEM, content, effort: "low" }));
  const hits = findCliches(draft);
  if (hits.length === 0) return draft;
  return tidyProse(
    await llm.text({
      model,
      system: SYSTEM,
      content: `${content}\n\nDRAFT\n${draft}\n\nRewrite the draft without these phrases: ${hits.join(", ")}. Keep the facts, length, and sign-off. Return only the letter.`,
      effort: "low",
    }),
  );
}

/** Reuse a letter already on disk (e.g. prepared from the dashboard) unless asked to regenerate. */
export async function ensureCoverLetter(
  llm: LLM,
  model: string,
  profile: Profile,
  criteria: Criteria,
  job: Job,
  dataDir: string,
  regenerate = false,
): Promise<{ path: string; text: string }> {
  const file = coverLetterPath(dataDir, job.id);
  if (!regenerate && fs.existsSync(file))
    return { path: file, text: fs.readFileSync(file, "utf8") };
  const text = await writeCoverLetter(llm, model, profile, criteria, job);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return { path: file, text };
}

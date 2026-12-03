import { z } from "zod";

/** The CV as data. Rendered back into the layout of the candidate's own CV. */
export const CvDocument = z.object({
  name: z.string(),
  headline: z.string().describe("Line under the name, parts separated by ' | '"),
  contacts: z
    .array(z.object({ text: z.string(), url: z.string().describe("Link target, or empty") }))
    .describe("Phone, email, profile links, in the CV's order"),
  summary: z.string(),
  skills: z.array(z.object({ group: z.string(), items: z.array(z.string()) })),
  experience: z.array(
    z.object({
      title: z.string(),
      company: z.string(),
      dates: z.string().describe("As written, e.g. 'June 2026 - PRESENT'"),
      bullets: z.array(z.string()),
    }),
  ),
  previousExperience: z
    .array(z.object({ line: z.string(), detail: z.string().describe("Extra sentence, or empty") }))
    .describe("Short one-line earlier roles, if the CV has such a section"),
  projectsHeading: z.string().describe("Heading of the projects section as written"),
  projects: z.array(
    z.object({
      name: z.string(),
      tagline: z.string().describe("Text in brackets after the name, or empty"),
      description: z.string(),
    }),
  ),
  education: z.array(z.object({ degree: z.string(), institution: z.string(), dates: z.string() })),
  extraSections: z
    .array(z.object({ heading: z.string(), items: z.array(z.string()) }))
    .describe("Any other section (certifications, languages, awards), in order"),
});
export type CvDocument = z.infer<typeof CvDocument>;

const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );

const safeUrl = (u: string) => (/^(https?:|mailto:|tel:)/i.test(u) ? u : "");

function section(heading: string, body: string, small = false): string {
  return body ? `<h2${small ? ' class="sub"' : ""}>${esc(heading)}</h2>${body}` : "";
}

const list = (items: string[]) =>
  items.length ? `<ul>${items.map((i) => `<li>${i}</li>`).join("")}</ul>` : "";

/**
 * Letter-size page in the style of the original Word CV: centred name with a rule, centred
 * headline and contacts, blue section headings, serif body, bold role lines with italic dates.
 */
export function renderCvHtml(doc: CvDocument): string {
  const contacts = doc.contacts
    .map((c) => {
      const href = safeUrl(c.url);
      return href ? `<a href="${esc(href)}">${esc(c.text)}</a>` : esc(c.text);
    })
    .join(" | ");
  const skills = list(
    doc.skills
      .filter((g) => g.items.length)
      .map((g) => `<b>${esc(g.group)}:</b> ${esc(g.items.join(", "))}`),
  );
  const experience = doc.experience
    .map(
      (e) =>
        `<div class="role"><div class="role-line"><b>${esc(e.title)} | ${esc(e.company)}</b></div><div class="dates">${esc(e.dates)}</div>${list(e.bullets.map(esc))}</div>`,
    )
    .join("");
  const previous = list(
    doc.previousExperience.map(
      (p) => `${esc(p.line)}${p.detail ? `<br><span>${esc(p.detail)}</span>` : ""}`,
    ),
  );
  const projects = list(
    doc.projects.map(
      (p) =>
        `<b>${esc(p.name)}${p.tagline ? ` (${esc(p.tagline)})` : ""}:</b> ${esc(p.description)}`,
    ),
  );
  const education = doc.education
    .map(
      (e) =>
        `<div class="edu"><b>${esc(e.degree)}${e.institution ? ` — ${esc(e.institution)}` : ""}</b>${e.dates ? `<div>(${esc(e.dates)})</div>` : ""}</div>`,
    )
    .join("");
  const extras = doc.extraSections.map((s) => section(s.heading, list(s.items.map(esc)))).join("");

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(doc.name)} CV</title>
<style>
@page { size: Letter; margin: 0.85in 1in 0.9in; }
* { box-sizing: border-box; }
body { margin: 0; color: #000; font: 11pt/1.38 Cambria, "Charter", "Georgia", serif; }
h1 { font: 300 26pt/1.15 "Calibri Light", Calibri, Carlito, "Avenir Next", "Helvetica Neue", sans-serif; color: #1f3864; text-align: center; margin: 0; padding-bottom: 6pt; border-bottom: 1pt solid #4472c4; }
.headline, .contacts { text-align: center; margin: 0; }
.headline { margin-top: 12pt; }
a { color: #0563c1; }
h2 { font: 700 13pt/1.2 Calibri, Carlito, "Avenir Next", "Helvetica Neue", sans-serif; color: #2f5496; margin: 22pt 0 3pt; break-after: avoid; }
h2.sub { font-size: 12pt; color: #4472c4; margin-top: 8pt; }
p { margin: 0; }
ul { margin: 0; padding-left: 22pt; }
li { margin: 0 0 1pt; break-inside: avoid; }
.role { margin-top: 6pt; }
.role:first-of-type { margin-top: 0; }
.role-line { break-after: avoid; }
.dates { font-style: italic; margin-bottom: 8pt; break-after: avoid; }
.edu div { margin-top: 1pt; }
</style></head><body>
<h1>${esc(doc.name)}</h1>
<p class="headline">${esc(doc.headline)}</p>
<p class="contacts">${contacts}</p>
${section("Summary", doc.summary ? `<p>${esc(doc.summary)}</p>` : "")}
${section("Skills", skills)}
${section("Experience", experience)}
${section("Previous Experience", previous, true)}
${section(doc.projectsHeading || "Projects", projects)}
${section("Education", education)}
${extras}
</body></html>`;
}

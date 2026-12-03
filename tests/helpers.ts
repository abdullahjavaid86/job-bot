import type { z } from "zod";
import type { LLM, StructuredRequest, TextRequest } from "../src/llm/types.ts";
import type { CvDocument } from "../src/cv/document.ts";
import type { Job, Profile } from "../src/types.ts";

export function job(overrides: Partial<Job> = {}): Job {
  return {
    id: `test:${Math.random().toString(36).slice(2)}`,
    source: "test",
    title: "React Developer",
    company: `Acme-${Math.random().toString(36).slice(2, 7)}`,
    url: "https://example.com/job",
    location: "Remote",
    workMode: "remote",
    employmentType: "contract",
    salaryText: "",
    salaryMin: null,
    salaryMax: null,
    salaryCurrency: null,
    salaryPeriod: null,
    applicants: null,
    postedAt: null,
    description: "Build things with React.",
    tags: [],
    ...overrides,
  };
}

export const testProfile: Profile = {
  fullName: "Ada Khan",
  firstName: "Ada",
  lastName: "Khan",
  email: "ada@example.com",
  phone: "+92 300 0000000",
  country: "Pakistan",
  city: "Lahore",
  linkedinUrl: "https://linkedin.com/in/ada",
  githubUrl: "",
  portfolioUrl: "",
  headline: "Senior Node.js engineer",
  summary: "",
  skills: ["Node.js", "TypeScript"],
  yearsOfExperience: 8,
  experience: [],
  education: [],
  languages: ["English"],
  targetRoles: ["Node.js Developer"],
  searchKeywords: ["node"],
};

/** Scripted LLM: `structured` and `text` answer from the given functions and record every call. */
export function fakeLLM(script: {
  structured?: (req: StructuredRequest<z.ZodType>) => unknown;
  text?: (req: TextRequest) => string;
}) {
  const textCalls: TextRequest[] = [];
  const structuredCalls: Array<StructuredRequest<z.ZodType>> = [];
  const llm: LLM = {
    provider: "fake",
    supportsDocuments: false,
    maxInputChars: 60_000,
    concurrency: 1,
    async structured<T extends z.ZodType>(req: StructuredRequest<T>): Promise<z.infer<T>> {
      structuredCalls.push(req);
      if (!script.structured) throw new Error("unexpected structured call");
      return script.structured(req) as z.infer<T>;
    },
    async text(req: TextRequest): Promise<string> {
      textCalls.push(req);
      if (!script.text) throw new Error("unexpected text call");
      return script.text(req);
    },
  };
  return { llm, textCalls, structuredCalls };
}

/** A small CV in the shape of the real one. */
export const testCv: CvDocument = {
  name: "Ada Khan",
  headline: "Tech Team Lead | Senior Full-Stack Engineer | AI Architect",
  contacts: [
    { text: "+92 300 0000000", url: "" },
    { text: "ada@example.com", url: "mailto:ada@example.com" },
    { text: "LinkedIn Profile", url: "https://linkedin.com/in/ada" },
  ],
  summary: "Full-stack engineer leading teams on React and Node.",
  skills: [
    { group: "Programming Languages", items: ["JavaScript", "TypeScript", "PHP (Laravel)"] },
    { group: "Cloud & Databases", items: ["AWS (EC2, Lambda)", "PostgreSQL", "MongoDB"] },
  ],
  experience: [
    {
      title: "Technical Team Lead",
      company: "DoLogics",
      dates: "June 2026 - PRESENT",
      bullets: ["Leads RAG work.", "Runs AWS deploys."],
    },
    {
      title: "Lead Software Engineer",
      company: "DevCrew.io",
      dates: "December 2024 - May 2026",
      bullets: ["Built microservices."],
    },
  ],
  previousExperience: [{ line: "React Developer @ Maqware (2019 - 2020)", detail: "" }],
  projectsHeading: "Selected AI & SaaS Projects",
  projects: [
    {
      name: "Maxximus",
      tagline: "AI-Driven Services Platform",
      description: "Booking platform with RAG.",
    },
    { name: "Mozn", tagline: "Fintech Platform", description: "Banking data and PDF reports." },
  ],
  education: [
    {
      degree: "BS Computer Science",
      institution: "University Of Sargodha, Lahore",
      dates: "Oct 2013 - Nov 2017",
    },
  ],
  extraSections: [],
};

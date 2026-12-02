import { describe, expect, it } from "vitest";
import { trainingGigReason, trainingGigSignals } from "../src/filter/trainingGig.ts";
import { job } from "./helpers.ts";

const MICRO1 = `Pay: $100–$150/hour. Location: Global, fully remote.
We are looking for highly skilled Open-Source Software Engineers to contribute to an AI training project.
• Review AI-generated patches for correctness.
Process: Complete an AI interview of approximately 30 minutes.
Compensation is output-based. Experts are paid per task that meets the project specifications.`;

describe("trainingGigSignals", () => {
  it("flags an AI-training project on any single strong phrase", () => {
    expect(trainingGigSignals(job({ company: "micro1", description: MICRO1 }))).toEqual([
      "ai training project",
      "paid per task",
    ]);
    expect(
      trainingGigSignals(job({ description: "You will help train AI models on coding tasks." })),
    ).toEqual(["help train ai"]);
    expect(
      trainingGigSignals(
        job({ description: "Your interview recordings may be used to train our AI." }),
      ),
    ).toEqual(["recordings may be used to train our ai"]);
  });

  it("flags gig titles even when the description is bland", () => {
    expect(trainingGigSignals(job({ title: "Data Annotator (Remote)" }))).toEqual([
      "data annotator",
    ]);
    expect(trainingGigSignals(job({ title: "AI Tutor - Mathematics" }))).toEqual(["ai tutor"]);
  });

  it("needs two weak signals, counting a known platform as one", () => {
    expect(trainingGigSignals(job({ description: "Final round is an AI interview." }))).toBeNull();
    expect(
      trainingGigSignals(
        job({ company: "Mercor", description: "Final round is an AI interview." }),
      ),
    ).toEqual(["ai interview", "posted by Mercor"]);
    expect(
      trainingGigSignals(job({ description: "RLHF work. Minimum number of tasks per week." })),
    ).toEqual(["rlhf", "minimum number of tasks"]);
    expect(trainingGigSignals(job({ company: "Mercor", description: "Backend role." }))).toBeNull();
  });

  it("keeps real engineering and ML jobs", () => {
    for (const description of [
      "Build the platform our researchers use for AI training workloads on GPUs.",
      "Experience with RLHF and fine-tuning our own models is a plus.",
      "Your personal data is not used to train AI models.",
      "Roles we hire for: data annotator, data architect, data engineer, devops.",
      "",
    ])
      expect(trainingGigSignals(job({ title: "ML Engineer", description }))).toBeNull();
  });

  it("normalises case and curly apostrophes", () => {
    expect(trainingGigSignals(job({ description: "YOU’LL HELP IMPROVE AI SYSTEMS" }))).toEqual([
      "help improve ai",
    ]);
  });
});

describe("trainingGigReason", () => {
  it("quotes the signals", () => {
    expect(trainingGigReason(["paid per task", "ai interview"])).toBe(
      'looks like AI-training data work, not a hire ("paid per task", "ai interview")',
    );
  });
});

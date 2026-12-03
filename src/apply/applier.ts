import fs from "node:fs";
import path from "node:path";
import type { Page } from "playwright";
import { newPage } from "../browser.ts";
import type { LLM } from "../llm/types.ts";
import { trainingGigReason, trainingGigSignals } from "../filter/trainingGig.ts";
import { log } from "../log.ts";
import { ask as terminalAsk } from "../prompt.ts";
import type { ApplicationRecord, ApplicationStatus, Criteria, Job, Profile } from "../types.ts";
import { ensureTailoredCv } from "../cv/tailor.ts";
import type { MatchResult } from "../types.ts";
import { ensureCoverLetter, slug } from "./coverLetter.ts";
import { SUCCESS_RE, clickButton, executeActions, inventory, planStep } from "./formFiller.ts";

export interface ApplyOptions {
  model: string;
  dataDir: string;
  headless: boolean;
  cvPath: string;
  /** Upload a CV tailored to this job (falls back to the original if tailoring fails). */
  tailorCv: boolean;
  /** The job's match verdict, used to steer CV tailoring. */
  match?: Pick<MatchResult, "strengths" | "gaps">;
  /** Submit without stopping for review. */
  auto: boolean;
  /**
   * Pause and ask in the terminal at logins, bot checks, and the final submit instead of giving
   * up on the job. Needs a visible browser and a terminal.
   */
  interactive: boolean;
  maxSteps?: number;
  /** Terminal prompt; injectable for tests. */
  ask?: (question: string) => Promise<string>;
}

const MAX_STEPS = 8;
const now = () => new Date().toISOString();

async function screenshot(page: Page, dir: string, name: string): Promise<string | null> {
  try {
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${name}-${Date.now()}.png`);
    await page.screenshot({ path: file, fullPage: false });
    return file;
  } catch {
    return null;
  }
}

export async function applyToJob(
  llm: LLM,
  profile: Profile,
  criteria: Criteria,
  job: Job,
  opts: ApplyOptions,
): Promise<ApplicationRecord> {
  const ask = opts.ask ?? terminalAsk;
  const maxSteps = opts.maxSteps ?? MAX_STEPS;
  let coverLetterPath: string | null = null;
  const record = (
    status: ApplicationStatus,
    notes: string,
    shot: string | null = null,
  ): ApplicationRecord => ({
    jobId: job.id,
    method: job.source,
    status,
    at: now(),
    notes,
    screenshot: shot,
    coverLetterPath,
  });

  if (job.source === "toptal") {
    return record(
      "needs_manual",
      "Toptal jobs require membership in the Toptal network; apply via toptal.com after screening.",
    );
  }

  const problems: string[] = [];
  const gig = trainingGigSignals(job);
  if (gig) return record("skipped", `Skipped: ${trainingGigReason(gig)}.`);

  const coverLetter = async () => {
    const cl = await ensureCoverLetter(llm, opts.model, profile, criteria, job, opts.dataDir);
    coverLetterPath = cl.path;
    return cl;
  };

  let uploadCv: string | null = null;
  const cv = async () => {
    if (uploadCv) return uploadCv;
    uploadCv = opts.cvPath;
    if (opts.tailorCv) {
      try {
        uploadCv = (
          await ensureTailoredCv({
            llm,
            model: opts.model,
            cvPath: opts.cvPath,
            dataDir: opts.dataDir,
            job,
            ...(opts.match ? { match: opts.match } : {}),
          })
        ).pdfPath;
        log.info(`  tailored CV: ${uploadCv}`);
      } catch (err) {
        const msg = `tailored CV failed, uploaded the original: ${(err as Error).message.split("\n")[0]}`;
        problems.push(msg);
        log.warn(`  ${msg}`);
      }
    }
    return uploadCv;
  };

  let page = await newPage(opts.dataDir, opts.headless);
  const shot = (name: string) =>
    screenshot(page, path.join(opts.dataDir, "screenshots"), `${slug(job.id)}-${name}`);
  const history: string[] = [];
  const unanswered = new Set<string>();

  const walk = async (): Promise<ApplicationRecord> => {
    await page.goto(job.applyUrl ?? job.url, { waitUntil: "domcontentloaded", timeout: 45_000 });
    await page.waitForTimeout(2500);

    let step = 1;
    while (step <= maxSteps) {
      const inv = await inventory(page);
      if (SUCCESS_RE.test(inv.bodyText) && step > 1)
        return record(
          "applied",
          `Submitted after ${step - 1} step(s). ${problems.join("; ")}`.trim(),
          await shot("submitted"),
        );
      const plan = await planStep(llm, opts.model, inv, { profile, criteria, job, step, history });
      log.info(`  step ${step}: ${plan.pageState} — ${plan.note}`);
      plan.unanswered.forEach((u) => unanswered.add(u));

      switch (plan.pageState) {
        case "submitted":
          return record("applied", plan.note, await shot("submitted"));
        case "already_applied":
          return record("skipped", "Already applied according to the page.");
        case "ai_training":
          return record(
            "skipped",
            `Skipped: AI-training data work, not a hire. ${plan.note} (${inv.url})`,
            await shot("ai-training"),
          );
        case "not_applicable":
          return record("needs_manual", `Not a fillable application: ${plan.note} (${inv.url})`);
        case "login_required":
        case "blocked": {
          const login = plan.pageState === "login_required";
          if (opts.interactive) {
            await page.bringToFront();
            const answer = await ask(
              `  ${login ? "Sign in" : "Clear the bot check"} in the browser window, go back to the application page if it moved you, then press Enter (s to move on): `,
            );
            if (answer !== "s") continue;
          }
          return login
            ? record(
                "login_required",
                `Login required at ${inv.url}. Sign in inside the bot's browser window, then run apply again; this job will be retried.`,
                await shot("login"),
              )
            : record(
                "needs_manual",
                `Bot check / CAPTCHA at ${inv.url}. ${plan.note}`,
                await shot("blocked"),
              );
        }
        default:
          break;
      }

      problems.push(...(await executeActions(page, plan, inv, { cv, coverLetter })));
      history.push(
        `step ${step}: ${plan.fieldActions.filter((a) => a.action !== "skip").length} fields, ${plan.pageState}, clicked "${inv.buttons.find((b) => b.id === plan.nextButtonId)?.text ?? "nothing"}"`,
      );

      if (!plan.nextButtonId)
        return record(
          "needs_manual",
          `Filled fields but found no button to continue at ${inv.url}. ${plan.note}`,
          await shot("stuck"),
        );

      if (plan.nextButtonIsFinalSubmit && (unanswered.size > 0 || !opts.auto)) {
        const reviewShot = await shot("review");
        const open =
          unanswered.size > 0
            ? `${unanswered.size} required question(s) need you: ${[...unanswered].join("; ")}`
            : "";
        if (!opts.interactive)
          return record(
            "needs_manual",
            open
              ? `Ready to submit but ${open}`
              : `Form filled and ready; stopped before final submit (run with --auto to submit). Left open at ${inv.url}`,
            reviewShot,
          );
        await page.bringToFront();
        if (open) log.info(`  ${open}. Answer them in the browser before submitting.`);
        const answer = await ask(
          `  Submit "${job.title}" at ${job.company}? [y] submit  [n] leave it open for me  [s] skip this job: `,
        );
        if (answer === "s") return record("skipped", "Skipped at the review prompt.", reviewShot);
        if (answer !== "y")
          return record(
            "needs_manual",
            `Left open for you at ${inv.url}.${open ? ` ${open}` : ""}`,
            reviewShot,
          );
      }

      page = await clickButton(page, plan.nextButtonId);
      await page.waitForTimeout(2000);
      if (plan.nextButtonIsFinalSubmit) {
        const text = await page.evaluate(() => document.body?.innerText ?? "").catch(() => "");
        const afterShot = await shot("after-submit");
        return SUCCESS_RE.test(text)
          ? record("applied", `Submitted. ${problems.join("; ")}`.trim(), afterShot)
          : record(
              "needs_manual",
              `Clicked submit but no confirmation text detected at ${page.url()}; check the screenshot.`,
              afterShot,
            );
      }
      step++;
    }
    return record(
      "needs_manual",
      `Stopped after ${maxSteps} steps without reaching submit. ${history.join(" | ")}`,
      await shot("maxsteps"),
    );
  };

  let rec: ApplicationRecord;
  try {
    rec = await walk();
  } catch (err) {
    rec = record("failed", `Error: ${(err as Error).message.split("\n")[0]}`, await shot("error"));
  }
  const leaveOpen =
    !opts.auto && (rec.status === "needs_manual" || rec.status === "login_required");
  if (!leaveOpen) await page.close().catch(() => null);
  return rec;
}

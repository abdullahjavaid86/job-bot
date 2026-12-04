import { Cron } from "croner";
import { log } from "../log.ts";
import type { ControlStore, RunRecord, Schedule } from "../store/control.ts";
import { RunBusyError, type RunManager } from "./runs.ts";

export type CronCheck = { ok: true; next: string[] } | { ok: false; error: string };

/** Validate a cron expression (5 fields, or 6 with seconds) and list its next run times. */
export function checkCron(expr: string, timezone = "", count = 3): CronCheck {
  try {
    const cron = new Cron(expr, { paused: true, ...(timezone ? { timezone } : {}) });
    const next = cron.nextRuns(count).map((d) => d.toISOString());
    cron.stop();
    return next.length ? { ok: true, next } : { ok: false, error: "never runs" };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}

/**
 * Fires enabled schedules while the dashboard process is running. Scheduled runs are never
 * interactive: nobody is there to answer, so the bot leaves anything that needs a person for
 * review instead of waiting.
 */
export class Scheduler {
  private readonly jobs = new Map<number, Cron>();

  private readonly control: ControlStore;
  private readonly runs: RunManager;
  private readonly blocked: () => string | null;

  /** `blocked` returns why no run may start now (e.g. no CV), or null. */
  constructor(control: ControlStore, runs: RunManager, blocked: () => string | null = () => null) {
    this.control = control;
    this.runs = runs;
    this.blocked = blocked;
  }

  reload(): void {
    this.stopAll();
    for (const s of this.control.listSchedules()) {
      if (!s.enabled) continue;
      const check = checkCron(s.cron, s.timezone);
      if (!check.ok) {
        log.warn(`schedule "${s.name}": ${check.error}; not scheduled`);
        continue;
      }
      this.jobs.set(
        s.id,
        new Cron(s.cron, { ...(s.timezone ? { timezone: s.timezone } : {}), catch: true }, () => {
          this.fire(s.id);
        }),
      );
    }
  }

  nextRun(scheduleId: number): string | null {
    return this.jobs.get(scheduleId)?.nextRun()?.toISOString() ?? null;
  }

  /** Start the schedule's task now; records a skipped run if another run is going or runs are blocked. */
  fire(scheduleId: number): RunRecord | undefined {
    const s = this.control.getSchedule(scheduleId);
    if (!s) return undefined;
    const reason = this.blocked();
    if (reason) return this.skip(s, reason);
    try {
      const run = this.runs.start(s.task, "schedule", s.id, false);
      log.info(`schedule "${s.name}": started run #${run.id}`);
      return run;
    } catch (err) {
      if (!(err instanceof RunBusyError)) throw err;
      return this.skip(s, err.message);
    }
  }

  private skip(s: Schedule, reason: string): RunRecord | undefined {
    const skipped = this.control.startRun(s.task, "schedule", s.id, "skipped");
    this.control.finishRun(
      skipped.id,
      "skipped",
      null,
      `Skipped at the scheduled time: ${reason}\n`,
    );
    log.warn(`schedule "${s.name}": skipped; ${reason}`);
    return this.control.getRun(skipped.id);
  }

  stopAll(): void {
    for (const job of this.jobs.values()) job.stop();
    this.jobs.clear();
  }
}

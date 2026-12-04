import { describe, expect, it } from "vitest";
import { LOGIN_SITES, looksSignedOut, signIn, type LoginPage } from "../src/login.ts";
import { RunSettings, TASK_LABELS, TaskSpec, taskArgs } from "../src/runner/tasks.ts";
import { ScheduleInput } from "../src/store/control.ts";

describe("looksSignedOut", () => {
  it("recognises each site's sign-in redirect", () => {
    for (const url of [
      "https://account.ycombinator.com/authenticate?continue=https%3A%2F%2Fwww.workatastartup.com%2Fapplication",
      "https://wellfound.com/login?redirect_to=%2Fjobs%2Fapplications",
      "https://www.linkedin.com/authwall?trk=foo",
      "https://www.linkedin.com/login?session_redirect=x",
      "https://www.linkedin.com/checkpoint/challenge/abc",
      "https://secure.indeed.com/auth?continue=https%3A%2F%2Fmyjobs.indeed.com",
      "https://example.com/users/sign_in",
      // Seen live 2026-12-04: YC sends signed-out visitors to its account root.
      "https://account.ycombinator.com/?continue=https%3A%2F%2Fwww.workatastartup.com%2Fapplication",
      "https://wellfound.com/login?after_sign_in=%2Fjobs%2Fapplications",
    ])
      expect(looksSignedOut(url), url).toBe(true);
  });
  it("treats members' pages as signed in", () => {
    for (const url of [
      "https://www.workatastartup.com/application",
      "https://wellfound.com/jobs/applications",
      "https://www.linkedin.com/feed/",
      "https://myjobs.indeed.com/applied",
    ])
      expect(looksSignedOut(url), url).toBe(false);
  });
});

describe("login task", () => {
  it("passes the site to the CLI", () => {
    const task = TaskSpec.parse({ command: "login", site: "yc" });
    expect(taskArgs(task, RunSettings.parse({}))).toEqual([
      "--provider",
      "anthropic",
      "login",
      "yc",
    ]);
    expect(TASK_LABELS.login).toBe("Sign in to a site");
    expect(TaskSpec.safeParse({ command: "login", site: "myspace" }).success).toBe(false);
  });
  it("cannot be scheduled: signing in needs you there", () => {
    const r = ScheduleInput.safeParse({
      name: "x",
      cron: "0 2 * * *",
      task: { command: "login", site: "yc" },
    });
    expect(r.success).toBe(false);
  });
});

/** A page whose URL after visiting the members-only check page is `landing`. */
function fakePage(landing: string) {
  const visited: string[] = [];
  let current = "";
  const page: LoginPage = {
    goto: async (url) => {
      visited.push(url);
      current = url === LOGIN_SITES.yc.checkUrl ? landing : url;
    },
    url: () => current,
    bringToFront: async () => {},
    waitForTimeout: async () => {},
  };
  return { page, visited };
}

const now = () => new Date("2026-12-04T12:00:00Z");

describe("signIn", () => {
  it("opens the sign-in page, waits for the user, then checks and saves the result", async () => {
    const { page, visited } = fakePage("https://www.workatastartup.com/application");
    const questions: string[] = [];
    const saved: unknown[] = [];
    const result = await signIn("yc", {
      page,
      ask: async (q) => {
        questions.push(q);
        return "";
      },
      save: (s) => saved.push(s),
      now,
    });
    expect(visited).toEqual([LOGIN_SITES.yc.signInUrl, LOGIN_SITES.yc.checkUrl]);
    expect(questions[0]).toMatch(/Sign in to Y Combinator in the browser window/);
    expect(result).toEqual({ signedIn: true, checkedAt: "2026-12-04T12:00:00.000Z" });
    expect(saved).toEqual([result]);
  });

  it("records a failed sign-in", async () => {
    const { page } = fakePage("https://account.ycombinator.com/authenticate?continue=x");
    const saved: unknown[] = [];
    const result = await signIn("yc", {
      page,
      ask: async () => "",
      save: (s) => saved.push(s),
      now,
    });
    expect(result?.signedIn).toBe(false);
    expect(saved).toHaveLength(1);
  });

  it("counts landing on another site as signed out", async () => {
    const { page } = fakePage("https://www.ycombinator.com/");
    const result = await signIn("yc", { page, ask: async () => "", save: () => {}, now });
    expect(result?.signedIn).toBe(false);
  });

  it("does nothing when the user skips", async () => {
    const { page, visited } = fakePage("https://www.workatastartup.com/application");
    const saved: unknown[] = [];
    expect(
      await signIn("yc", { page, ask: async () => "s", save: (s) => saved.push(s), now }),
    ).toBeNull();
    expect(visited).toEqual([LOGIN_SITES.yc.signInUrl]);
    expect(saved).toEqual([]);
  });
});

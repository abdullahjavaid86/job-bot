import type { LoginSite, LoginStatus } from "./sources/settings.ts";

/**
 * Sites the bot signs in to once, in its own browser profile; the session is kept between runs.
 * `checkUrl` is a members-only page: signed out, the site redirects it to a sign-in page.
 */
export const LOGIN_SITES: Record<
  LoginSite,
  { label: string; signInUrl: string; checkUrl: string }
> = {
  yc: {
    label: "Y Combinator",
    signInUrl:
      "https://account.ycombinator.com/authenticate?continue=https%3A%2F%2Fwww.workatastartup.com%2Fapplication",
    checkUrl: "https://www.workatastartup.com/application",
  },
  wellfound: {
    label: "Wellfound",
    signInUrl: "https://wellfound.com/login",
    checkUrl: "https://wellfound.com/jobs/applications",
  },
  linkedin: {
    label: "LinkedIn",
    signInUrl: "https://www.linkedin.com/login",
    checkUrl: "https://www.linkedin.com/feed/",
  },
  indeed: {
    label: "Indeed",
    signInUrl: "https://secure.indeed.com/auth",
    checkUrl: "https://myjobs.indeed.com/",
  },
};

/**
 * Whether a URL is a sign-in, sign-up, or security-check page rather than a members' page: a
 * sign-in path, or a "send me back after signing in" parameter (YC uses its account root with
 * `?continue=`).
 */
export function looksSignedOut(url: string): boolean {
  const { pathname, searchParams } = new URL(url);
  const signInPath =
    /\/(login|signin|sign-in|sign_in|signup|authenticate|auth|authwall|checkpoint|uas\/login)(\/|$)/i.test(
      pathname,
    );
  const returnParam = [
    "continue",
    "session_redirect",
    "after_sign_in",
    "redirect_to",
    "return_to",
    "returnUrl",
    "next",
  ].some((p) => searchParams.has(p));
  return signInPath || returnParam;
}

/** The bits of a Playwright page the sign-in needs; tests pass a fake. */
export interface LoginPage {
  goto(url: string): Promise<unknown>;
  url(): string;
  bringToFront(): Promise<void>;
  waitForTimeout(ms: number): Promise<void>;
}

export interface SignInDeps {
  page: LoginPage;
  ask: (question: string) => Promise<string>;
  save: (status: LoginStatus) => void;
  now?: () => Date;
}

/**
 * Opens the site's sign-in page, waits for the user to sign in, then checks a members-only page.
 * Returns the saved result, or null when the user skipped.
 */
export async function signIn(site: LoginSite, deps: SignInDeps): Promise<LoginStatus | null> {
  const { label, signInUrl, checkUrl } = LOGIN_SITES[site];
  await deps.page.goto(signInUrl);
  await deps.page.bringToFront();
  const answer = await deps.ask(
    `Sign in to ${label} in the browser window (two-factor codes too), then press Done. s to cancel: `,
  );
  if (answer === "s") return null;
  await deps.page.goto(checkUrl);
  await deps.page.waitForTimeout(2000);
  const status: LoginStatus = {
    // Signed in = the members page stayed put: no sign-in page, no hop to another host.
    signedIn:
      !looksSignedOut(deps.page.url()) && new URL(deps.page.url()).host === new URL(checkUrl).host,
    checkedAt: (deps.now?.() ?? new Date()).toISOString(),
  };
  deps.save(status);
  return status;
}

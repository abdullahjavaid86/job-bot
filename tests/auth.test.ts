import { describe, expect, it } from "vitest";
import {
  AuthPolicy,
  hashPassword,
  LoginThrottle,
  Sessions,
  verifyPassword,
} from "../src/dashboard/auth.ts";

const MIN = 60_000;
const policy = (p: Partial<AuthPolicy> = {}) => AuthPolicy.parse(p);

function clock(start = 1_000_000) {
  const c = { t: start, now: () => c.t, add: (ms: number) => (c.t += ms) };
  return c;
}

describe("password hashing", () => {
  it("verifies the right password and rejects others", async () => {
    const stored = await hashPassword("correct horse");
    expect(stored).toMatch(/^scrypt\$16384\$8\$1\$[^$]+\$[^$]+$/);
    expect(await verifyPassword("correct horse", stored)).toBe(true);
    expect(await verifyPassword("correct horsE", stored)).toBe(false);
  });
  it("salts every hash", async () => {
    expect(await hashPassword("same pass")).not.toBe(await hashPassword("same pass"));
  });
  it("treats a malformed stored value as a mismatch", async () => {
    expect(await verifyPassword("x", "")).toBe(false);
    expect(await verifyPassword("x", "scrypt$1$2$3$abc")).toBe(false);
    expect(await verifyPassword("x", "bcrypt$16384$8$1$AAAA$AAAA")).toBe(false);
  });
});

describe("AuthPolicy", () => {
  it("defaults to a 15 minute idle lock and no focus lock", () => {
    expect(policy()).toEqual({ idleMinutes: 15, lockOnBlur: false, blurGraceSeconds: 30 });
  });
  it("rejects out-of-range values", () => {
    expect(AuthPolicy.safeParse({ idleMinutes: -1 }).success).toBe(false);
    expect(AuthPolicy.safeParse({ idleMinutes: 1441 }).success).toBe(false);
    expect(AuthPolicy.safeParse({ blurGraceSeconds: 601 }).success).toBe(false);
  });
});

describe("Sessions", () => {
  it("expires after the idle time without user activity, even while polled", () => {
    const c = clock();
    const s = new Sessions(c.now);
    const token = s.create();
    for (let i = 0; i < 14; i++) {
      c.add(MIN);
      expect(s.get(token, policy(), { activity: false })).not.toBeNull();
    }
    c.add(MIN + 1);
    expect(s.get(token, policy(), { activity: false })).toBeNull();
    // Dropped for good, not just reported as expired once.
    expect(s.get(token, policy({ idleMinutes: 0 }), { activity: true })).toBeNull();
  });
  it("activity pushes the idle deadline back", () => {
    const c = clock();
    const s = new Sessions(c.now);
    const token = s.create();
    const poll = (minutes: number) => {
      for (let i = 0; i < minutes; i++) {
        c.add(MIN);
        s.get(token, policy(), { activity: false });
      }
    };
    poll(10);
    s.get(token, policy(), { activity: true });
    poll(14);
    expect(s.get(token, policy(), { activity: false })).not.toBeNull();
  });
  it("ends a session after 3 minutes without any request, even with no idle lock", () => {
    const c = clock();
    const s = new Sessions(c.now);
    const token = s.create();
    c.add(3 * MIN - 1);
    expect(s.get(token, policy({ idleMinutes: 0 }), { activity: false })).not.toBeNull();
    c.add(3 * MIN + 1);
    expect(s.get(token, policy({ idleMinutes: 0 }), { activity: false })).toBeNull();
  });
  it("never expires on idle when the idle lock is off", () => {
    const c = clock();
    const s = new Sessions(c.now);
    const token = s.create();
    for (let i = 0; i < 100; i++) {
      c.add(2 * MIN);
      expect(s.get(token, policy({ idleMinutes: 0 }), { activity: false })).not.toBeNull();
    }
  });
  it("unknown tokens are null", () => {
    expect(new Sessions().get("nope", policy(), { activity: false })).toBeNull();
  });
  it("revoking closes the session's open streams", () => {
    const s = new Sessions();
    const a = s.create();
    const b = s.create();
    const closed: string[] = [];
    s.attachStream(a, () => closed.push("a"));
    s.attachStream(b, () => closed.push("b"));
    s.revoke(a);
    expect(closed).toEqual(["a"]);
    expect(s.get(a, policy(), { activity: false })).toBeNull();
    s.revokeAll();
    expect(closed).toEqual(["a", "b"]);
    expect(s.get(b, policy(), { activity: false })).toBeNull();
  });
  it("a detached stream is not closed later", () => {
    const s = new Sessions();
    const a = s.create();
    const closed: string[] = [];
    const detach = s.attachStream(a, () => closed.push("a"));
    detach();
    s.revoke(a);
    expect(closed).toEqual([]);
  });
  it("sweep drops expired sessions and closes their streams", () => {
    const c = clock();
    const s = new Sessions(c.now);
    const a = s.create();
    const closed: string[] = [];
    s.attachStream(a, () => closed.push("a"));
    c.add(16 * MIN);
    s.sweep(policy());
    expect(closed).toEqual(["a"]);
  });
  it("a confirmation lasts 5 minutes", () => {
    const c = clock();
    const s = new Sessions(c.now);
    const token = s.create();
    expect(s.confirmed(token)).toBe(false);
    s.confirm(token);
    c.add(5 * MIN - 1);
    expect(s.confirmed(token)).toBe(true);
    c.add(2);
    expect(s.confirmed(token)).toBe(false);
  });
  it("tokens are long and unique", () => {
    const s = new Sessions();
    const a = s.create();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(s.create()).not.toBe(a);
  });
});

describe("LoginThrottle", () => {
  it("allows 5 failures, then waits 30 s, doubling up to 15 minutes", () => {
    const c = clock();
    const t = new LoginThrottle(c.now);
    for (let i = 0; i < 5; i++) {
      expect(t.check()).toBe(0);
      t.fail();
    }
    expect(t.check()).toBe(30);
    c.add(30_000);
    expect(t.check()).toBe(0);
    t.fail();
    expect(t.check()).toBe(60);
    for (let i = 0; i < 10; i++) {
      c.add(10_000_000);
      t.fail();
    }
    expect(t.check()).toBe(900);
  });
  it("a success resets the count", () => {
    const t = new LoginThrottle();
    for (let i = 0; i < 5; i++) t.fail();
    t.succeed();
    t.fail();
    expect(t.check()).toBe(0);
  });
});

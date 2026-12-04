import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from "node:crypto";
import { z } from "zod";

/** When the dashboard locks itself. Saved with the password hash. */
export const AuthPolicy = z.object({
  /** Minutes without user activity before the tab locks; 0 never locks on idle. */
  idleMinutes: z.number().int().min(0).max(1440).default(15),
  /** Lock when the window loses focus or the tab is hidden, after the grace period. */
  lockOnBlur: z.boolean().default(false),
  blurGraceSeconds: z.number().int().min(0).max(600).default(30),
});
export type AuthPolicy = z.infer<typeof AuthPolicy>;

export const StoredAuth = AuthPolicy.extend({ hash: z.string().min(1) });
export type StoredAuth = z.infer<typeof StoredAuth>;

export const Password = z
  .string()
  .min(8, "use at least 8 characters")
  .max(200, "use at most 200 characters");

const N = 16384;
const R = 8;
const P = 1;
const KEY_LEN = 64;

const derive = (password: string, salt: Buffer, opts: ScryptOptions) =>
  new Promise<Buffer>((resolve, reject) =>
    scrypt(password.normalize("NFKC"), salt, KEY_LEN, opts, (err, key) =>
      err ? reject(err) : resolve(key),
    ),
  );

/** `scrypt$N$r$p$<salt>$<key>`, base64url parts. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, { N, r: R, p: P });
  return ["scrypt", N, R, P, salt.toString("base64url"), key.toString("base64url")].join("$");
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [n, r, p] = parts.slice(1, 4).map(Number);
  // Only our own parameters: a tampered row must not make verification arbitrarily expensive.
  if (n !== N || r !== R || p !== P) return false;
  const expected = Buffer.from(parts[5]!, "base64url");
  if (expected.length !== KEY_LEN) return false;
  const key = await derive(password, Buffer.from(parts[4]!, "base64url"), { N, r: R, p: P });
  return timingSafeEqual(key, expected);
}

/** A tab that stops requesting (closed) is let go after this; open tabs poll every 8 s. */
const HEARTBEAT_MS = 3 * 60_000;
const CONFIRM_MS = 5 * 60_000;

interface Session {
  lastSeen: number;
  lastActive: number;
  confirmedUntil: number;
  streams: Set<() => void>;
}

/** Unlocked tabs, in memory: a restart locks every tab. */
export class Sessions {
  private readonly map = new Map<string, Session>();
  private readonly now: () => number;

  constructor(now: () => number = Date.now) {
    this.now = now;
  }

  create(): string {
    const token = randomBytes(32).toString("base64url");
    const t = this.now();
    this.map.set(token, { lastSeen: t, lastActive: t, confirmedUntil: 0, streams: new Set() });
    return token;
  }

  private expired(s: Session, policy: AuthPolicy, t: number): boolean {
    if (t - s.lastSeen > HEARTBEAT_MS) return true;
    return policy.idleMinutes > 0 && t - s.lastActive > policy.idleMinutes * 60_000;
  }

  /** The live session for a token, touching it; `activity` marks the user as present. */
  get(token: string, policy: AuthPolicy, opts: { activity: boolean }): Session | null {
    const s = this.map.get(token);
    if (!s) return null;
    const t = this.now();
    if (this.expired(s, policy, t)) {
      this.revoke(token);
      return null;
    }
    s.lastSeen = t;
    if (opts.activity) s.lastActive = t;
    return s;
  }

  revoke(token: string): void {
    const s = this.map.get(token);
    if (!s) return;
    this.map.delete(token);
    for (const close of s.streams) close();
  }

  revokeAll(): void {
    for (const token of this.map.keys()) this.revoke(token);
  }

  sweep(policy: AuthPolicy): void {
    const t = this.now();
    for (const [token, s] of this.map) if (this.expired(s, policy, t)) this.revoke(token);
  }

  /** Close `close` when the session ends; returns a detach function for when it ends first. */
  attachStream(token: string, close: () => void): () => void {
    const s = this.map.get(token);
    if (!s) return () => {};
    s.streams.add(close);
    return () => s.streams.delete(close);
  }

  confirm(token: string): void {
    const s = this.map.get(token);
    if (s) s.confirmedUntil = this.now() + CONFIRM_MS;
  }

  confirmed(token: string): boolean {
    const s = this.map.get(token);
    return Boolean(s && this.now() < s.confirmedUntil);
  }
}

const FREE_FAILURES = 5;
const FIRST_WAIT_S = 30;
const MAX_WAIT_S = 15 * 60;

/** Slows password guessing: free tries, then a doubling wait. */
export class LoginThrottle {
  private failures = 0;
  private lastFailure = 0;
  private readonly now: () => number;

  constructor(now: () => number = Date.now) {
    this.now = now;
  }

  private waitSeconds(): number {
    if (this.failures < FREE_FAILURES) return 0;
    return Math.min(MAX_WAIT_S, FIRST_WAIT_S * 2 ** (this.failures - FREE_FAILURES));
  }

  /** Seconds until another login may be tried; 0 when allowed now. */
  check(): number {
    const until = this.lastFailure + this.waitSeconds() * 1000;
    return Math.max(0, Math.ceil((until - this.now()) / 1000));
  }

  fail(): void {
    this.failures += 1;
    this.lastFailure = this.now();
  }

  succeed(): void {
    this.failures = 0;
  }
}

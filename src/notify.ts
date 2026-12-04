import { execFile } from "node:child_process";
import { log } from "./log.ts";

export interface Notice {
  title: string;
  subtitle?: string;
  message: string;
}

/** An AppleScript string literal; questions come from scraped pages, so nothing is trusted. */
export const appleScriptString = (s: string) =>
  `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

const oneLine = (s: string, max: number) => {
  const flat = s.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
};

export function notificationScript(n: Notice): string {
  const subtitle = n.subtitle ? ` subtitle ${appleScriptString(oneLine(n.subtitle, 80))}` : "";
  return `display notification ${appleScriptString(oneLine(n.message, 220))} with title ${appleScriptString(oneLine(n.title, 60))}${subtitle} sound name "Glass"`;
}

type Run = (file: string, args: string[], done: (err: Error | null) => void) => unknown;

/** Posts a macOS notification. Never throws: a missed banner must not break a run. */
export function macNotify(n: Notice, run: Run = execFile): void {
  run("osascript", ["-e", notificationScript(n)], (err) => {
    if (err) log.warn(`notification failed: ${err.message}`);
  });
}

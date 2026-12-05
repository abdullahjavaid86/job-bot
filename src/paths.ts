import path from "node:path";
import process from "node:process";

/**
 * The folder holding `.env`, `cv.pdf`, `instructions.txt`, and `data/`. The CLI uses the folder
 * it runs in; the desktop app and its `jobcrane` command set `JOBCRANE_HOME` to the app's own folder.
 */
export function appHome(env: NodeJS.ProcessEnv = process.env, cwd = process.cwd()): string {
  return path.resolve(env.JOBCRANE_HOME || cwd);
}

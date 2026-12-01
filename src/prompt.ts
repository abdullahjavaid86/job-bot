import process from "node:process";
import { createInterface } from "node:readline/promises";

/** One line of input from the terminal, trimmed and lower-cased. */
export async function ask(question: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await rl.question(question)).trim().toLowerCase();
  } finally {
    rl.close();
  }
}

import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.ts";
import { appHome } from "../src/paths.ts";

describe("appHome", () => {
  it("is the current folder by default", () => {
    expect(appHome({}, "/p")).toBe(path.resolve("/p"));
  });
  it("is JOBCRANE_HOME when set, spaces and accents included", () => {
    expect(appHome({ JOBCRANE_HOME: "/h é" }, "/p")).toBe(path.resolve("/h é"));
  });
  it("ignores an empty JOBCRANE_HOME", () => {
    expect(appHome({ JOBCRANE_HOME: "" }, "/p")).toBe(path.resolve("/p"));
  });
});

describe("loadConfig under JOBCRANE_HOME", () => {
  it("puts data and instructions in the app home", () => {
    const saved = { home: process.env.JOBCRANE_HOME, data: process.env.JOBCRANE_DATA_DIR };
    process.env.JOBCRANE_HOME = "/h é";
    delete process.env.JOBCRANE_DATA_DIR;
    try {
      const c = loadConfig();
      expect(c.dataDir).toBe(path.resolve("/h é", "data"));
      expect(c.instructionsPath).toBe(path.resolve("/h é", "instructions.txt"));
    } finally {
      if (saved.home === undefined) delete process.env.JOBCRANE_HOME;
      else process.env.JOBCRANE_HOME = saved.home;
      if (saved.data !== undefined) process.env.JOBCRANE_DATA_DIR = saved.data;
    }
  });
});

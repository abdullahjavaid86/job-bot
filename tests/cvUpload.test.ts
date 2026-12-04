import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CvError, cvStatus, MAX_CV_BYTES, saveCv } from "../src/profile/extract.ts";

const pdf = (body = "hello") => Buffer.from(`%PDF-1.7\n${body}\n%%EOF`);

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "jobbot-cv-"));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("cvStatus", () => {
  it("reports a missing CV", () => {
    expect(cvStatus(dir)).toEqual({ present: false, name: null, size: null, updatedAt: null });
  });
  it("reports resume.pdf when that is the only CV", () => {
    fs.writeFileSync(path.join(dir, "resume.pdf"), pdf());
    expect(cvStatus(dir)).toMatchObject({ present: true, name: "resume.pdf", size: pdf().length });
    expect(Date.parse(cvStatus(dir).updatedAt!)).not.toBeNaN();
  });
});

describe("saveCv", () => {
  it("writes cv.pdf, which then wins over resume.pdf", () => {
    fs.writeFileSync(path.join(dir, "resume.pdf"), pdf("old"));
    const status = saveCv(dir, pdf("new"));
    expect(status).toMatchObject({ present: true, name: "cv.pdf", size: pdf("new").length });
    expect(fs.readFileSync(path.join(dir, "cv.pdf"), "utf8")).toContain("new");
    expect(cvStatus(dir).name).toBe("cv.pdf");
  });
  it("replaces an existing cv.pdf and leaves no temp file behind", () => {
    saveCv(dir, pdf("first"));
    saveCv(dir, pdf("second"));
    expect(fs.readFileSync(path.join(dir, "cv.pdf"), "utf8")).toContain("second");
    expect(fs.readdirSync(dir)).toEqual(["cv.pdf"]);
  });
  it("rejects a file that is not a PDF and keeps the old CV", () => {
    saveCv(dir, pdf("keep me"));
    expect(() => saveCv(dir, Buffer.from("PK\u0003\u0004 a docx"))).toThrow(CvError);
    expect(() => saveCv(dir, Buffer.from("PK"))).toThrow(/PDF/);
    expect(fs.readFileSync(path.join(dir, "cv.pdf"), "utf8")).toContain("keep me");
    expect(fs.readdirSync(dir)).toEqual(["cv.pdf"]);
  });
  it("rejects an empty file", () => {
    expect(() => saveCv(dir, Buffer.alloc(0))).toThrow(/empty/);
    expect(cvStatus(dir).present).toBe(false);
  });
  it("rejects a file over 10 MB", () => {
    expect(MAX_CV_BYTES).toBe(10 * 1024 * 1024);
    const big = Buffer.concat([pdf(), Buffer.alloc(MAX_CV_BYTES)]);
    expect(() => saveCv(dir, big)).toThrow(/10 MB/);
    expect(cvStatus(dir).present).toBe(false);
  });
});

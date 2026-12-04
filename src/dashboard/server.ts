import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { z } from "zod";
import { coverLetterPath } from "../apply/coverLetter.ts";
import { tailoredCvPaths } from "../cv/tailor.ts";
import { readLock } from "../runner/lock.ts";
import { RunBusyError, type RunEvent, type RunManager } from "../runner/runs.ts";
import { checkCron, type Scheduler } from "../runner/scheduler.ts";
import { TASK_LABELS, TaskSpec } from "../runner/tasks.ts";
import { sourceCatalog } from "../sources/index.ts";
import { ScheduleInput, type ControlStore } from "../store/control.ts";
import { MatchQuery, type StateStore } from "../store/state.ts";
import { ApplicationStatus, Criteria, DEFAULT_CRITERIA, type Job, type Profile } from "../types.ts";

export interface DashboardOptions {
  store: StateStore;
  control: ControlStore;
  runs: RunManager;
  scheduler: Scheduler;
  dataDir: string;
  /** Read on every request so edits to criteria.json apply without a restart. */
  minScore: () => number;
  /** Contact details shown as copy buttons; null until the CV has been read. */
  profile: () => Profile | null;
  /** Returns the saved letter for the job, writing one first if missing or if asked to. */
  coverLetter: (job: Job, regenerate: boolean) => Promise<{ path: string; text: string }>;
  /** Returns the job's tailored CV PDF, writing one first if missing or if asked to. */
  tailoredCv: (job: Job, regenerate: boolean) => Promise<{ pdfPath: string }>;
  port: number;
}

export interface DashboardHandle {
  port: number;
  close(): void;
}

const PUBLIC = path.join(import.meta.dirname, "public");
const STATIC: Record<string, { file: string; type: string }> = {
  "/": { file: "index.html", type: "text/html; charset=utf-8" },
  "/app.css": { file: "app.css", type: "text/css; charset=utf-8" },
  "/app.js": { file: "app.js", type: "text/javascript; charset=utf-8" },
};

class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function json(res: http.ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

async function readJson(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const raw = Buffer.concat(chunks).toString("utf8");
  try {
    const v: unknown = JSON.parse(raw || "{}");
    if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
  } catch {
    // Reported as a 400 below.
  }
  throw new HttpError(400, "body must be a JSON object");
}

const invalid = (issues: z.core.$ZodIssue[]) =>
  new HttpError(400, issues.map((i) => `${i.path.join(".") || "value"}: ${i.message}`).join("; "));

function parse<T extends z.ZodType>(schema: T, value: unknown): z.infer<T> {
  const r = schema.safeParse(value);
  if (r.success) return r.data;
  throw invalid(r.error.issues);
}

/**
 * The dashboard can start processes, so only this machine's pages may use it: the Host must be
 * the loopback address (blocks DNS rebinding), cross-origin requests are refused, and changes
 * must be JSON (cross-site forms cannot send that without a preflight we never grant).
 */
function guard(req: http.IncomingMessage, port: number): void {
  const host = req.headers.host ?? "";
  if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`)
    throw new HttpError(403, "dashboard only answers on 127.0.0.1");
  const origin = req.headers.origin;
  if (origin && origin !== `http://127.0.0.1:${port}` && origin !== `http://localhost:${port}`)
    throw new HttpError(403, "cross-origin request refused");
  if (req.method !== "GET" && req.method !== "HEAD") {
    const type = req.headers["content-type"] ?? "";
    if (!type.startsWith("application/json"))
      throw new HttpError(415, "send changes as application/json");
  }
}

const FILE_TYPES: Record<string, string> = {
  ".png": "image/png",
  ".pdf": "application/pdf",
  ".txt": "text/plain; charset=utf-8",
};

/** Serve a file only if it lives under data/screenshots, data/cover-letters, or data/cvs. */
function sendDataFile(res: http.ServerResponse, dataDir: string, requested: string): void {
  const resolved = path.resolve(requested);
  const allowed = ["screenshots", "cover-letters", "cvs"].map(
    (d) => path.join(path.resolve(dataDir), d) + path.sep,
  );
  if (!allowed.some((dir) => resolved.startsWith(dir)) || !fs.existsSync(resolved))
    throw new HttpError(404, "file not found");
  res.writeHead(200, {
    "content-type": FILE_TYPES[path.extname(resolved)] ?? "application/octet-stream",
  });
  fs.createReadStream(resolved).pipe(res);
}

const criteriaFile = (dataDir: string) => path.join(dataDir, "criteria.json");

function readCriteria(dataDir: string): Criteria {
  const file = criteriaFile(dataDir);
  return fs.existsSync(file)
    ? Criteria.parse(JSON.parse(fs.readFileSync(file, "utf8")))
    : DEFAULT_CRITERIA;
}

type StreamEvent =
  | RunEvent
  | { type: "snapshot"; log: string; question: string | null; run: unknown };

function streamRun(
  opts: DashboardOptions,
  req: http.IncomingMessage,
  res: http.ServerResponse,
  id: number,
): void {
  const snap = opts.runs.snapshot(id);
  if (!snap) throw new HttpError(404, "unknown run");
  res.writeHead(200, {
    "content-type": "text/event-stream; charset=utf-8",
    "cache-control": "no-cache",
    connection: "keep-alive",
  });
  const send = (e: StreamEvent) => res.write(`data: ${JSON.stringify(e)}\n\n`);
  send({ type: "snapshot", log: snap.log, question: snap.question, run: snap.run });
  const unsubscribe = opts.runs.subscribe(id, (e) => {
    send(e);
    if (e.type === "status" && e.run.status !== "running") res.end();
  });
  if (!unsubscribe) {
    res.end();
    return;
  }
  const ping = setInterval(() => res.write(": ping\n\n"), 20_000);
  const cleanup = () => {
    clearInterval(ping);
    unsubscribe();
  };
  req.once("close", cleanup);
  res.once("close", cleanup);
}

const idParam = (s: string) => {
  const n = Number(s);
  if (!Number.isInteger(n) || n < 1) throw new HttpError(404, "not found");
  return n;
};

interface Ctx {
  req: http.IncomingMessage;
  res: http.ServerResponse;
  url: URL;
  params: string[];
}
/** A route returns a body to send as JSON (200), or writes the response itself. */
type Route = [method: string, path: RegExp, handler: (ctx: Ctx) => unknown];

/** The Jobs table's query string: filters and sort from MatchQuery, paged by page number. */
const MatchPage = MatchQuery.omit({ limit: true, offset: true }).extend({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

const NoteBody = z.object({ body: z.string().trim().min(1).max(5000) });

/** Query parameters with empty values dropped, so "?source=" means "any board". */
const queryParams = (url: URL) =>
  Object.fromEntries([...url.searchParams].filter(([, v]) => v.trim() !== ""));

const fileUrl = (p: string) => `/api/file?path=${encodeURIComponent(p)}`;

const scheduleInput = async (req: http.IncomingMessage) => {
  const input = parse(ScheduleInput, await readJson(req));
  const check = checkCron(input.cron, input.timezone);
  if (!check.ok) throw new HttpError(400, `cron: ${check.error}`);
  return input;
};

function routes(opts: DashboardOptions): Route[] {
  const { store, control, runs, scheduler } = opts;
  const job = (raw: string) => {
    const j = store.getJob(decodeURIComponent(raw));
    if (!j) throw new HttpError(404, "unknown job");
    return j;
  };
  const tailoredCvUrl = (jobId: string) => {
    const { dir } = tailoredCvPaths(opts.dataDir, jobId, "");
    if (!fs.existsSync(dir)) return null;
    const pdf = fs.readdirSync(dir).find((f) => f.endsWith(".pdf"));
    return pdf ? fileUrl(path.join(dir, pdf)) : null;
  };
  const scheduleView = (id: number) => {
    const s = control.getSchedule(id);
    if (!s) return undefined;
    return {
      ...s,
      nextRun: s.enabled ? scheduler.nextRun(s.id) : null,
      lastRun: control.lastRunForSchedule(s.id) ?? null,
    };
  };

  return [
    [
      "GET",
      /^\/api\/summary$/,
      () => {
        const minScore = opts.minScore();
        const next = control
          .listSchedules()
          .filter((s) => s.enabled)
          .map((s) => ({ name: s.name, at: scheduler.nextRun(s.id) }))
          .filter((s): s is { name: string; at: string } => s.at !== null)
          .toSorted((a, b) => a.at.localeCompare(b.at))[0];
        return {
          minScore,
          jobs: store.countJobs(),
          rejected: store.countRejected(),
          matched: store.countMatches(),
          queued: store.pendingApplications(minScore).length,
          applications: store.countApplications(),
          applied: store.countApplications("applied"),
          needsYou:
            store.countApplications("needs_manual") + store.countApplications("login_required"),
          bySource: store.jobsBySource(),
          activeRun: runs.activeRun(),
          lockedBy: runs.activeRun() ? null : readLock(opts.dataDir),
          nextSchedule: next ?? null,
        };
      },
    ],
    [
      "GET",
      /^\/api\/matches$/,
      ({ url }) => {
        const { page: asked, pageSize, ...filters } = parse(MatchPage, queryParams(url));
        const minScore = opts.minScore();
        const fetchPage = (page: number) =>
          store.queryMatches(minScore, {
            ...filters,
            limit: pageSize,
            offset: (page - 1) * pageSize,
          });
        let page = asked;
        let result = fetchPage(page);
        const pages = Math.max(1, Math.ceil(result.total / pageSize));
        // A filter change can leave the client on a page that no longer exists.
        if (page > pages) {
          page = pages;
          result = fetchPage(page);
        }
        return {
          items: result.items.map((m) =>
            Object.assign(m, {
              hasCoverLetter: fs.existsSync(coverLetterPath(opts.dataDir, m.jobId)),
              cvUrl: tailoredCvUrl(m.jobId),
            }),
          ),
          total: result.total,
          page,
          pageSize,
          pages,
          sources: store.matchSources(),
        };
      },
    ],
    ["GET", /^\/api\/jobs\/(.+)\/notes$/, ({ params }) => store.listNotes(job(params[0]!).id)],
    [
      "POST",
      /^\/api\/jobs\/(.+)\/notes$/,
      async ({ req, res, params }) => {
        const j = job(params[0]!);
        const { body } = parse(NoteBody, await readJson(req));
        json(res, 201, store.addNote(j.id, body));
      },
    ],
    [
      "PUT",
      /^\/api\/notes\/(\d+)$/,
      async ({ req, params }) => {
        const { body } = parse(NoteBody, await readJson(req));
        const note = store.updateNote(idParam(params[0]!), body);
        if (!note) throw new HttpError(404, "unknown note");
        return note;
      },
    ],
    [
      "DELETE",
      /^\/api\/notes\/(\d+)$/,
      ({ params }) => {
        if (!store.deleteNote(idParam(params[0]!))) throw new HttpError(404, "unknown note");
        return { ok: true };
      },
    ],
    [
      "GET",
      /^\/api\/applications$/,
      () =>
        store.listApplications().map((a) => {
          const j = store.getJob(a.jobId);
          return {
            jobId: a.jobId,
            status: a.status,
            at: a.at,
            method: a.method,
            notes: a.notes,
            screenshot: a.screenshot,
            coverLetterPath: a.coverLetterPath,
            cvUrl: tailoredCvUrl(a.jobId),
            title: j?.title ?? a.jobId,
            company: j?.company ?? "",
            source: j?.source ?? "",
            url: j?.applyUrl ?? j?.url ?? "",
            score: store.getMatch(a.jobId)?.score ?? null,
          };
        }),
    ],
    [
      "GET",
      /^\/api\/profile$/,
      () => {
        const p = opts.profile();
        if (!p) throw new HttpError(404, "no profile yet; run “Read CV” first");
        return {
          fullName: p.fullName,
          headline: p.headline,
          email: p.email,
          phone: p.phone,
          location: [p.city, p.country].filter(Boolean).join(", "),
          linkedinUrl: p.linkedinUrl,
          githubUrl: p.githubUrl,
          portfolioUrl: p.portfolioUrl,
        };
      },
    ],
    [
      "GET",
      /^\/api\/file$/,
      ({ res, url }) => sendDataFile(res, opts.dataDir, url.searchParams.get("path") ?? ""),
    ],
    [
      "POST",
      /^\/api\/applications\/(.+)\/status$/,
      async ({ req, params }) => {
        const body = await readJson(req);
        const status = parse(ApplicationStatus, body.status);
        const jobId = decodeURIComponent(params[0]!);
        const note = typeof body.note === "string" ? body.note : "";
        if (!store.updateApplicationStatus(jobId, status, note))
          throw new HttpError(404, `unknown job ${jobId}`);
        return { ok: true, jobId, status };
      },
    ],
    [
      "POST",
      /^\/api\/jobs\/(.+)\/cover-letter$/,
      async ({ req, params }) => {
        const j = job(params[0]!);
        const body = await readJson(req);
        const { text } = await opts.coverLetter(j, body.regenerate === true);
        return { text };
      },
    ],
    [
      "POST",
      /^\/api\/jobs\/(.+)\/cv$/,
      async ({ req, params }) => {
        const j = job(params[0]!);
        const body = await readJson(req);
        const { pdfPath } = await opts.tailoredCv(j, body.regenerate === true);
        return { url: fileUrl(pdfPath) };
      },
    ],
    [
      "GET",
      /^\/api\/meta$/,
      () => ({
        commands: Object.entries(TASK_LABELS).map(([command, label]) => ({ command, label })),
        sources: sourceCatalog(),
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      }),
    ],
    ["GET", /^\/api\/settings$/, () => control.getSettings()],
    [
      "PUT",
      /^\/api\/settings$/,
      async ({ req }) => {
        const patch = await readJson(req);
        try {
          return control.updateSettings(patch);
        } catch (err) {
          if (err instanceof z.ZodError) throw invalid(err.issues);
          throw err;
        }
      },
    ],
    ["GET", /^\/api\/criteria$/, () => readCriteria(opts.dataDir)],
    [
      "PUT",
      /^\/api\/criteria$/,
      async ({ req }) => {
        const next = parse(Criteria, { ...readCriteria(opts.dataDir), ...(await readJson(req)) });
        fs.mkdirSync(opts.dataDir, { recursive: true });
        fs.writeFileSync(criteriaFile(opts.dataDir), JSON.stringify(next, null, 2));
        return next;
      },
    ],
    [
      "GET",
      /^\/api\/runs$/,
      ({ url }) => {
        const { limit, offset } = parse(
          z.object({
            limit: z.coerce.number().int().min(1).max(200).default(50),
            offset: z.coerce.number().int().min(0).default(0),
          }),
          queryParams(url),
        );
        return {
          active: runs.activeRun(),
          runs: control.listRuns(limit, offset),
          total: control.countRuns(),
        };
      },
    ],
    [
      "POST",
      /^\/api\/runs$/,
      async ({ req, res }) => {
        const body = await readJson(req);
        const task = parse(TaskSpec, body.task);
        try {
          json(res, 202, { run: runs.start(task, "manual", null, body.interactive !== false) });
        } catch (err) {
          if (err instanceof RunBusyError) throw new HttpError(409, err.message);
          throw err;
        }
      },
    ],
    [
      "GET",
      /^\/api\/runs\/(\d+)$/,
      ({ params }) => {
        const snap = runs.snapshot(idParam(params[0]!));
        if (!snap) throw new HttpError(404, "unknown run");
        return snap;
      },
    ],
    [
      "GET",
      /^\/api\/runs\/(\d+)\/events$/,
      ({ req, res, params }) => streamRun(opts, req, res, idParam(params[0]!)),
    ],
    [
      "POST",
      /^\/api\/runs\/(\d+)\/answer$/,
      async ({ req, params }) => {
        const body = await readJson(req);
        const answer = parse(z.string().max(200), body.answer ?? "");
        if (!runs.answer(idParam(params[0]!), answer))
          throw new HttpError(409, "that run is not waiting for an answer");
        return { ok: true };
      },
    ],
    [
      "POST",
      /^\/api\/runs\/(\d+)\/stop$/,
      ({ params }) => {
        if (!runs.stop(idParam(params[0]!))) throw new HttpError(409, "that run is not going");
        return { ok: true };
      },
    ],
    ["GET", /^\/api\/schedules$/, () => control.listSchedules().map((s) => scheduleView(s.id))],
    [
      "POST",
      /^\/api\/schedules$/,
      async ({ req, res }) => {
        const s = control.createSchedule(await scheduleInput(req));
        scheduler.reload();
        json(res, 201, scheduleView(s.id));
      },
    ],
    [
      "PUT",
      /^\/api\/schedules\/(\d+)$/,
      async ({ req, params }) => {
        const s = control.updateSchedule(idParam(params[0]!), await scheduleInput(req));
        if (!s) throw new HttpError(404, "unknown schedule");
        scheduler.reload();
        return scheduleView(s.id);
      },
    ],
    [
      "DELETE",
      /^\/api\/schedules\/(\d+)$/,
      ({ params }) => {
        if (!control.deleteSchedule(idParam(params[0]!)))
          throw new HttpError(404, "unknown schedule");
        scheduler.reload();
        return { ok: true };
      },
    ],
    [
      "POST",
      /^\/api\/schedules\/(\d+)\/run$/,
      ({ params }) => {
        const run = scheduler.fire(idParam(params[0]!));
        if (!run) throw new HttpError(404, "unknown schedule");
        return { run };
      },
    ],
    [
      "POST",
      /^\/api\/cron\/check$/,
      async ({ req }) => {
        const body = await readJson(req);
        return checkCron(
          parse(z.string().max(120), body.cron),
          parse(z.string().max(60), body.timezone ?? ""),
          5,
        );
      },
    ],
  ];
}

async function handleRequest(
  opts: DashboardOptions,
  table: Route[],
  req: http.IncomingMessage,
  res: http.ServerResponse,
): Promise<void> {
  const url = new URL(req.url ?? "/", "http://127.0.0.1");
  try {
    guard(req, opts.port);
    const page = STATIC[url.pathname];
    if (req.method === "GET" && page) {
      res.writeHead(200, { "content-type": page.type, "cache-control": "no-cache" });
      res.end(fs.readFileSync(path.join(PUBLIC, page.file)));
      return;
    }
    for (const [method, re, handler] of table) {
      const m = re.exec(url.pathname);
      if (!m || method !== req.method) continue;
      const body = await handler({ req, res, url, params: m.slice(1) });
      if (!res.headersSent) json(res, 200, body);
      return;
    }
    throw new HttpError(404, "not found");
  } catch (err) {
    if (res.headersSent) {
      res.end();
      return;
    }
    json(res, err instanceof HttpError ? err.status : 500, { error: (err as Error).message });
  }
}

export function startDashboard(opts: DashboardOptions): Promise<DashboardHandle> {
  const live = { ...opts };
  const table = routes(live);
  const server = http.createServer((req, res) => void handleRequest(live, table, req, res));
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(opts.port, "127.0.0.1", () => {
      const address = server.address();
      // With port 0 the OS picks one; the Host guard needs the real port.
      live.port = typeof address === "object" && address ? address.port : opts.port;
      resolve({
        port: live.port,
        close: () => {
          server.close();
          // Open live-log streams would otherwise keep the process alive after shutdown.
          server.closeAllConnections();
        },
      });
    });
  });
}

/** 受付番号はこのプロセスのメモリだけ。伝言板、受信箱、会話履歴を経由させない。 */
import { randomBytes } from "node:crypto";
import type { AccessIdentity } from "./cloudflare-access.ts";
import { type Recipe, type TaskConfig } from "./task-config.ts";
import { type Execute, type Outcome, executeTask } from "./task-process.ts";
import { redactSecrets } from "./redact.ts";

const PLAN_MS = 5 * 60_000;
const RESULT_MS = 6 * 60 * 60_000;
const CAPACITY = 128;
const MAX_PREPARES_PER_MINUTE = 12;

interface Job {
  readonly owner: string;
  readonly recipe: Recipe;
  readonly controller: AbortController;
  expires: number;
  state: { state: "ready" | "running" } | Outcome;
  completion?: Promise<void>;
}

export type Ticket = { ticket: string; task: string; input: Recipe["input"]; output: Recipe["output"]; timeoutSeconds: number };
type Problem = { error: "unavailable" | "busy" | "unknown" | "bad_input" | "wrong_task" };
type Status = Job["state"] | Problem;
const unknown: Problem = { error: "unknown" };

// 呼び出し側が指定できる名前、宛先、MCPのクライアント名は本人確認に使わない。
function principal(user: AccessIdentity): string {
  return JSON.stringify([user.email, user.subject, user.client]);
}

async function waitFor(job: Job, seconds: number): Promise<Status> {
  if (job.state.state !== "running" || !job.completion || seconds === 0) return job.state;
  let timer: NodeJS.Timeout | undefined;
  const elapsed = new Promise<void>((resolve) => { timer = setTimeout(resolve, seconds * 1000); });
  try {
    await Promise.race([job.completion, elapsed]);
  } finally {
    clearTimeout(timer);
  }
  return job.state;
}

function allowedInput(task: Recipe, brief: string | undefined): boolean {
  if (task.input === "none") return brief === undefined;
  return !!brief?.trim() && brief.length <= 2000 && !brief.includes("\0") && redactSecrets(brief) === brief;
}

export class TaskQueue {
  readonly config: TaskConfig;
  private readonly run: Execute;
  private readonly now: () => number;
  private readonly jobs = new Map<string, Job>();
  private recent: number[] = [];
  private stopped = false;

  constructor(config: TaskConfig, execute: Execute = executeTask, now: () => number = Date.now) {
    this.config = config;
    this.run = execute;
    this.now = now;
  }

  owns(user: AccessIdentity | undefined): user is AccessIdentity {
    return !!user && user.email === this.config.owner && user.subject.trim().length > 0;
  }

  sweep(): void {
    const now = this.now();
    for (const [id, job] of this.jobs) {
      if (job.expires <= now) this.jobs.delete(id);
    }
    this.recent = this.recent.filter((time) => time > now - 60_000);
  }

  prepare(user: AccessIdentity, task: string): Ticket | Problem {
    if (this.stopped || !this.owns(user)) return unknown;
    this.sweep();
    const recipe = this.config.tasks.find((item) => item.name === task);
    if (!recipe) return { error: "unavailable" };
    if (this.jobs.size >= CAPACITY || this.recent.length >= MAX_PREPARES_PER_MINUTE) return { error: "busy" };
    const ticket = "rlt_" + randomBytes(24).toString("base64url");
    this.recent.push(this.now());
    this.jobs.set(ticket, {
      owner: principal(user), recipe, controller: new AbortController(),
      state: { state: "ready" }, expires: this.now() + PLAN_MS,
    });
    const { input, output, timeoutSeconds } = recipe;
    return { ticket, task, input, output, timeoutSeconds };
  }

  private lookup(user: AccessIdentity, ticket: string): Job | undefined {
    this.sweep();
    const job = this.jobs.get(ticket);
    return job?.owner === principal(user) ? job : undefined;
  }

  async start(user: AccessIdentity, ticket: string, task: string, brief: string | undefined, wait: number): Promise<Status> {
    const job = this.lookup(user, ticket);
    if (!job || this.stopped) return unknown;
    if (job.recipe.name !== task) return { error: "wrong_task" };
    // 同じ受付番号での再送は状態照会になる。最初の呼び出しは await より前に権利を確定する。
    if (job.state.state !== "ready") return waitFor(job, wait);
    if (!allowedInput(job.recipe, brief)) return { error: "bad_input" };
    if ([...this.jobs.values()].some((j) => j.state.state === "running")) return { error: "busy" };
    job.state = { state: "running" };
    job.expires = Infinity;
    job.completion = this.execute(job, brief ?? "");
    return waitFor(job, wait);
  }

  private async execute(job: Job, brief: string): Promise<void> {
    try {
      job.state = await this.run(job.recipe, brief, job.controller.signal);
    } catch {
      // 例外にローカルのパスやコマンドが含まれる場合がある。
      job.state = { state: "failed" };
    } finally {
      job.expires = this.now() + RESULT_MS;
    }
  }

  async get(user: AccessIdentity, ticket: string, wait: number): Promise<Status> {
    const job = this.lookup(user, ticket);
    return job ? waitFor(job, wait) : unknown;
  }

  async cancel(user: AccessIdentity, ticket: string): Promise<Status> {
    const job = this.lookup(user, ticket);
    if (!job) return unknown;
    if (job.state.state === "ready") {
      job.state = { state: "cancelled" };
    } else if (job.state.state === "running") {
      job.controller.abort();
      await job.completion;
    }
    return job.state;
  }

  shutdown(): void {
    this.stopped = true;
    for (const job of this.jobs.values()) job.controller.abort();
    this.jobs.clear();
  }
}

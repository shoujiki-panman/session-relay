import { chmodSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { initTasks, readTaskConfig, taskConfig, type Recipe } from "../src/task-config.ts";
import { TaskQueue } from "../src/task-queue.ts";
import { executeTask, type Execute } from "../src/task-process.ts";
import { redactSecrets } from "../src/redact.ts";

const owner = "owner@example.com";
const user = { email: owner, subject: "owner-1", client: "client-1" };
const local = { name: "check", executable: process.execPath, cwd: process.cwd(), args: ["--version"] };
const config = taskConfig.parse({ owner, tasks: [local] });

function reserve(queue: TaskQueue): string {
  const plan = queue.prepare(user, "check");
  if ("error" in plan) throw new Error("準備に失敗");
  return plan.ticket;
}

it("設定ファイルは上書きせず、共有権限やシンボリックリンクを拒む", () => {
  const dir = mkdtempSync(join(tmpdir(), "relay-tasks-"));
  try {
    const path = join(dir, "tasks.json");
    initTasks(owner, process.execPath, path);
    expect(readTaskConfig(path)).toMatchObject({ owner, tasks: [{ input: "none", output: "status" }] });
    expect(() => { initTasks(owner, process.execPath, path); }).toThrow();
    const link = join(dir, "link");
    symlinkSync(path, link);
    expect(() => readTaskConfig(link)).toThrow();
    chmodSync(path, 0o644);
    expect(() => readTaskConfig(path)).toThrow();
    chmodSync(path, 0o600);
    writeFileSync(path, "{bad");
    expect(() => readTaskConfig(path)).toThrow();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it("名前の重複、相対パス、不明な引数、長時間の作業は設定で拒む", () => {
  for (const tasks of [
    [], [local, local], [{ ...local, executable: "node" }], [{ ...local, shell: true }],
    [{ ...local, cwd: "." }], [{ ...local, timeoutSeconds: 99999 }], [{ ...local, name: "../x" }],
  ]) expect(taskConfig.safeParse({ owner, tasks }).success).toBe(false);
});

it("受付番号と認証主体の両方が必要。別の接続・別の人には存在も伝えない", async () => {
  const queue = new TaskQueue(config);
  const ticket = reserve(queue);
  expect(redactSecrets(ticket)).not.toContain(ticket);
  expect(queue.prepare({ ...user, email: "other@example.com" }, "check")).toEqual({ error: "unknown" });
  expect(queue.prepare(user, "private")).toEqual({ error: "unavailable" });
  for (const other of [{ ...user, subject: "2" }, { ...user, client: "2" }, { ...user, email: "other@example.com" }]) {
    expect(await queue.get(other, ticket, 0)).toEqual({ error: "unknown" });
    expect(await queue.start(other, ticket, "check", undefined, 0)).toEqual({ error: "unknown" });
    expect(await queue.cancel(other, ticket)).toEqual({ error: "unknown" });
  }
  expect(await queue.get(user, ticket.slice(0, 12), 0)).toEqual({ error: "unknown" });
  expect(await queue.get(user, ticket, 0)).toEqual({ state: "ready" });
  expect(await queue.start(user, ticket, "other", undefined, 0)).toEqual({ error: "wrong_task" });
  expect(await queue.start(user, ticket, "check", "全文", 0)).toEqual({ error: "bad_input" });
  expect(await queue.cancel(user, ticket)).toEqual({ state: "cancelled" });
  expect(await queue.start(user, ticket, "check", undefined, 0)).toEqual({ state: "cancelled" });
});

it("再送でも1回。別の作業は競合させず、長い作業は中止できる", async () => {
  let count = 0;
  const slow: Execute = (_, __, signal) => new Promise((resolve) => {
    count++;
    signal.addEventListener("abort", () => { resolve({ state: "cancelled" }); });
  });
  const queue = new TaskQueue(config, slow);
  const first = reserve(queue);
  const second = reserve(queue);
  const run = (ticket: string) => queue.start(user, ticket, "check", undefined, 0);
  expect(await Promise.all([run(first), run(first), run(second)])).toEqual([
    { state: "running" }, { state: "running" }, { error: "busy" },
  ]);
  const waiting = queue.get(user, first, 4);
  expect(await queue.cancel(user, first)).toEqual({ state: "cancelled" });
  expect(await waiting).toEqual({ state: "cancelled" });
  expect(await run(first)).toEqual({ state: "cancelled" });
  expect(count).toBe(1);
  expect(await run(second)).toEqual({ state: "running" });
  queue.shutdown();
  expect(await queue.get(user, second, 0)).toEqual({ error: "unknown" });
});

it("準備は5分、結果は完了後6時間で失効し、短時間の連続発行も抑える", async () => {
  let now = 0;
  const queue = new TaskQueue(config, () => Promise.resolve({ state: "succeeded" }), () => now);
  const first = reserve(queue);
  for (let i = 0; i < 11; i++) reserve(queue);
  expect(queue.prepare(user, "check")).toEqual({ error: "busy" });
  now += 300_000;
  expect(await queue.start(user, first, "check", undefined, 0)).toEqual({ error: "unknown" });
  const ticket = reserve(queue);
  expect(await queue.start(user, ticket, "check", undefined, 1)).toEqual({ state: "succeeded" });
  now += 6 * 3600_000;
  expect(await queue.get(user, ticket, 0)).toEqual({ error: "unknown" });
});

function program(js: string, options: Partial<Recipe> = {}): Recipe {
  const [recipe] = taskConfig.parse({ owner, tasks: [{ ...local, args: ["-e", js], ...options }] }).tasks;
  if (!recipe) throw new Error("missing task");
  return recipe;
}

it("既定ではstdout・stderrとも非公開。失敗時の例外にも引数やパスを出さない", async () => {
  const signal = new AbortController().signal;
  const print = 'console.log("private"); console.error("secret");';
  expect(await executeTask(program(print), "", signal)).toEqual({ state: "succeeded" });
  expect(await executeTask(program(print + "process.exit(23)"), "", signal)).toEqual({ state: "failed" });
  expect(await executeTask(program("", { executable: "/missing/private" }), "", signal)).toEqual({ state: "failed" });
});

it("明示指定した短文だけを標準入力へ渡す。引数にも親の環境にも依存しない", async () => {
  const brief = "メモ $(echo hello) --option";
  const script = `
    const fs = require("node:fs");
    if (fs.readFileSync(0, "utf8") !== ${JSON.stringify(brief)} || process.argv.length !== 1) process.exit(1);
    if (process.env.HOME || process.env.SESSION_RELAY_ACCESS_AUD) process.exit(1);
    console.error("secret");
    console.log(JSON.stringify({summary:"保存済み"}));
  `;
  const recipe = program(script, { input: "brief", output: "summary" });
  const queue = new TaskQueue({ owner, tasks: [recipe] });
  const ticket = reserve(queue);
  const send = (text?: string) => queue.start(user, ticket, "check", text, 2);
  expect(await send()).toEqual({ error: "bad_input" });
  expect(await send("sk-" + "x".repeat(40))).toEqual({ error: "bad_input" });
  expect(await send(brief)).toEqual({ state: "succeeded", summary: "保存済み" });
});

it("不正な出力、任意のキー、メール・パス・長文・ログの混入を外に出さない", async () => {
  const invoke = (text: string) => executeTask(
    program("console.log(" + JSON.stringify(text) + ")", { output: "summary" }), "", new AbortController().signal,
  );
  for (const text of ["private", '{"summary":"ok","logs":"bad"}', '{"summary":"a@b.jp"}',
    '{"summary":"file /Users/me"}', '{"summary":"token=secret"}',
    JSON.stringify({ summary: "a".repeat(401) })]) {
    expect(await invoke(text)).toEqual({ state: "invalid_output" });
  }
  const oversized = program('console.log("x".repeat(5000))', { output: "summary" });
  expect(await executeTask(oversized, "", new AbortController().signal)).toEqual({ state: "invalid_output" });
  expect(await invoke(JSON.stringify({ summary: "sk-" + "X".repeat(40) }))).toMatchObject({
    state: "succeeded", summary: "[伏せた: OpenAIの鍵]",
  });
});

it("実プロセスの停止と時間切れを区別する", async () => {
  const recipe = program("setTimeout(() => {}, 20000)", { timeoutSeconds: 1 });
  const stop = new AbortController();
  const child = executeTask(recipe, "", stop.signal);
  stop.abort();
  expect(await child).toEqual({ state: "cancelled" });
  expect(await executeTask(recipe, "", new AbortController().signal)).toEqual({ state: "timed_out" });
});

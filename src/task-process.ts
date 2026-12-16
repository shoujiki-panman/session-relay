/** 登録済みの実行ファイルだけを起動する。出力は明示的に許可された短文以外は破棄。 */
import { spawn, type ChildProcess } from "node:child_process";
import { dirname } from "node:path";
import { z } from "zod";
import { redactSecrets } from "./redact.ts";
import type { Recipe } from "./task-config.ts";

export type Outcome =
  | { state: "succeeded"; summary?: string }
  | { state: "failed" | "cancelled" | "timed_out" | "invalid_output" };

export type Execute = (task: Recipe, brief: string, signal: AbortSignal) => Promise<Outcome>;

const MAX_OUTPUT = 4096;
const resultSchema = z.strictObject({ summary: z.string().trim().min(1).max(400) });

function summaryOf(data: string): Outcome {
  try {
    const { summary } = resultSchema.parse(JSON.parse(data));
    const clean = redactSecrets(summary);
    // 設定で許可した短文にもパス、URL、メールアドレス、制御文字は返さない。
    if (/[/\\@\p{Cc}\p{Cf}]/u.test(clean) || /(?:password|secret|token|api[_-]?key)\s*[:=]/i.test(clean)) {
      return { state: "invalid_output" };
    }
    return { state: "succeeded", summary: clean };
  } catch {
    return { state: "invalid_output" };
  }
}

// freefall-client act は操作を拒否しても 0 で終了しうる。表示内容や応答本文は返さない。
function completed(task: Recipe, output: Buffer): Outcome {
  if ("page" in task) {
    const lines = output.toString("utf8").split("\n");
    const report = lines[2]?.trim().split(/\s+/, 4).join(" ");
    return report === "ok press " + task.page + " via=pid-events" ? { state: "succeeded" } : { state: "failed" };
  }
  return task.output === "summary" ? summaryOf(output.toString("utf8")) : { state: "succeeded" };
}

// Macのプロセスグループごと停止。子が終了済みでも、子孫がパイプを保持している場合がある。
function stop(child: ChildProcess): void {
  if (child.pid === undefined) return;
  try {
    process.kill(-child.pid, "SIGKILL");
  } catch {
    child.kill("SIGKILL");
  }
}

function launch(task: Recipe): ChildProcess {
  return spawn(task.executable, task.args, {
    cwd: task.cwd, shell: false, detached: true,
    env: { PATH: [dirname(process.execPath), "/usr/bin", "/bin", "/usr/sbin", "/sbin"].join(":"), LANG: "en_US.UTF-8" },
    stdio: [task.input === "brief" ? "pipe" : "ignore", task.output === "summary" || "page" in task ? "pipe" : "ignore", "ignore"],
  });
}

export const executeTask: Execute = (task, brief, signal) => new Promise<Outcome>((resolve) => {
  if (signal.aborted) { resolve({ state: "cancelled" }); return; }
  const child = launch(task);
  let output = Buffer.alloc(0);
  let failure: Outcome | undefined;
  const terminate = (outcome: Outcome): void => {
    if (failure) return;
    failure = outcome;
    stop(child);
  };
  const cancel = (): void => { terminate({ state: "cancelled" }); };
  const fail = (): void => { terminate({ state: "failed" }); };
  const timer = setTimeout(() => { terminate({ state: "timed_out" }); }, task.timeoutSeconds * 1000);
  signal.addEventListener("abort", cancel, { once: true });
  child.once("error", fail);
  child.stdin?.on("error", fail);
  child.stdout?.on("error", fail);
  child.stdout?.on("data", (chunk: Buffer) => {
    if (output.length + chunk.length > MAX_OUTPUT) { terminate({ state: "invalid_output" }); return; }
    output = Buffer.concat([output, chunk]);
  });
  child.once("close", (code) => {
    clearTimeout(timer);
    signal.removeEventListener("abort", cancel);
    if (failure) { resolve(failure); return; }
    if (code !== 0) { resolve({ state: "failed" }); return; }
    resolve(completed(task, output));
  });
  child.stdin?.end(brief);
});

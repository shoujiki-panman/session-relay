/** Macで本人が許可した作業。HTTPから登録、変更、引数の補完はしない。 */
import { closeSync, constants, fstatSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import { z } from "zod";

const absolute = z.string().max(4096).refine((s) => isAbsolute(s) && !s.includes("\0"));
const alias = z.string().regex(/^[a-z][a-z0-9_-]{0,31}$/);
const program = z.strictObject({
  name: alias,
  executable: absolute,
  args: z.array(z.string().max(1024).refine((a) => !a.includes("\0"))).max(32).default([]),
  cwd: absolute,
  input: z.enum(["none", "brief"]).default("none"),
  output: z.enum(["status", "summary"]).default("status"),
  timeoutSeconds: z.number().int().min(1).max(900).default(60),
});
// Freefall の macOS 用ローカル照会。検索対象を Mac で固定し、座標も外には出さない。
const label = z.string().trim().min(1).max(120).refine((s) => !/[\p{Cc}\p{Cf}]/u.test(s));
const locate = z.strictObject({
  name: alias, freefall: absolute, app: label, element: label,
}).transform(({ name, freefall, app, element }) => program.parse({
  name, executable: freefall, cwd: dirname(freefall), timeoutSeconds: 10,
  args: ["locate", "--app=" + app, "--id=" + element],
}));
// 登録したアプリにだけ1回のページ移動を送る。命令文字列やキーは外部から受け付けない。
const page = z.strictObject({
  name: alias, freefall: absolute, app: label, page: z.enum(["pageup", "pagedown"]),
}).transform(({ name, freefall, app, page }) => ({
  ...program.parse({
    name, executable: freefall, cwd: dirname(freefall), timeoutSeconds: 10,
    args: ["act", "--mode=background", "--app=" + app, "press " + page],
  }),
  page,
}));
const recipe = z.union([program, locate, page]);

export const taskConfig = z.strictObject({
  owner: z.email().toLowerCase(),
  tasks: z.array(recipe).min(1).max(16).refine((ts) => new Set(ts.map((t) => t.name)).size === ts.length),
});
export type TaskConfig = z.infer<typeof taskConfig>;
export type Recipe = z.infer<typeof recipe>;

export const configPath = (): string =>
  process.env.SESSION_RELAY_TASKS_FILE ?? join(homedir(), ".config", "session-relay", "tasks.json");

export function readTaskConfig(path = configPath()): TaskConfig {
  if (!isAbsolute(path)) throw new Error("作業設定には絶対パスを指定してください");
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const file = fstatSync(fd);
    if (!file.isFile() || file.size > 65_536 || file.uid !== process.getuid?.() || (file.mode & 0o077) !== 0) {
      throw new Error("作業設定は所有者本人だけが読める通常ファイルにしてください（chmod 600）");
    }
    return taskConfig.parse(JSON.parse(readFileSync(fd, "utf8")));
  } finally {
    closeSync(fd);
  }
}

/** デモは配布済みの自分自身の構文チェック。作業ディレクトリや会話を調べない。 */
export function sampleTasks(owner: string, cli: string): TaskConfig {
  return taskConfig.parse({
    owner,
    tasks: [{ name: "relay_check", executable: process.execPath, args: ["--check", cli], cwd: dirname(cli) }],
  });
}

export function initTasks(owner: string, cli: string, path = configPath()): void {
  const config = sampleTasks(owner, cli);
  if (!isAbsolute(path)) throw new Error("設定先は絶対パスで指定してください");
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  writeFileSync(path, JSON.stringify(config, null, 2) + "\n", { flag: "wx", mode: 0o600 });
}

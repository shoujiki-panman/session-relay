import { realpathSync } from "node:fs";
import { configPath, initTasks, readTaskConfig } from "./task-config.ts";

const help = [
  "relay tasks demo                          外部に接続せず依頼から返信までを試す",
  "relay tasks init <Accessに使うメールアドレス>  本人用の作業設定を新規作成",
  "relay tasks check                         設定と権限を確認（作業は起動しません）",
  "relay mcp-deposit-http --tasks             /tasks を追加して起動",
].join("\n");

export function tasksCli(args: string[]): number {
  try {
    if (args[0] === "init" && args.length === 2 && args[1]) {
      initTasks(args[1], realpathSync(process.argv[1] ?? ""));
      process.stdout.write(`作成しました。設定先は ${configPath()} です。\nrelay tasks check で確認できます。\n`);
      return 0;
    }
    if (args[0] === "check" && args.length === 1) {
      for (const t of readTaskConfig().tasks) {
        process.stdout.write(`${t.name}  入力=${t.input}  返信=${t.output}  上限=${String(t.timeoutSeconds)}秒\n`);
      }
      return 0;
    }
    process.stderr.write(help + "\n");
    return args[0] === "--help" ? 0 : 2;
  } catch {
    process.stderr.write("設定を確認してください。既存ファイルは上書きしません。所有者、権限（600）、JSON形式を確認してください。\n");
    return 1;
  }
}

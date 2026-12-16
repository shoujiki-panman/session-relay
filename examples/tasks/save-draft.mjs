/** 許可した専用フォルダに指定された短文1件を書き込む。既存ファイルは開かない。 */
import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
const brief = readFileSync(0, "utf8").trim();
if (!brief || brief.length > 2000) process.exit(1);
writeFileSync(`draft-${randomUUID()}.txt`, brief + "\n", { mode: 0o600, flag: "wx" });
process.stdout.write(JSON.stringify({ summary: `下書き1件を保存しました（${[...brief].length}文字）` }));

/** `relay mcp-deposit-http` の入口。Cloudflare Access JWTが無ければ起動しない。 */
import { createCloudflareAccessVerifier, readCloudflareAccessConfig } from "./cloudflare-access.ts";
import { depositPort, listenForDeposits } from "./deposit-http.ts";
import { readTaskConfig } from "./task-config.ts";
import { TaskQueue } from "./task-queue.ts";

function requestedTasks(): TaskQueue | undefined {
  const args = process.argv.slice(3);
  if (args.length === 0) return undefined;
  if (args.length !== 1 || args[0] !== "--tasks") throw new Error("relay mcp-deposit-http [--tasks]");
  try {
    return new TaskQueue(readTaskConfig());
  } catch {
    throw new Error("作業設定を読み込めません。relay tasks check で確認してください。");
  }
}

const port = depositPort();
const access = readCloudflareAccessConfig();
const verifyAccess = createCloudflareAccessVerifier(access);
const tasks = requestedTasks();
const audience = process.env.SESSION_RELAY_TASKS_AUD?.trim();
const verifyTasks = audience ? createCloudflareAccessVerifier({ ...access, audience }) : verifyAccess;
const server = await listenForDeposits({ verifyAccess, ...(tasks ? { tasks, verifyTasks } : {}) }, port);
if (tasks) process.stderr.write(`relay tasks MCP: http://127.0.0.1:${String(port)}/tasks\n`);

process.stderr.write(`relay deposit MCP: http://127.0.0.1:${String(port)}/mcp\n`);
process.stderr.write("Cloudflare Tunnel + Access Managed OAuthの後ろでだけ公開してください。\n");

const shutdown = (): void => {
  tasks?.shutdown();
  server.close((error) => {
    if (error) process.stderr.write(`終了時エラー: ${error.message}\n`);
    process.exitCode = error ? 1 : 0;
  });
};

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);

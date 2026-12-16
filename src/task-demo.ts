/** 認証の例外を作らず、ローカルで一往復する。実際のユーザー設定は読まない。 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { z } from "zod";
import { sampleTasks } from "./task-config.ts";
import { createTaskServer } from "./task-mcp.ts";
import { TaskQueue } from "./task-queue.ts";

async function call(client: Client, name: string, args: Record<string, unknown>): Promise<unknown> {
  const result = await client.callTool({ name, arguments: args });
  if (result.isError) throw new Error("MCP error");
  const { content } = z.object({ content: z.tuple([z.object({ text: z.string() })]) }).parse(result);
  return JSON.parse(content[0].text);
}

export async function demo(cli: string): Promise<number> {
  const email = "demo@example.com";
  const queue = new TaskQueue(sampleTasks(email, cli));
  const server = createTaskServer(queue, { email, subject: "demo", client: "demo" });
  const client = new Client({ name: "relay-demo", version: "1" });
  const [local, remote] = InMemoryTransport.createLinkedPair();
  const task = "relay_check";
  try {
    await server.connect(local);
    await client.connect(remote);
    const plan = await call(client, "prepare_mac_task", { task });
    const { ticket } = z.object({ ticket: z.string(), input: z.literal("none"), output: z.literal("status") }).parse(plan);
    process.stdout.write("1. 依頼を受け付けました。本文は空、返信は成否のみです。\n");
    await call(client, "run_mac_task", { ticket, task, wait_seconds: 0 });
    process.stdout.write("2. この端末で Relay の起動ファイルの構文を検査しています。\n");
    const result = await call(client, "get_mac_task", { ticket });
    z.strictObject({ state: z.literal("succeeded") }).parse(result);
    process.stdout.write("3. 依頼元が成功通知を受け取りました。画面・会話・実行ログの送信はありません。\n");
    return 0;
  } catch {
    process.stderr.write("作業の往復に失敗しました。Node.js とビルドを確認してください。\n");
    return 1;
  } finally {
    queue.shutdown();
    await Promise.all([client.close(), server.close()]);
  }
}

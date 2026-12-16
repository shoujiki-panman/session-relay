/** ローカル鍵で署名したテスト用 Access JWT と、実際の HTTP MCP クライアントで一往復させる。 */
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from "jose";
import { afterAll, beforeAll, expect, it } from "vitest";
import { z } from "zod";
import { createCloudflareAccessVerifier } from "../src/cloudflare-access.ts";
import { listenForDeposits } from "../src/deposit-http.ts";
import { createBoard } from "../src/board.ts";
import { createInbox } from "../src/inbox.ts";
import { taskConfig } from "../src/task-config.ts";
import { TaskQueue } from "../src/task-queue.ts";

const root = mkdtempSync(join(tmpdir(), "task-http-"));
const owner = "owner@example.org";
const audience = "test-audience";
const issuer = "https://example.cloudflareaccess.com";
const key = await generateKeyPair("RS256");
const keys = createLocalJWKSet({ keys: [await exportJWK(key.publicKey)] });
const verifyTasks = createCloudflareAccessVerifier({ teamDomain: issuer, audience }, keys);
const verifyAccess = createCloudflareAccessVerifier({ teamDomain: issuer, audience: "deposit" }, keys);
const inbox = createInbox(join(root, "inbox"));
const board = createBoard(join(root, "board"));
const probe = join(root, "freefall-client");
const tasks = new TaskQueue(taskConfig.parse({
  owner,
  tasks: [
    { name: "check_button", freefall: probe, app: "FixtureApp", element: "Private Label" },
    { name: "test", executable: process.execPath, cwd: root, args: ["-e",
      'require("node:fs").appendFileSync("counter","1"); console.log("internal-log"); setTimeout(()=>{},180)'] },
    { name: "next", freefall: probe, app: "FixtureApp", page: "pagedown" },
    { name: "previous", freefall: probe, app: "FixtureApp", page: "pageup" },
    { name: "wait", executable: process.execPath, cwd: root, args: ["-e", "setTimeout(()=>{},15000)"] },
  ],
}));
const client = new Client({ name: "mobile", version: "1" });
const other = new Client({ name: "mobile", version: "1" });
const regular = new Client({ name: "other", version: "1" });
let server: Awaited<ReturnType<typeof listenForDeposits>>;
let url = "";

function token(sub = "s1", email = owner, aud = audience, clientID = "chat-a") {
  return new SignJWT({ email, client_id: clientID }).setProtectedHeader({ alg: "RS256" })
    .setSubject(sub).setExpirationTime("5m").setAudience(aud).setIssuer(issuer).sign(key.privateKey);
}

async function connect(c: Client, path: string, jwt: string): Promise<void> {
  const transport = new StreamableHTTPClientTransport(new URL(url + path), {
    requestInit: { headers: { "Cf-Access-Jwt-Assertion": jwt } },
  });
  // @ts-expect-error SDK 1.30 sessionId と exactOptionalPropertyTypes の不一致
  await c.connect(transport);
}

beforeAll(async () => {
  writeFileSync(probe, `#!/bin/sh
if [ "$1" = "act" ]; then
  [ "$#" = 4 ] && [ "$2" = "--mode=background" ] && [ "$3" = "--app=FixtureApp" ] || exit 9
  echo 'mode=background target=FixtureApp frame=1200x800 display=1'
  echo 'before: frontmost=PrivateApp'
  if [ "$4" = "press pagedown" ]; then
    echo "  ok   press pagedown  via=pid-events title=private"
  else
    echo "  FAIL press pageup  via=none error=no_target_app"
  fi
  echo 'after: private'
  exit 0
fi
[ "$#" = 3 ] && [ "$1" = "locate" ] && [ "$2" = "--app=FixtureApp" ] && [ "$3" = "--id=Private Label" ] || exit 9
echo "123 456"
echo "private window contents" >&2
`, { mode: 0o700 });
  server = await listenForDeposits({ verifyAccess, verifyTasks, board, inbox, tasks }, 0);
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("missing port");
  url = `http://127.0.0.1:${String(address.port)}`;
  await connect(client, "/tasks", await token());
  await connect(other, "/tasks", await token("s1", owner, audience, "chat-b"));
  await connect(regular, "/mcp", await token("s1", owner, "deposit"));
});

afterAll(async () => {
  await Promise.all([client.close(), other.close(), regular.close()]);
  await new Promise<void>((resolve) => { server.close(() => { resolve(); }); });
  rmSync(root, { recursive: true, force: true });
});

async function call(c: Client, name: string, args: Record<string, unknown>): Promise<unknown> {
  const result = await c.callTool({ name, arguments: args });
  const text = z.object({ content: z.tuple([z.object({ text: z.string() })]) }).parse(result).content[0].text;
  return JSON.parse(text);
}

async function plan(task: string): Promise<string> {
  return z.object({ ticket: z.string().regex(/^rlt_/), task: z.literal(task) })
    .parse(await call(client, "prepare_mac_task", { task })).ticket;
}

it("署名・対象アプリ・許可メール・本人IDが揃わないアクセスは拒否", async () => {
  const valid = await token();
  for (const jwt of ["", "not-a-token", valid + "broken", await token("s1", owner, "deposit"),
    await token("s1", "not-me@example.org"), await token("")]) {
    const response = await fetch(url + "/tasks", { method: "POST", headers: { "Cf-Access-Jwt-Assertion": jwt } });
    expect(response.status).toBe(403);
  }
});

it("投函口と作業を分離。登録ファイル、パス、対象要素は一覧からも出ない", async () => {
  const { tools } = await client.listTools();
  expect(tools.map((t) => t.name).sort()).toEqual(["cancel_mac_task", "get_mac_task", "prepare_mac_task", "run_mac_task"]);
  for (const hidden of [owner, root, "FixtureApp", "Private Label", "internal-log"]) {
    expect(JSON.stringify(tools)).not.toContain(hidden);
  }
  expect((await regular.listTools()).tools.map((t) => t.name).sort())
    .toEqual(["deposit_conversation", "post_message", "read_messages"]);
  for (const name of ["get_deposit", "read_messages", "list_tasks", "freefall_observe", "freefall_act"]) {
    expect((await client.callTool({ name, arguments: {} })).isError).toBe(true);
  }
});

it("Macで実行し同じ会話に返せる。別の認証クライアント、再送、会話履歴を分離", async () => {
  const task = "test";
  const ticket = await plan(task);
  const args = { ticket, task, wait_seconds: 0 };
  expect(await call(client, "run_mac_task", args)).toEqual({ state: "running" });
  expect(await call(other, "get_mac_task", { ticket })).toEqual({ error: "unknown" });
  expect(await call(other, "cancel_mac_task", { ticket })).toEqual({ error: "unknown" });
  expect(await call(client, "get_mac_task", { ticket })).toEqual({ state: "succeeded" });
  expect(await call(client, "run_mac_task", args)).toEqual({ state: "succeeded" });
  expect(await call(other, "get_mac_task", { ticket })).toEqual({ error: "unknown" });
  expect(readFileSync(join(root, "counter"), "utf8")).toBe("1");
  expect(inbox.list()).toEqual([]);
  expect(board.since("2000-01-01")).toEqual([]);
  expect(readdirSync(root).sort()).toEqual(["counter", "freefall-client"]);
});

it("Freefall の固定照会のみを実行し、標準出力の座標も標準エラーも外に返さない", async () => {
  const task = "check_button";
  const ticket = await plan(task);
  for (const additional of [{ cmd: "whoami" }, { app: "OtherApp" }, { args: ["observe"] }, { mode: "drive" }]) {
    expect((await client.callTool({ name: "run_mac_task", arguments: { ticket, task, ...additional } })).isError).toBe(true);
  }
  expect(await call(client, "get_mac_task", { ticket })).toEqual({ state: "ready" });
  expect(await call(client, "run_mac_task", { ticket, task })).toEqual({ state: "succeeded" });
});

it("同じ番号で停止、確認できる", async () => {
  const task = "wait";
  const ticket = await plan(task);
  expect(await call(client, "run_mac_task", { ticket, task, wait_seconds: 0 })).toEqual({ state: "running" });
  expect(await call(client, "cancel_mac_task", { ticket })).toEqual({ state: "cancelled" });
  expect(await call(client, "get_mac_task", { ticket })).toEqual({ state: "cancelled" });
});


it("Freefall は固定のページ移動だけ。CLIが正常終了しても操作失敗は成功と扱わない", async () => {
  const next = await plan("next");
  const prev = await plan("previous");
  expect(await call(client, "run_mac_task", { task: "next", ticket: next })).toEqual({ state: "succeeded" });
  expect(await call(client, "run_mac_task", { task: "previous", ticket: prev })).toEqual({ state: "failed" });
  const shared = { name: "bad", freefall: probe, app: "FixtureApp" };
  for (const t of [{ ...shared, page: "cmd+v" }, { ...shared, page: "pageup", input: "brief" },
    { ...shared, element: "ok", mode: "drive" }]) expect(taskConfig.safeParse({ owner, tasks: [t] }).success).toBe(false);
});

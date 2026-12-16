/** Cloudflare Tunnelの後ろで動かす、投函・作業用Streamable HTTP MCP。 */
import type { Server as HttpServer } from "node:http";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import express, { type ErrorRequestHandler, type RequestHandler } from "express";
import { localhostHostValidation } from "@modelcontextprotocol/sdk/server/middleware/hostHeaderValidation.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { createTaskServer } from "./task-mcp.ts";
import type { TaskQueue } from "./task-queue.ts";
import { type AccessIdentity, type AccessVerifier } from "./cloudflare-access.ts";
import { type Board, createBoard } from "./board.ts";
import { createDepositServer } from "./deposit-mcp.ts";
import { type Inbox, createInbox } from "./inbox.ts";

export const DEFAULT_DEPOSIT_PORT = 8788;
const LOOPBACK = "127.0.0.1";

interface DepositHttpOptions {
  readonly verifyAccess: AccessVerifier;
  readonly inbox?: Inbox;
  readonly board?: Board;
  readonly tasks?: TaskQueue;
  readonly verifyTasks?: AccessVerifier;
}

const rpcError = (message: string): object => ({
  jsonrpc: "2.0",
  error: { code: -32_000, message },
  id: null,
});

const identity = new WeakMap<express.Request, AccessIdentity>();
function requireAccess(verify: AccessVerifier, tasks?: TaskQueue): RequestHandler {
  return async (request, response, next) => {
    const token = request.header("cf-access-jwt-assertion");
    if (!token) {
      response.status(403).json(rpcError("Cloudflare Access JWT is required"));
      return;
    }
    try {
      const user = await verify(token);
      if (tasks && !tasks.owns(user)) {
        response.status(403).json(rpcError("Access denied"));
        return;
      }
      if (user) identity.set(request, user);
      next();
    } catch {
      response.status(403).json(rpcError("Cloudflare Access JWT is invalid"));
    }
  };
}

const bodyError: ErrorRequestHandler = (error, request, response, next) => {
  void error;
  void request;
  void next;
  response.status(400).json(rpcError("Invalid JSON request"));
};

export function createDepositHttpApp(options: DepositHttpOptions): express.Express {
  const inbox = options.inbox ?? createInbox();
  const board = options.board ?? createBoard();
  const app = express();
  app.disable("x-powered-by");
  app.use(localhostHostValidation());
  app.get("/healthz", (_request, response) => {
    response.json({ ok: true });
  });
  mount(app, "/mcp", requireAccess(options.verifyAccess), () => createDepositServer(inbox, board));
  const queue = options.tasks;
  if (queue) {
    mount(app, "/tasks", requireAccess(options.verifyTasks ?? options.verifyAccess, queue), (request) => {
      const user = identity.get(request);
      if (!queue.owns(user)) throw new Error("Access denied");
      return createTaskServer(queue, user);
    });
  }
  app.use(bodyError);
  return app;
}

function mount(
  app: express.Express, path: string, authenticate: RequestHandler,
  create: (request: express.Request) => McpServer,
): void {
  app.use(path, authenticate);
  app.use(path, express.json({ limit: path === "/tasks" ? "16kb" : "1mb" }));
  app.post(path, async (request, response) => {
    const server = create(request);
    // sessionIdGeneratorを渡さない＝ステートレス（公式の `sessionIdGenerator: undefined` と同じ）
    const transport = new StreamableHTTPServerTransport({});
    try {
      // @ts-expect-error SDK 1.30のNode版transportは onclose 等が `| undefined` 付きで、
      // exactOptionalPropertyTypes の Transport と噛み合わない（実行時は問題ない）。
      // SDK側が直ったらこの行がエラーになるので、そのとき消す
      await server.connect(transport);
      await transport.handleRequest(request, response, request.body);
    } catch {
      if (!response.headersSent) response.status(500).json(rpcError("Internal MCP error"));
    } finally {
      await server.close();
    }
  });
  app.get(path, (_request, response) => response.status(405).json(rpcError("Method not allowed")));
  app.delete(path, (_request, response) => response.status(405).json(rpcError("Method not allowed")));
}

export function depositPort(environment: NodeJS.ProcessEnv = process.env): number {
  const raw = environment.SESSION_RELAY_DEPOSIT_PORT?.trim();
  if (!raw) return DEFAULT_DEPOSIT_PORT;
  if (!/^\d+$/.test(raw)) throw new Error("SESSION_RELAY_DEPOSIT_PORTは整数にしてください");
  const port = Number(raw);
  if (!Number.isSafeInteger(port) || port < 1 || port > 65_535) throw new Error("ポートは1〜65535です");
  return port;
}

export async function listenForDeposits(
  options: DepositHttpOptions,
  port: number = depositPort(),
): Promise<HttpServer> {
  const app = createDepositHttpApp(options);
  return await new Promise((resolve, reject) => {
    const server = app.listen(port, LOOPBACK);
    const queue = options.tasks;
    if (queue) {
      const sweep = setInterval(() => { queue.sweep(); }, 60_000);
      sweep.unref();
      server.once("close", () => { clearInterval(sweep); queue.shutdown(); });
    }
    server.once("error", reject);
    server.once("listening", () => {
      resolve(server);
    });
  });
}

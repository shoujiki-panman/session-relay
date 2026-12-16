import { realpathSync } from "node:fs";
import { tasksCli } from "./tasks-cli.ts";

const args = process.argv.slice(3);
if (args.length === 1 && args[0] === "demo") {
  const { demo } = await import("./task-demo.ts");
  process.exitCode = await demo(realpathSync(process.argv[1] ?? ""));
} else {
  process.exitCode = tasksCli(args);
}

// Chạy bản build của apps/web ở cổng 3000 với biến môi trường trong .env.
import { spawn } from "node:child_process";
import path from "node:path";
import process from "node:process";

const root = path.join(import.meta.dirname, "..");
process.loadEnvFile(path.join(root, ".env"));
const web = path.join(root, "apps/web");
const child = spawn(
  process.execPath,
  [path.join(web, "node_modules/next/dist/bin/next"), "start", "-p", "3000"],
  { cwd: web, env: { ...process.env, NODE_ENV: "production" }, stdio: "inherit" },
);
child.on("exit", (code) => process.exit(code ?? 1));

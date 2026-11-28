import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
for (const candidate of [
  path.resolve(process.cwd(), ".env"),
  path.resolve(__dirname, "../.env"),
  path.resolve(__dirname, "../../../.env"),
]) {
  if (fs.existsSync(candidate)) {
    dotenv.config({ path: candidate, override: false });
  }
}

const args = process.argv.slice(2);
const prismaBin = path.resolve(
  __dirname,
  "../node_modules/.bin",
  process.platform === "win32" ? "prisma.cmd" : "prisma"
);
const executable = fs.existsSync(prismaBin) ? prismaBin : "prisma";

const res = spawnSync(executable, args, {
  stdio: "inherit",
  env: process.env,
});

process.exit(res.status ?? 1);

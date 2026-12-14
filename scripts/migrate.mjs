// Run Prisma migrations against the direct (unpooled) Neon URL when one is
// configured. Pooled URLs go through pgbouncer, which breaks advisory locks
// and long DDL, so migrations must not use them.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

function loadEnvFile(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const index = trimmed.indexOf("=");
    if (index === -1) continue;
    const key = trimmed.slice(0, index).trim();
    let value = trimmed.slice(index + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = value;
  }
}

loadEnvFile(path.join(process.cwd(), ".env.local"));
loadEnvFile(path.join(process.cwd(), ".env"));

const unpooled = process.env.DATABASE_URL_UNPOOLED?.trim();
if (!process.env.DATABASE_URL?.trim() && !unpooled) {
  console.log("[migrate] no DATABASE_URL, skipping migrations");
  process.exit(0);
}

const env = { ...process.env };
if (unpooled) env.DATABASE_URL = unpooled;

const result = spawnSync("npx", ["prisma", "migrate", "deploy"], {
  env,
  stdio: "inherit",
});
process.exit(result.status ?? 1);

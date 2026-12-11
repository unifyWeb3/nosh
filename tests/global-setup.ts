import fs from "node:fs";
import path from "node:path";
import EmbeddedPostgres from "embedded-postgres";
import { execFileSync } from "node:child_process";

const PORT = 55439;
// Keep the throwaway cluster on the project disk, not /tmp: small tmpfs
// mounts fill up and initdb then dies with "No space left on device".
const TEST_DIR = path.join(process.cwd(), ".nosh-test");
const DATABASE_DIR = path.join(TEST_DIR, "pgdata");
const URL = `postgresql://postgres:postgres@127.0.0.1:${PORT}/nosh_test?schema=public`;
const URL_FILE = path.join(TEST_DIR, "db-url");

export default async function setup(): Promise<() => Promise<void>> {
  fs.mkdirSync(TEST_DIR, { recursive: true });
  fs.rmSync(DATABASE_DIR, { recursive: true, force: true });

  const pg = new EmbeddedPostgres({
    databaseDir: DATABASE_DIR,
    user: "postgres",
    password: "postgres",
    port: PORT,
    persistent: false,
    onLog: () => {},
    onError: () => {},
  });

  await pg.initialise();
  await pg.start();
  await pg.createDatabase("nosh_test");

  process.env.DATABASE_URL = URL;
  execFileSync("npx", ["prisma", "db", "push", "--skip-generate", "--accept-data-loss"], {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: URL },
    stdio: "inherit",
  });
  fs.writeFileSync(URL_FILE, URL);

  return async () => {
    await pg.stop();
    fs.rmSync(URL_FILE, { force: true });
  };
}

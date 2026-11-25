/**
 * Test runner: syncs the schema into the TEST database (non-destructive `db push`; it fails rather
 * than dropping data on a conflicting change), then runs node:test against it. Each test file
 * truncates the tables itself. Never touches DATABASE_URL (the dev database).
 */
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { loadRootEnv } from "../src/env.js";

loadRootEnv();
const testUrl = process.env.TEST_DATABASE_URL;
if (!testUrl) {
  console.error("TEST_DATABASE_URL is not set (see .env.example)");
  process.exit(1);
}
// Safety: tests truncate tables, so only ever run them against a dedicated *_test database.
const testDbName = new URL(testUrl).pathname.replace(/^\//, "");
if (!testDbName.endsWith("_test") || testUrl === process.env.DATABASE_URL) {
  console.error(`Refusing to run tests: TEST_DATABASE_URL must point to a separate database whose name ends with "_test" (got "${testDbName}").`);
  process.exit(1);
}
const env = { ...process.env, DATABASE_URL: testUrl, ODDSPAPI_API_KEY: "" };
const require = createRequire(import.meta.url);
const prismaCli = require.resolve("prisma/build/index.js");
const schema = fileURLToPath(new URL("../prisma/schema.prisma", import.meta.url));

const push = spawnSync(process.execPath, [prismaCli, "db", "push", "--skip-generate", "--schema", schema], { stdio: "inherit", env });
if (push.status !== 0) process.exit(push.status ?? 1);

const testDir = fileURLToPath(new URL("../test/", import.meta.url));
const files = readdirSync(testDir).filter((f) => f.endsWith(".test.ts")).map((f) => testDir + f);
const run = spawnSync(process.execPath, ["--import", "tsx", "--test", "--test-concurrency=1", ...files], { stdio: "inherit", env });
process.exit(run.status ?? 1);

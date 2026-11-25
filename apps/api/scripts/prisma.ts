/** Runs the Prisma CLI with the repo-root .env loaded: `tsx scripts/prisma.ts db push` */
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { loadRootEnv } from "../src/env.js";

loadRootEnv();
const require = createRequire(import.meta.url);
const prismaCli = require.resolve("prisma/build/index.js");
const schema = fileURLToPath(new URL("../prisma/schema.prisma", import.meta.url));
const r = spawnSync(process.execPath, [prismaCli, ...process.argv.slice(2), "--schema", schema], { stdio: "inherit" });
process.exit(r.status ?? 1);

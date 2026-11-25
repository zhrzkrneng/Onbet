/**
 * Creates an admin account and prints its one-time password and 2FA secret.
 *   npm run admin:create -w @onbet/api -- --email you@example.com --name "Admin" --role superadmin
 * Options: --role superadmin|operator|finance|content (default superadmin), --no-2fa (development only).
 * Store the printed password and secret in a password manager; they are not shown again.
 */
import type { AdminRole } from "@prisma/client";
import { createDb } from "../db.js";
import { loadRootEnv } from "../env.js";
import { generatePassword, generateTotpSecret, hashPassword, otpauthUrl } from "./crypto.js";

loadRootEnv();
const args = process.argv.slice(2);
const opt = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const email = opt("email")?.trim().toLowerCase();
const name = opt("name") ?? "Admin";
const role = (opt("role") ?? "superadmin") as AdminRole;
const no2fa = args.includes("--no-2fa");

if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
  console.error("usage: admin:create -- --email you@example.com [--name Name] [--role superadmin|operator|finance|content] [--no-2fa]");
  process.exit(1);
}
if (!["superadmin", "operator", "finance", "content"].includes(role)) {
  console.error(`invalid role: ${role}`);
  process.exit(1);
}
if (no2fa && process.env.NODE_ENV === "production") {
  console.error("--no-2fa is not allowed in production");
  process.exit(1);
}

const db = createDb();
try {
  if (await db.adminUser.findUnique({ where: { email } })) {
    console.error(`admin ${email} already exists`);
    process.exit(1);
  }
  const password = generatePassword();
  const totpSecret = no2fa ? null : generateTotpSecret();
  await db.adminUser.create({ data: { email, name, role, passwordHash: await hashPassword(password), totpSecret } });
  console.log(`admin created: ${email} (${role})`);
  console.log(`password: ${password}`);
  if (totpSecret) {
    console.log(`2fa secret: ${totpSecret}`);
    console.log(`2fa url:    ${otpauthUrl(totpSecret, email)}`);
  }
} finally {
  await db.$disconnect();
}

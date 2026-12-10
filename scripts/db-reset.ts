import { spawnSync } from "node:child_process";
import { Pool } from "pg";
import { getPgPort, getPgSslConfig } from "@/db/index.ts";

try {
  process.loadEnvFile?.();
} catch {
  // Ignore when .env does not exist.
}

const confirm = process.argv.includes("--confirm");
const allowRemote = process.argv.includes("--allow-remote");

if (!confirm) {
  console.error('Refusing to reset database without "--confirm". Run: npm run db:reset -- --confirm');
  process.exit(1);
}

if (process.env.NODE_ENV === "production") {
  console.error("Refusing to reset database when NODE_ENV=production.");
  process.exit(1);
}

const host = process.env.SQL_HOST?.trim();
const database = process.env.SQL_DB_NAME?.trim();
const user = (process.env.SQL_ADMIN_USER || process.env.SQL_USER)?.trim();
const password = process.env.SQL_ADMIN_PASSWORD ?? process.env.SQL_PASSWORD;

if (!host || !database || !user || !password) {
  console.error("Missing SQL_HOST, SQL_DB_NAME, SQL_USER, or SQL_PASSWORD in .env.");
  process.exit(1);
}

const isLocalHost = host === "localhost" || host === "127.0.0.1" || host === "::1";
if (!isLocalHost && !allowRemote) {
  console.error(
    `Refusing to reset non-local database host "${host}". Pass --allow-remote only if intentional.`,
  );
  process.exit(1);
}

async function main() {
  const pool = new Pool({
    host,
    port: getPgPort(),
    user,
    password,
    database,
    ssl: getPgSslConfig(),
    max: 2,
    connectionTimeoutMillis: 15000,
  });

  try {
    console.log(`Resetting local development database (${host}/${database})...`);
    await pool.query("DROP SCHEMA IF EXISTS public CASCADE");
    await pool.query("DROP SCHEMA IF EXISTS drizzle CASCADE");
    await pool.query("CREATE SCHEMA public");
    await pool.query("GRANT ALL ON SCHEMA public TO CURRENT_USER");
    console.log("Recreated empty public schema.");
  } finally {
    await pool.end();
  }

  for (const script of ["scripts/db-migrate.ts", "scripts/db-seed.ts"]) {
    const res = spawnSync("npx", ["tsx", script], { stdio: "inherit", env: process.env });
    if (res.status !== 0) {
      process.exit(res.status ?? 1);
    }
  }
  console.log("Local development database reset, migrated, and seeded.");
}

main().catch((err) => {
  console.error("Database reset failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});

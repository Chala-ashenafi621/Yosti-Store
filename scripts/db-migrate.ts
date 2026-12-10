import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { getPgPort, getPgSslConfig } from "@/db/index.ts";

try {
  process.loadEnvFile?.();
} catch {
  // Ignore if .env does not exist; rely on exported environment variables.
}

const host = process.env.SQL_HOST?.trim();
const database = process.env.SQL_DB_NAME?.trim();
const user = (process.env.SQL_ADMIN_USER || process.env.SQL_USER)?.trim();
const password = process.env.SQL_ADMIN_PASSWORD ?? process.env.SQL_PASSWORD;

if (!host || !database || !user || !password) {
  console.error(
    [
      "Missing PostgreSQL connection settings.",
      "Copy .env.example to .env and set SQL_HOST, SQL_DB_NAME, SQL_USER, and SQL_PASSWORD.",
    ].join(" "),
  );
  process.exit(1);
}

const port = getPgPort();
const ssl = getPgSslConfig();
const migrationsFolder = path.resolve(process.cwd(), "drizzle", "pg");

const EXPECTED_TABLES = [
  "app_kv",
  "app_settings",
  "categories",
  "conversation_participants",
  "conversations",
  "email_events",
  "merchant_notifications",
  "merchants",
  "message_reads",
  "messages",
  "moderation_actions",
  "moderation_reports",
  "newsletter_subscribers",
  "notifications",
  "order_events",
  "order_items",
  "orders",
  "product_reviews",
  "products",
  "profiles",
  "rate_limits",
  "reset_tokens",
  "sessions",
  "stores",
  "uploaded_images",
  "user_roles",
  "users",
  "wishlists",
];

async function main() {
  const pool = new Pool({
    host,
    port,
    user,
    password,
    database,
    ssl,
    max: 3,
    connectionTimeoutMillis: 15000,
  });

  try {
    await pool.query("SELECT 1");
    console.log(`Connected to PostgreSQL (${host}:${port}/${database}).`);

    const usersTableCheck = await pool.query<{ exists: boolean }>(
      `SELECT EXISTS (
        SELECT 1 FROM information_schema.tables
        WHERE table_schema = 'public' AND table_name = 'users'
      ) AS exists`,
    );
    const drizzleMetaCheck = await pool.query<{ exists: boolean }>(
      `SELECT EXISTS (
        SELECT 1 FROM information_schema.tables
        WHERE table_schema = 'drizzle' AND table_name = '__drizzle_migrations'
      ) AS exists`,
    );

    const hasUsersTable = Boolean(usersTableCheck.rows[0]?.exists);
    const hasDrizzleJournal = Boolean(drizzleMetaCheck.rows[0]?.exists);

    if ((!hasUsersTable || hasDrizzleJournal) && fs.existsSync(migrationsFolder)) {
      console.log(
        hasDrizzleJournal
          ? "Checking for pending Drizzle SQL migrations..."
          : `Applying Drizzle SQL migrations from ${migrationsFolder}...`,
      );
      const db = drizzle(pool);
      await migrate(db, { migrationsFolder });
      console.log("Database migrations applied cleanly.");
    } else {
      const preCheck = await pool.query<{ table_name: string }>(
        `SELECT table_name FROM information_schema.tables
         WHERE table_schema = 'public' AND table_name = ANY($1::text[])`,
        [EXPECTED_TABLES],
      );
      const preFound = new Set(preCheck.rows.map((r) => r.table_name));
      const preMissing = EXPECTED_TABLES.filter((t) => !preFound.has(t));
      if (preMissing.length > 0) {
        console.log(
          `Existing schema is missing ${preMissing.length} table(s); syncing via drizzle-kit push...`,
        );
        const res = spawnSync("npx", ["drizzle-kit", "push"], {
          stdio: "inherit",
          env: process.env,
        });
        if (res.status !== 0) {
          process.exit(res.status ?? 1);
        }
      } else {
        console.log(
          "Existing schema detected without Drizzle migration journal; all 28 tables are already present.",
        );
      }
    }

    const tableCheck = await pool.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public' AND table_name = ANY($1::text[])`,
      [EXPECTED_TABLES],
    );
    const found = new Set(tableCheck.rows.map((r) => r.table_name));
    const missing = EXPECTED_TABLES.filter((t) => !found.has(t));
    if (missing.length > 0) {
      throw new Error(`Migration completed but missing expected tables: ${missing.join(", ")}`);
    }
    console.log(`Verified ${found.size}/${EXPECTED_TABLES.length} tables in PostgreSQL.`);
  } catch (err) {
    console.error("Database migration failed:", err instanceof Error ? err.message : err);
    console.error(
      "Check that PostgreSQL is running (sudo systemctl status postgresql) and .env credentials are valid.",
    );
    process.exit(1);
  } finally {
    await pool.end();
  }
}

void main();

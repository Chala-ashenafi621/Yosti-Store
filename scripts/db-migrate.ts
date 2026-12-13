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

    const drizzleMetaCheck = await pool.query<{ exists: boolean }>(
      `SELECT EXISTS (
        SELECT 1 FROM information_schema.tables
        WHERE table_schema = 'drizzle' AND table_name = '__drizzle_migrations'
      ) AS exists`,
    );

    const hasDrizzleJournal = Boolean(drizzleMetaCheck.rows[0]?.exists);
    if (!fs.existsSync(migrationsFolder)) {
      throw new Error(
        `No reviewed PostgreSQL migration set exists at ${migrationsFolder}. Refusing to run an implicit schema push.`,
      );
    }

    const existingTables = await pool.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public' AND table_name = ANY($1::text[])`,
      [EXPECTED_TABLES],
    );
    if (existingTables.rowCount && !hasDrizzleJournal) {
      throw new Error(
        "An existing PostgreSQL schema has no Drizzle migration journal. Baseline/adopt it explicitly before applying migrations; no schema changes were made.",
      );
    }

    console.log(
      hasDrizzleJournal
        ? "Checking for pending Drizzle SQL migrations..."
        : `Applying Drizzle SQL migrations from ${migrationsFolder}...`,
    );
    await migrate(drizzle(pool), { migrationsFolder });
    console.log("Database migrations applied cleanly.");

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

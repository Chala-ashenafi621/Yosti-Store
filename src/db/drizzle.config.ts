import { defineConfig } from "drizzle-kit";

if (!process.env.VITEST) {
  try {
    process.loadEnvFile?.();
  } catch {
    // Ignore when .env does not exist; platform env vars are injected directly.
  }
}

const sqlHost = process.env.SQL_HOST;
const sqlPortRaw = process.env.SQL_PORT?.trim();
const sqlPort = sqlPortRaw ? Number(sqlPortRaw) : 5432;
const sqlDbName = process.env.SQL_DB_NAME;
const user = process.env.SQL_ADMIN_USER || process.env.SQL_USER;
const password = process.env.SQL_ADMIN_PASSWORD || process.env.SQL_PASSWORD;
const sslFlag = process.env.SQL_SSL?.trim().toLowerCase();
const ssl =
  sslFlag === "true" || sslFlag === "1" || sslFlag === "require"
    ? { rejectUnauthorized: process.env.SQL_SSL_REJECT_UNAUTHORIZED?.trim().toLowerCase() !== "false" }
    : false;

if (!sqlHost) {
  throw new Error("SQL_HOST must be set in environment variables.");
}
if (!sqlDbName) {
  throw new Error("SQL_DB_NAME must be set in environment variables.");
}
if (!user) {
  throw new Error("SQL_ADMIN_USER or SQL_USER must be set in environment variables.");
}
if (!password) {
  throw new Error("SQL_ADMIN_PASSWORD or SQL_PASSWORD must be set in environment variables.");
}

export default defineConfig({
  schema: "./src/db/schema.ts",
  out: "./drizzle/pg",
  dialect: "postgresql",
  schemaFilter: ["public"],
  dbCredentials: {
    host: sqlHost,
    port: Number.isInteger(sqlPort) && sqlPort > 0 ? sqlPort : 5432,
    user,
    password,
    database: sqlDbName,
    ssl,
  },
  verbose: true,
});

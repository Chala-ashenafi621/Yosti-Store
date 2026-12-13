import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema.ts";

if (!process.env.VITEST) {
  try {
    process.loadEnvFile?.();
  } catch {
    // Ignore when .env does not exist; platform env vars are injected directly.
  }
}

declare global {
  var _postgresPool: Pool | undefined;
}

export function getPgPort(): number {
  const raw = process.env.SQL_PORT?.trim();
  if (!raw) return 5432;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed > 0 && parsed <= 65535 ? parsed : 5432;
}

export function getPgSslConfig(): false | { rejectUnauthorized: boolean } {
  const ssl = process.env.SQL_SSL?.trim().toLowerCase();
  if (ssl === "true" || ssl === "1" || ssl === "require") {
    return {
      rejectUnauthorized: process.env.SQL_SSL_REJECT_UNAUTHORIZED?.trim().toLowerCase() !== "false",
    };
  }
  return false;
}

export const isCloudSqlConfigured = () =>
  Boolean(
    process.env.SQL_HOST &&
    process.env.SQL_USER &&
    process.env.SQL_PASSWORD &&
    process.env.SQL_DB_NAME,
  );

export const createPool = () => {
  if (!global._postgresPool) {
    global._postgresPool = new Pool({
      host: process.env.SQL_HOST,
      port: getPgPort(),
      user: process.env.SQL_USER,
      password: process.env.SQL_PASSWORD,
      database: process.env.SQL_DB_NAME,
      ssl: getPgSslConfig(),
      max: process.env.VERCEL ? 2 : 10,
      connectionTimeoutMillis: 15000,
    });

    global._postgresPool.on("error", (err) => {
      console.error("Unexpected error on idle SQL pool client:", err);
    });
  }
  return global._postgresPool;
};

let _db: ReturnType<typeof drizzle<typeof schema>> | undefined;

export const getDb = () => {
  if (!_db) {
    _db = drizzle(createPool(), { schema });
  }
  return _db;
};

export const db = new Proxy({} as ReturnType<typeof drizzle<typeof schema>>, {
  get(_, prop, receiver) {
    return Reflect.get(getDb(), prop, receiver);
  },
});

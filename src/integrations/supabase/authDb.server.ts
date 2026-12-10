import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Database } from "./types";

type Tables = Database["public"]["Tables"];
type AppRole = Database["public"]["Enums"]["app_role"];

export interface PersistedUserRow {
  id: string;
  email: string;
  password_hash: string | null;
  display_name: string;
  created_at: string;
}

export interface PersistedSessionRow {
  token_hash: string;
  user_id: string;
  expires_at: number;
  is_recovery: number;
  created_at: string;
}

export interface PersistedResetTokenRow {
  token_hash: string;
  user_id: string;
  expires_at: number;
  used: number;
  created_at: string;
}

export interface MarketplaceSnapshot {
  merchants: Tables["merchants"]["Row"][];
  stores: Tables["stores"]["Row"][];
  products: Tables["products"]["Row"][];
  orders: Tables["orders"]["Row"][];
  order_items: Tables["order_items"]["Row"][];
  order_events: Tables["order_events"]["Row"][];
  wishlists: Tables["wishlists"]["Row"][];
  app_settings: Tables["app_settings"]["Row"];
  merchant_notifications: Tables["merchant_notifications"]["Row"][];
  newsletter_subscribers: { email: string; subscribed_at: string }[];
}

const GLOBAL_SQL_DB_KEY = "__yostiAuthSqlDb__";
const GLOBAL_SQL_PATH_KEY = "__yostiAuthSqlPath__";

function findProjectRoot(): string {
  const cwd = process.cwd();
  const candidates = [
    cwd,
    path.resolve(cwd, ".."),
    path.resolve(cwd, "..", ".."),
    path.resolve(cwd, "..", "..", ".."),
  ];
  for (const dir of candidates) {
    if (
      fs.existsSync(path.join(dir, "data", "yosti-store.db")) ||
      (fs.existsSync(path.join(dir, "vite.config.ts")) &&
        fs.existsSync(path.join(dir, "package.json")))
    ) {
      return dir;
    }
  }
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, "package.json"))) return dir;
  }
  return cwd;
}

export function resolveAuthDbPath(): string {
  const override = process.env.AUTH_DB_PATH?.trim();
  if (override) return override === ":memory:" ? ":memory:" : path.resolve(override);
  if (process.env.VITEST) return ":memory:";
  return path.join(findProjectRoot(), "data", "yosti-store.db");
}

function initSchema(sqlDb: DatabaseSync) {
  sqlDb.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS app_kv (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT,
      display_name TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      is_recovery INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
    CREATE TABLE IF NOT EXISTS reset_tokens (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      used INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_reset_tokens_user_id ON reset_tokens(user_id);
    CREATE TABLE IF NOT EXISTS profiles (
      id TEXT PRIMARY KEY,
      display_name TEXT NOT NULL,
      email TEXT NOT NULL,
      created_at TEXT NOT NULL,
      preferences TEXT NOT NULL DEFAULT '{}',
      preferred_language TEXT,
      FOREIGN KEY(id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS user_roles (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('customer', 'merchant', 'admin')),
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_user_roles_user_id ON user_roles(user_id);
    CREATE TABLE IF NOT EXISTS marketplace_state (
      id INTEGER PRIMARY KEY CHECK(id = 1),
      state_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
}

export function getAuthDb(): DatabaseSync {
  const g = globalThis as Record<string, unknown>;
  const targetPath = resolveAuthDbPath();
  if (g[GLOBAL_SQL_DB_KEY] && g[GLOBAL_SQL_PATH_KEY] === targetPath) {
    return g[GLOBAL_SQL_DB_KEY] as DatabaseSync;
  }

  if (g[GLOBAL_SQL_DB_KEY]) {
    try {
      (g[GLOBAL_SQL_DB_KEY] as DatabaseSync).close();
    } catch {
      /* ignore close errors */
    }
    delete g[GLOBAL_SQL_DB_KEY];
  }

  if (targetPath !== ":memory:") {
    const dir = path.dirname(targetPath);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }

  const sqlDb = new DatabaseSync(targetPath);
  if (targetPath !== ":memory:") {
    try {
      sqlDb.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;");
    } catch {
      /* ignore if fs does not support WAL */
    }
    try {
      fs.chmodSync(targetPath, 0o600);
    } catch {
      /* ignore chmod errors on virtual fs */
    }
  }
  initSchema(sqlDb);

  g[GLOBAL_SQL_DB_KEY] = sqlDb;
  g[GLOBAL_SQL_PATH_KEY] = targetPath;
  return sqlDb;
}

export function closeAuthDbForTest() {
  const g = globalThis as Record<string, unknown>;
  if (g[GLOBAL_SQL_DB_KEY]) {
    try {
      (g[GLOBAL_SQL_DB_KEY] as DatabaseSync).close();
    } catch {
      /* ignore */
    }
    delete g[GLOBAL_SQL_DB_KEY];
    delete g[GLOBAL_SQL_PATH_KEY];
  }
}

export function getOrCreatePersistentSessionSecret(): string {
  const envSecret = process.env.SESSION_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) return envSecret;

  const sqlDb = getAuthDb();
  const existing = sqlDb.prepare("SELECT value FROM app_kv WHERE key = ?").get("session_secret") as
    { value: string } | undefined;
  if (existing?.value && existing.value.length >= 32) {
    return existing.value;
  }

  const generated = crypto.randomBytes(32).toString("hex");
  sqlDb
    .prepare("INSERT OR IGNORE INTO app_kv (key, value) VALUES (?, ?)")
    .run("session_secret", generated);
  const stored = sqlDb.prepare("SELECT value FROM app_kv WHERE key = ?").get("session_secret") as
    { value: string } | undefined;
  return stored?.value ?? generated;
}

/**
 * Safely seeds initial owner records and migrates any legacy `.storeifly-auth.local` state
 * WITHOUT EVER overwriting existing users or password hashes.
 */
export function seedAndMigrateAuthState(defaults: {
  users: PersistedUserRow[];
  profiles: Tables["profiles"]["Row"][];
  user_roles: Tables["user_roles"]["Row"][];
  snapshot: MarketplaceSnapshot;
}): {
  users: PersistedUserRow[];
  profiles: Tables["profiles"]["Row"][];
  user_roles: Tables["user_roles"]["Row"][];
  snapshot: MarketplaceSnapshot;
} {
  const sqlDb = getAuthDb();
  const root = findProjectRoot();
  const legacyAuthPath = path.join(root, ".storeifly-auth.local");
  const legacyNewsletterPath = path.join(root, ".yosti-newsletter.local");

  let legacy: {
    users?: PersistedUserRow[];
    profiles?: Tables["profiles"]["Row"][];
    user_roles?: Tables["user_roles"]["Row"][];
    merchants?: Tables["merchants"]["Row"][];
    stores?: Tables["stores"]["Row"][];
  } | null = null;

  if (!process.env.VITEST && fs.existsSync(legacyAuthPath)) {
    try {
      legacy = JSON.parse(fs.readFileSync(legacyAuthPath, "utf8")) as typeof legacy;
    } catch {
      legacy = null;
    }
  }

  let legacyNewsletter: { email: string; subscribed_at: string }[] = [];
  if (!process.env.VITEST && fs.existsSync(legacyNewsletterPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(legacyNewsletterPath, "utf8"));
      if (Array.isArray(parsed)) legacyNewsletter = parsed;
    } catch {
      legacyNewsletter = [];
    }
  }

  sqlDb.exec("BEGIN IMMEDIATE");
  try {
    const insertUserIgnore = sqlDb.prepare(
      "INSERT OR IGNORE INTO users (id, email, password_hash, display_name, created_at) VALUES (?, ?, ?, ?, ?)",
    );
    const fillMissingHash = sqlDb.prepare(
      "UPDATE users SET password_hash = ? WHERE id = ? AND password_hash IS NULL",
    );
    const insertProfileIgnore = sqlDb.prepare(
      "INSERT OR IGNORE INTO profiles (id, display_name, email, created_at, preferences, preferred_language) VALUES (?, ?, ?, ?, ?, ?)",
    );
    const insertRoleIgnore = sqlDb.prepare(
      "INSERT OR IGNORE INTO user_roles (id, user_id, role) VALUES (?, ?, ?)",
    );

    // 1. Migrate legacy `.storeifly-auth.local` users non-destructively first.
    if (legacy?.users) {
      for (const u of legacy.users) {
        if (!u?.id || !u?.email) continue;
        const email = u.email.trim().toLowerCase();
        insertUserIgnore.run(
          u.id,
          email,
          u.password_hash ?? null,
          u.display_name ?? "",
          u.created_at ?? new Date().toISOString(),
        );
        if (u.password_hash) {
          fillMissingHash.run(u.password_hash, u.id);
        }
      }
    }

    // 2. Ensure seed owner accounts exist if not already present (never alters existing rows).
    for (const u of defaults.users) {
      insertUserIgnore.run(
        u.id,
        u.email.trim().toLowerCase(),
        u.password_hash ?? null,
        u.display_name,
        u.created_at,
      );
    }

    // 3. Profiles & roles (legacy first, then defaults; both INSERT OR IGNORE).
    const profileSource = [...(legacy?.profiles ?? []), ...defaults.profiles];
    for (const p of profileSource) {
      if (!p?.id) continue;
      insertProfileIgnore.run(
        p.id,
        p.display_name ?? "",
        (p.email ?? "").trim().toLowerCase(),
        p.created_at ?? new Date().toISOString(),
        JSON.stringify(p.preferences ?? {}),
        p.preferred_language ?? null,
      );
    }

    const roleSource = [...(legacy?.user_roles ?? []), ...defaults.user_roles];
    for (const r of roleSource) {
      if (!r?.id || !r?.user_id || !r?.role) continue;
      const hasRole = sqlDb
        .prepare("SELECT 1 FROM user_roles WHERE user_id = ? AND role = ?")
        .get(r.user_id, r.role);
      if (!hasRole) {
        insertRoleIgnore.run(r.id, r.user_id, r.role);
      }
    }

    // 4. Marketplace snapshot (merchants, stores, products, orders, etc.)
    const existingState = sqlDb
      .prepare("SELECT state_json FROM marketplace_state WHERE id = 1")
      .get() as { state_json: string } | undefined;

    if (!existingState) {
      const initialSnapshot: MarketplaceSnapshot = {
        ...defaults.snapshot,
        merchants:
          Array.isArray(legacy?.merchants) && legacy.merchants.length > 0
            ? legacy.merchants
            : defaults.snapshot.merchants,
        stores:
          Array.isArray(legacy?.stores) && legacy.stores.length > 0
            ? legacy.stores
            : defaults.snapshot.stores,
        newsletter_subscribers: legacyNewsletter,
      };
      sqlDb
        .prepare("INSERT INTO marketplace_state (id, state_json, updated_at) VALUES (1, ?, ?)")
        .run(JSON.stringify(initialSnapshot), new Date().toISOString());
    }

    sqlDb.exec("COMMIT");
  } catch (err) {
    try {
      sqlDb.exec("ROLLBACK");
    } catch {
      /* ignore rollback error */
    }
    throw err;
  }

  return loadAllFromDb(defaults.snapshot);
}

function loadAllFromDb(fallbackSnapshot: MarketplaceSnapshot): {
  users: PersistedUserRow[];
  profiles: Tables["profiles"]["Row"][];
  user_roles: Tables["user_roles"]["Row"][];
  snapshot: MarketplaceSnapshot;
} {
  const sqlDb = getAuthDb();
  const users = sqlDb
    .prepare("SELECT id, email, password_hash, display_name, created_at FROM users")
    .all() as unknown as PersistedUserRow[];

  const rawProfiles = sqlDb
    .prepare(
      "SELECT id, display_name, email, created_at, preferences, preferred_language FROM profiles",
    )
    .all() as unknown as {
    id: string;
    display_name: string;
    email: string;
    created_at: string;
    preferences: string;
    preferred_language: string | null;
  }[];

  const profiles: Tables["profiles"]["Row"][] = rawProfiles.map((p) => {
    let prefs: Record<string, unknown> = {};
    try {
      prefs = JSON.parse(p.preferences || "{}") as Record<string, unknown>;
    } catch {
      prefs = {};
    }
    return {
      id: p.id,
      display_name: p.display_name,
      email: p.email,
      created_at: p.created_at,
      preferences: prefs,
      preferred_language: p.preferred_language,
    };
  });

  const user_roles = sqlDb
    .prepare("SELECT id, user_id, role FROM user_roles")
    .all() as unknown as Tables["user_roles"]["Row"][];

  const stateRow = sqlDb.prepare("SELECT state_json FROM marketplace_state WHERE id = 1").get() as
    { state_json: string } | undefined;

  let snapshot = fallbackSnapshot;
  if (stateRow?.state_json) {
    try {
      const parsed = JSON.parse(stateRow.state_json) as Partial<MarketplaceSnapshot>;
      snapshot = {
        ...fallbackSnapshot,
        ...parsed,
      };
    } catch {
      snapshot = fallbackSnapshot;
    }
  }

  return { users, profiles, user_roles, snapshot };
}

export function dbFindUserByEmail(email: string): PersistedUserRow | null {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return null;
  const row = getAuthDb()
    .prepare(
      "SELECT id, email, password_hash, display_name, created_at FROM users WHERE lower(email) = ?",
    )
    .get(normalized) as unknown as PersistedUserRow | undefined;
  return row ?? null;
}

export function dbFindUserById(userId: string): PersistedUserRow | null {
  const row = getAuthDb()
    .prepare("SELECT id, email, password_hash, display_name, created_at FROM users WHERE id = ?")
    .get(userId) as unknown as PersistedUserRow | undefined;
  return row ?? null;
}

export function dbInsertNewUser(params: {
  user: PersistedUserRow;
  profile: Tables["profiles"]["Row"];
  roleRow: Tables["user_roles"]["Row"];
}) {
  const sqlDb = getAuthDb();
  sqlDb.exec("BEGIN IMMEDIATE");
  try {
    sqlDb
      .prepare(
        "INSERT INTO users (id, email, password_hash, display_name, created_at) VALUES (?, ?, ?, ?, ?)",
      )
      .run(
        params.user.id,
        params.user.email.trim().toLowerCase(),
        params.user.password_hash,
        params.user.display_name,
        params.user.created_at,
      );
    sqlDb
      .prepare(
        "INSERT INTO profiles (id, display_name, email, created_at, preferences, preferred_language) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .run(
        params.profile.id,
        params.profile.display_name,
        params.profile.email.trim().toLowerCase(),
        params.profile.created_at,
        JSON.stringify(params.profile.preferences ?? {}),
        params.profile.preferred_language ?? null,
      );
    sqlDb
      .prepare("INSERT INTO user_roles (id, user_id, role) VALUES (?, ?, ?)")
      .run(params.roleRow.id, params.roleRow.user_id, params.roleRow.role);
    sqlDb.exec("COMMIT");
  } catch (err) {
    try {
      sqlDb.exec("ROLLBACK");
    } catch {
      /* ignore */
    }
    throw err;
  }
}

export function dbUpdateUserPasswordHash(userId: string, newHash: string) {
  getAuthDb().prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(newHash, userId);
}

export function dbUpdateUserEmail(userId: string, nextEmail: string) {
  const normalized = nextEmail.trim().toLowerCase();
  const sqlDb = getAuthDb();
  sqlDb.exec("BEGIN IMMEDIATE");
  try {
    sqlDb.prepare("UPDATE users SET email = ? WHERE id = ?").run(normalized, userId);
    sqlDb.prepare("UPDATE profiles SET email = ? WHERE id = ?").run(normalized, userId);
    sqlDb.exec("COMMIT");
  } catch (err) {
    try {
      sqlDb.exec("ROLLBACK");
    } catch {
      /* ignore */
    }
    throw err;
  }
}

export function dbSyncProfile(profile: Tables["profiles"]["Row"]) {
  getAuthDb()
    .prepare(
      `INSERT INTO profiles (id, display_name, email, created_at, preferences, preferred_language)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         display_name = excluded.display_name,
         email = excluded.email,
         preferences = excluded.preferences,
         preferred_language = excluded.preferred_language`,
    )
    .run(
      profile.id,
      profile.display_name,
      profile.email.trim().toLowerCase(),
      profile.created_at,
      JSON.stringify(profile.preferences ?? {}),
      profile.preferred_language ?? null,
    );
}

export function dbSetUserRole(userId: string, role: AppRole) {
  const sqlDb = getAuthDb();
  const existing = sqlDb
    .prepare("SELECT id FROM user_roles WHERE user_id = ? LIMIT 1")
    .get(userId) as { id: string } | undefined;
  if (existing) {
    sqlDb.prepare("UPDATE user_roles SET role = ? WHERE id = ?").run(role, existing.id);
  } else {
    sqlDb
      .prepare("INSERT INTO user_roles (id, user_id, role) VALUES (?, ?, ?)")
      .run(crypto.randomUUID(), userId, role);
  }
}

export function dbInsertSession(entry: PersistedSessionRow) {
  getAuthDb()
    .prepare(
      "INSERT OR REPLACE INTO sessions (token_hash, user_id, expires_at, is_recovery, created_at) VALUES (?, ?, ?, ?, ?)",
    )
    .run(entry.token_hash, entry.user_id, entry.expires_at, entry.is_recovery, entry.created_at);
}

export function dbFindSession(tokenHash: string): PersistedSessionRow | null {
  const row = getAuthDb()
    .prepare(
      "SELECT token_hash, user_id, expires_at, is_recovery, created_at FROM sessions WHERE token_hash = ?",
    )
    .get(tokenHash) as unknown as PersistedSessionRow | undefined;
  return row ?? null;
}

export function dbClearSessionRecovery(tokenHash: string) {
  getAuthDb().prepare("UPDATE sessions SET is_recovery = 0 WHERE token_hash = ?").run(tokenHash);
}

export function dbDeleteSession(tokenHash: string) {
  getAuthDb().prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash);
}

export function dbRevokeUserSessions(userId: string, exceptTokenHash?: string | null) {
  if (exceptTokenHash) {
    getAuthDb()
      .prepare("DELETE FROM sessions WHERE user_id = ? AND token_hash != ?")
      .run(userId, exceptTokenHash);
  } else {
    getAuthDb().prepare("DELETE FROM sessions WHERE user_id = ?").run(userId);
  }
}

export function dbInsertResetToken(entry: PersistedResetTokenRow) {
  const sqlDb = getAuthDb();
  sqlDb.exec("BEGIN IMMEDIATE");
  try {
    sqlDb
      .prepare("UPDATE reset_tokens SET used = 1 WHERE user_id = ? AND used = 0")
      .run(entry.user_id);
    sqlDb
      .prepare(
        "INSERT INTO reset_tokens (token_hash, user_id, expires_at, used, created_at) VALUES (?, ?, ?, ?, ?)",
      )
      .run(entry.token_hash, entry.user_id, entry.expires_at, entry.used, entry.created_at);
    sqlDb.exec("COMMIT");
  } catch (err) {
    try {
      sqlDb.exec("ROLLBACK");
    } catch {
      /* ignore */
    }
    throw err;
  }
}

export function dbConsumeResetToken(tokenHash: string): PersistedResetTokenRow | null {
  const sqlDb = getAuthDb();
  sqlDb.exec("BEGIN IMMEDIATE");
  try {
    const row = sqlDb
      .prepare(
        "SELECT token_hash, user_id, expires_at, used, created_at FROM reset_tokens WHERE token_hash = ?",
      )
      .get(tokenHash) as unknown as PersistedResetTokenRow | undefined;
    if (!row || row.used !== 0 || Date.now() >= row.expires_at) {
      sqlDb.exec("COMMIT");
      return null;
    }
    sqlDb.prepare("UPDATE reset_tokens SET used = 1 WHERE token_hash = ?").run(tokenHash);
    sqlDb.exec("COMMIT");
    return row;
  } catch (err) {
    try {
      sqlDb.exec("ROLLBACK");
    } catch {
      /* ignore */
    }
    throw err;
  }
}

export function dbSaveMarketplaceSnapshot(snapshot: MarketplaceSnapshot) {
  getAuthDb()
    .prepare(
      `INSERT INTO marketplace_state (id, state_json, updated_at)
       VALUES (1, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         state_json = excluded.state_json,
         updated_at = excluded.updated_at`,
    )
    .run(JSON.stringify(snapshot), new Date().toISOString());
}

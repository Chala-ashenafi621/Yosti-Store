import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import bcrypt from "bcryptjs";
import { and, asc, desc, eq, gte, isNull, like, ne, sql } from "drizzle-orm";
import { DatabaseSync } from "node:sqlite";
import { categories as seedCategories } from "@/data/categories";
import { merchants as seedMerchants, stores as seedStores } from "@/data/merchants";
import { getInitialProducts } from "@/data/products";
import { db, isCloudSqlConfigured } from "@/db/index.ts";
import {
  appKv,
  appSettings,
  categories,
  emailEvents,
  merchantNotifications,
  merchants,
  moderationActions,
  newsletterSubscribers,
  notifications,
  orderEvents,
  orderItems,
  orders,
  productReviews,
  products,
  profiles,
  rateLimits,
  resetTokens,
  sessions,
  stores,
  uploadedImages,
  userRoles,
  users,
  wishlists,
} from "@/db/schema.ts";
import { adminAuth } from "@/lib/firebase-admin";
import {
  sendAdminProductSubmissionEmail,
  sendCustomerNewProductEmail,
  sendOrderNotificationEmail,
  sendPasswordChangedEmail,
  sendPasswordResetEmail,
  sendProductApprovalDecisionEmail,
  sendRegistrationConfirmationEmail,
  type EmailSendResult,
} from "@/lib/emailService.server";
import { publishToAll, publishToRoles, publishToUsers } from "@/lib/realtime.server";
import { passwordSchema } from "@/services/authRules";
import { shippingFor } from "@/services/orderService";
import type { Database } from "@/integrations/supabase/types";
import type { MockFilter, MockQueryPayload } from "@/integrations/supabase/mockStore.server";

const scryptAsync = promisify(crypto.scrypt);
const BCRYPT_ROUNDS = 12;
const DUMMY_BCRYPT_HASH = "$2b$12$C6UzMDM.H6dfI/f/IKxGhu6y6v9eC1i9Q0g4d8U7K2S0qL2vY7Q9m";

export const ADMIN_ACCOUNT_EMAIL = "chalaashenafi5@gmail.com";
export const MERCHANT_ACCOUNT_EMAIL = "yosti829@gmail.com";
export const PG_SESSION_COOKIE = "storeifly_mock_session";

const ADMIN_USER_ID = "00000000-0000-4000-8000-000000000001";
const MERCHANT_USER_ID = "00000000-0000-4000-8000-000000000002";

type AppRole = Database["public"]["Enums"]["app_role"];
type OrderStatus = Database["public"]["Enums"]["order_status"];
type OrderItemStatus = Database["public"]["Enums"]["order_item_status"];

export interface PgUserRow {
  id: string;
  uid: string | null;
  email: string;
  password_hash: string | null;
  display_name: string;
  email_verified: boolean;
  account_status: "active" | "suspended" | "banned";
  suspended_until: string | null;
  ban_reason: string | null;
  chat_restricted: boolean;
  created_at: string;
}

const GLOBAL_SEED_PROMISE = "__yostiPgSeedPromise__";
const GLOBAL_SESSION_SECRET = "__yostiPgSessionSecret__";

export function isPgStoreEnabled(): boolean {
  if (!isCloudSqlConfigured()) return false;
  if (process.env.VITEST && process.env.USE_PG_FOR_TEST !== "1") return false;
  return true;
}

function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}

function toBase64Url(input: string): string {
  return Buffer.from(input, "utf8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

export async function verifyPassword(
  password: string,
  storedHash: string | null,
): Promise<boolean> {
  if (!storedHash) {
    await bcrypt.compare(password, DUMMY_BCRYPT_HASH);
    return false;
  }
  if (/^\$2[aby]\$\d{2}\$/.test(storedHash)) {
    return bcrypt.compare(password, storedHash);
  }
  const parts = storedHash.split(":");
  if (parts.length !== 3 || parts[0] !== "scrypt") {
    await bcrypt.compare(password, DUMMY_BCRYPT_HASH);
    return false;
  }
  const [, salt, hashHex] = parts;
  if (!salt || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  const actual = (await scryptAsync(password, salt, 64)) as Buffer;
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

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
      fs.existsSync(path.join(dir, "vite.config.ts")) &&
      fs.existsSync(path.join(dir, "package.json"))
    ) {
      return dir;
    }
  }
  return cwd;
}

function backupFileIfExists(filePath: string, root: string) {
  if (!fs.existsSync(filePath)) return;
  try {
    const backupDir = path.join(root, "data", "backups");
    fs.mkdirSync(backupDir, { recursive: true, mode: 0o700 });
    const base = path.basename(filePath);
    const dest = path.join(backupDir, `${base}.${Date.now()}.bak`);
    fs.copyFileSync(filePath, dest);
  } catch {
    /* ignore backup errors on read-only fs */
  }
}

export async function ensurePgSeeded(): Promise<void> {
  const g = globalThis as Record<string, unknown>;
  if (!g[GLOBAL_SEED_PROMISE]) {
    g[GLOBAL_SEED_PROMISE] = runPgSeedOnce().catch((err) => {
      delete g[GLOBAL_SEED_PROMISE];
      throw err;
    });
  }
  return g[GLOBAL_SEED_PROMISE] as Promise<void>;
}

async function runPgSeedOnce(): Promise<void> {
  const root = findProjectRoot();
  const sqlitePath = path.join(root, "data", "yosti-store.db");
  const legacyAuthPath = path.join(root, ".storeifly-auth.local");
  const legacyNewsletterPath = path.join(root, ".yosti-newsletter.local");

  let sqliteUsers: {
    id: string;
    email: string;
    password_hash: string | null;
    display_name: string;
    created_at: string;
  }[] = [];
  let sqliteProfiles: {
    id: string;
    display_name: string;
    email: string;
    created_at: string;
    preferences: string;
    preferred_language: string | null;
  }[] = [];
  let sqliteRoles: { id: string; user_id: string; role: string }[] = [];
  let sqliteSnapshot: {
    merchants?: Database["public"]["Tables"]["merchants"]["Row"][];
    stores?: Database["public"]["Tables"]["stores"]["Row"][];
    products?: Database["public"]["Tables"]["products"]["Row"][];
    orders?: Database["public"]["Tables"]["orders"]["Row"][];
    order_items?: Database["public"]["Tables"]["order_items"]["Row"][];
    order_events?: Database["public"]["Tables"]["order_events"]["Row"][];
    wishlists?: Database["public"]["Tables"]["wishlists"]["Row"][];
    app_settings?: Database["public"]["Tables"]["app_settings"]["Row"];
    merchant_notifications?: Database["public"]["Tables"]["merchant_notifications"]["Row"][];
    newsletter_subscribers?: { email: string; subscribed_at: string }[];
  } | null = null;
  let sqliteSessionSecret: string | null = null;

  if (!process.env.VITEST && fs.existsSync(sqlitePath)) {
    backupFileIfExists(sqlitePath, root);
    try {
      const sdb = new DatabaseSync(sqlitePath, { readOnly: true });
      try {
        sqliteUsers = sdb
          .prepare("SELECT id, email, password_hash, display_name, created_at FROM users")
          .all() as unknown as typeof sqliteUsers;
        sqliteProfiles = sdb
          .prepare(
            "SELECT id, display_name, email, created_at, preferences, preferred_language FROM profiles",
          )
          .all() as unknown as typeof sqliteProfiles;
        sqliteRoles = sdb
          .prepare("SELECT id, user_id, role FROM user_roles")
          .all() as unknown as typeof sqliteRoles;
        const sec = sdb.prepare("SELECT value FROM app_kv WHERE key = 'session_secret'").get() as
          { value?: string } | undefined;
        if (sec?.value) sqliteSessionSecret = sec.value;
        const st = sdb.prepare("SELECT state_json FROM marketplace_state WHERE id = 1").get() as
          { state_json?: string } | undefined;
        if (st?.state_json) {
          sqliteSnapshot = JSON.parse(st.state_json) as typeof sqliteSnapshot;
        }
      } finally {
        sdb.close();
      }
    } catch {
      /* ignore corrupted or empty sqlite */
    }
  }

  let legacyAuth: {
    users?: typeof sqliteUsers;
    profiles?: Database["public"]["Tables"]["profiles"]["Row"][];
    user_roles?: { id: string; user_id: string; role: string }[];
    merchants?: Database["public"]["Tables"]["merchants"]["Row"][];
    stores?: Database["public"]["Tables"]["stores"]["Row"][];
  } | null = null;
  if (!process.env.VITEST && fs.existsSync(legacyAuthPath)) {
    backupFileIfExists(legacyAuthPath, root);
    try {
      legacyAuth = JSON.parse(fs.readFileSync(legacyAuthPath, "utf8")) as typeof legacyAuth;
    } catch {
      legacyAuth = null;
    }
  }

  let legacyNewsletter: { email: string; subscribed_at: string }[] = [];
  if (!process.env.VITEST && fs.existsSync(legacyNewsletterPath)) {
    backupFileIfExists(legacyNewsletterPath, root);
    try {
      const parsed = JSON.parse(fs.readFileSync(legacyNewsletterPath, "utf8"));
      if (Array.isArray(parsed)) legacyNewsletter = parsed;
    } catch {
      legacyNewsletter = [];
    }
  }

  const now = new Date().toISOString();

  await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(72839104)`);

    // 0. Session secret
    if (sqliteSessionSecret) {
      await tx
        .insert(appKv)
        .values({ key: "session_secret", value: sqliteSessionSecret })
        .onConflictDoNothing();
    }

    // 1. Categories
    for (let i = 0; i < seedCategories.length; i++) {
      const c = seedCategories[i]!;
      await tx
        .insert(categories)
        .values({
          id: c.id,
          name: c.name,
          description: c.description,
          image: c.image,
          sortOrder: i,
          active: true,
          createdAt: "2024-01-01T00:00:00.000Z",
        })
        .onConflictDoNothing();
    }

    // 2. Migrate SQLite/legacy users + seed default owner accounts (non-destructive)
    const candidateUsers = [
      ...(sqliteUsers ?? []),
      ...(legacyAuth?.users ?? []),
      {
        id: ADMIN_USER_ID,
        email: ADMIN_ACCOUNT_EMAIL,
        password_hash: null,
        display_name: "Chala Ashenafi",
        created_at: "2024-01-01T00:00:00.000Z",
      },
      {
        id: MERCHANT_USER_ID,
        email: MERCHANT_ACCOUNT_EMAIL,
        password_hash: null,
        display_name: "Yosti Store",
        created_at: "2024-01-01T00:00:00.000Z",
      },
    ];

    for (const u of candidateUsers) {
      if (!u?.id || !u?.email) continue;
      const email = u.email.trim().toLowerCase();
      await tx
        .insert(users)
        .values({
          id: u.id,
          email,
          passwordHash: u.password_hash ?? null,
          displayName: u.display_name ?? email.split("@")[0] ?? "User",
          emailVerified: true,
          createdAt: u.created_at ?? now,
        })
        .onConflictDoNothing();
      if (u.password_hash) {
        await tx
          .update(users)
          .set({ passwordHash: u.password_hash })
          .where(and(eq(users.id, u.id), sql`${users.passwordHash} IS NULL`));
      }
    }

    // 3. Profiles
    for (const p of sqliteProfiles) {
      let prefs: Record<string, unknown> = {};
      try {
        prefs = JSON.parse(p.preferences || "{}") as Record<string, unknown>;
      } catch {
        prefs = {};
      }
      await tx
        .insert(profiles)
        .values({
          id: p.id,
          displayName: p.display_name,
          email: p.email.trim().toLowerCase(),
          createdAt: p.created_at,
          preferences: prefs,
          preferredLanguage: p.preferred_language ?? null,
        })
        .onConflictDoNothing();
    }
    for (const p of legacyAuth?.profiles ?? []) {
      await tx
        .insert(profiles)
        .values({
          id: p.id,
          displayName: p.display_name ?? "",
          email: (p.email ?? "").trim().toLowerCase(),
          createdAt: p.created_at ?? now,
          preferences: (p.preferences as Record<string, unknown>) ?? {},
          preferredLanguage: p.preferred_language ?? null,
        })
        .onConflictDoNothing();
    }
    for (const u of [
      { id: ADMIN_USER_ID, email: ADMIN_ACCOUNT_EMAIL, displayName: "Chala Ashenafi" },
      { id: MERCHANT_USER_ID, email: MERCHANT_ACCOUNT_EMAIL, displayName: "Yosti Store" },
    ]) {
      await tx
        .insert(profiles)
        .values({
          id: u.id,
          displayName: u.displayName,
          email: u.email,
          createdAt: "2024-01-01T00:00:00.000Z",
          preferences: {},
          preferredLanguage: null,
        })
        .onConflictDoNothing();
    }

    // 4. Roles
    const candidateRoles = [
      ...sqliteRoles,
      ...(legacyAuth?.user_roles ?? []),
      { id: "00000000-0000-4000-8000-000000000101", user_id: ADMIN_USER_ID, role: "admin" },
      { id: "00000000-0000-4000-8000-000000000102", user_id: MERCHANT_USER_ID, role: "merchant" },
    ];
    for (const r of candidateRoles) {
      if (!r?.id || !r?.user_id || !r?.role) continue;
      if (r.role !== "admin" && r.role !== "merchant" && r.role !== "customer") continue;
      await tx
        .insert(userRoles)
        .values({ id: r.id, userId: r.user_id, role: r.role })
        .onConflictDoNothing();
    }

    // 5. Seed merchants & stores only if no merchants exist yet (or from snapshot)
    const existingMerchants = await tx.select({ id: merchants.id }).from(merchants).limit(1);
    if (existingMerchants.length === 0) {
      const mSource =
        sqliteSnapshot?.merchants && sqliteSnapshot.merchants.length > 0
          ? sqliteSnapshot.merchants
          : legacyAuth?.merchants && legacyAuth.merchants.length > 0
            ? legacyAuth.merchants
            : [
                {
                  id: "m-yosti-store",
                  owner_user_id: MERCHANT_USER_ID,
                  owner_name: "Yosti Store",
                  email: MERCHANT_ACCOUNT_EMAIL,
                  categories: ["electronics", "fashion", "home", "beauty", "sports"],
                  status: "active" as const,
                  approved: true,
                  review_status: "approved",
                  reviewed_at: "2024-01-01T00:00:00.000Z",
                  review_round: 1,
                  joined_at: "2024-01-01T00:00:00.000Z",
                },
                ...seedMerchants.map((m) => ({
                  id: m.id,
                  owner_user_id: m.ownerUserId,
                  owner_name: m.ownerName,
                  email: m.email,
                  categories: [...m.categories],
                  status: m.status,
                  approved: m.approved,
                  review_status: m.reviewStatus,
                  reviewed_at: m.reviewedAt,
                  review_round: m.approved ? 1 : 0,
                  joined_at: m.joinedAt,
                })),
              ];

      for (const m of mSource) {
        await tx
          .insert(merchants)
          .values({
            id: m.id,
            ownerUserId: m.owner_user_id ?? null,
            ownerName: m.owner_name,
            email: m.email.trim().toLowerCase(),
            categories: m.categories ?? [],
            status: m.status ?? "suspended",
            approved: Boolean(m.approved),
            reviewStatus: m.review_status ?? "pending",
            reviewedAt: m.reviewed_at ?? null,
            reviewRound: m.review_round ?? 0,
            joinedAt: m.joined_at ?? now,
          })
          .onConflictDoNothing();
      }

      const sSource =
        sqliteSnapshot?.stores && sqliteSnapshot.stores.length > 0
          ? sqliteSnapshot.stores
          : legacyAuth?.stores && legacyAuth.stores.length > 0
            ? legacyAuth.stores
            : [
                {
                  merchant_id: "m-yosti-store",
                  name: "Yosti Store",
                  description:
                    "Ethiopia's curated multi-vendor marketplace destination for electronics, fashion, homeware and more.",
                  logo: "/images/yosti-store-logo.jpg",
                  email: MERCHANT_ACCOUNT_EMAIL,
                  phone: "+251 911 000 000",
                  city: "Addis Ababa",
                  status: "active" as const,
                  is_main: true,
                },
                ...seedStores.map((s) => ({
                  merchant_id: s.merchantId,
                  name: s.name,
                  description: s.description,
                  logo: s.logo,
                  email: s.email,
                  phone: s.phone,
                  city: s.city,
                  status: s.status,
                  is_main: s.isMain,
                })),
              ];

      for (const s of sSource) {
        await tx
          .insert(stores)
          .values({
            merchantId: s.merchant_id,
            name: s.name,
            description: s.description ?? "",
            logo: s.logo ?? "/images/yosti-store-logo.jpg",
            email: (s.email ?? "").trim().toLowerCase(),
            phone: s.phone ?? "",
            city: s.city ?? "",
            status: s.status ?? "suspended",
            isMain: Boolean(s.is_main),
          })
          .onConflictDoNothing();
      }
    }

    // 6. Products
    const existingProducts = await tx.select({ id: products.id }).from(products).limit(1);
    if (existingProducts.length === 0) {
      const pSource =
        sqliteSnapshot?.products && sqliteSnapshot.products.length > 0
          ? sqliteSnapshot.products
          : getInitialProducts().map((p) => ({
              id: p.id,
              name: p.name,
              description: p.description,
              price: p.price,
              original_price: p.originalPrice ?? null,
              category: p.category,
              image: p.image,
              images: [...p.images],
              rating: p.rating,
              review_count: p.reviewCount,
              stock: p.stock,
              sku: p.sku,
              merchant_id: p.merchantId,
              featured: p.featured,
              tags: [...p.tags],
              created_at: p.createdAt,
              status: p.status,
              source: p.source,
            }));

      for (const p of pSource) {
        await tx
          .insert(products)
          .values({
            id: p.id,
            name: p.name,
            description: p.description,
            price: Number(p.price),
            originalPrice: p.original_price == null ? null : Number(p.original_price),
            category: p.category,
            image: p.image,
            images: p.images ?? [p.image],
            rating: Number(p.rating ?? 0),
            reviewCount: Number(p.review_count ?? 0),
            stock: Number(p.stock ?? 0),
            sku: p.sku,
            merchantId: p.merchant_id,
            featured: Boolean(p.featured),
            tags: p.tags ?? [],
            createdAt: p.created_at ?? now,
            status: p.status ?? "active",
            source: p.source ?? "seed",
          })
          .onConflictDoNothing();
      }
    }

    // 7. Orders / wishlists / notifications from SQLite snapshot if DB was empty
    if (sqliteSnapshot?.orders?.length) {
      for (const o of sqliteSnapshot.orders) {
        await tx
          .insert(orders)
          .values({
            id: o.id,
            userId: o.user_id,
            customer: o.customer as {
              name: string;
              email: string;
              phone: string;
              address: string;
              city: string;
              notes?: string;
            },
            subtotal: Number(o.subtotal),
            shipping: Number(o.shipping),
            total: Number(o.total),
            status: o.status,
            createdAt: o.created_at,
            updatedAt: o.updated_at,
          })
          .onConflictDoNothing();
      }
      for (const oi of sqliteSnapshot.order_items ?? []) {
        await tx
          .insert(orderItems)
          .values({
            id: oi.id,
            orderId: oi.order_id,
            productId: oi.product_id,
            name: oi.name,
            image: oi.image,
            price: Number(oi.price),
            quantity: oi.quantity,
            merchantId: oi.merchant_id,
            merchantName: oi.merchant_name,
            status: oi.status,
            updatedAt: oi.updated_at,
          })
          .onConflictDoNothing();
      }
      for (const ev of sqliteSnapshot.order_events ?? []) {
        await tx
          .insert(orderEvents)
          .values({
            id: ev.id,
            orderId: ev.order_id,
            orderItemId: ev.order_item_id ?? null,
            status: ev.status,
            changedBy: ev.changed_by ?? null,
            createdAt: ev.created_at,
          })
          .onConflictDoNothing();
      }
    }

    for (const w of sqliteSnapshot?.wishlists ?? []) {
      await tx
        .insert(wishlists)
        .values({
          userId: w.user_id,
          productId: w.product_id,
          addedAt: w.added_at,
        })
        .onConflictDoNothing();
    }

    for (const n of sqliteSnapshot?.merchant_notifications ?? []) {
      await tx
        .insert(merchantNotifications)
        .values({
          id: n.id,
          merchantId: n.merchant_id,
          kind: n.kind,
          reviewRound: n.review_round,
          recipient: n.recipient,
          status: n.status,
          error: n.error ?? null,
          createdAt: n.created_at,
          updatedAt: n.updated_at,
        })
        .onConflictDoNothing();
    }

    for (const sub of [...(sqliteSnapshot?.newsletter_subscribers ?? []), ...legacyNewsletter]) {
      if (!sub?.email) continue;
      await tx
        .insert(newsletterSubscribers)
        .values({
          email: sub.email.trim().toLowerCase(),
          subscribedAt: sub.subscribed_at ?? now,
        })
        .onConflictDoNothing();
    }

    // 8. App Settings
    await tx
      .insert(appSettings)
      .values({
        id: true,
        requireEmailConfirmation: sqliteSnapshot?.app_settings?.require_email_confirmation ?? false,
        updatedAt: sqliteSnapshot?.app_settings?.updated_at ?? now,
        updatedBy: sqliteSnapshot?.app_settings?.updated_by ?? null,
      })
      .onConflictDoNothing();
  });
}

async function getPgSessionSecret(): Promise<string> {
  const envSecret = process.env.SESSION_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) return envSecret;

  const g = globalThis as Record<string, unknown>;
  if (typeof g[GLOBAL_SESSION_SECRET] === "string") {
    return g[GLOBAL_SESSION_SECRET] as string;
  }

  await ensurePgSeeded();
  const existing = await db
    .select({ value: appKv.value })
    .from(appKv)
    .where(eq(appKv.key, "session_secret"))
    .limit(1);
  if (existing[0]?.value && existing[0].value.length >= 32) {
    g[GLOBAL_SESSION_SECRET] = existing[0].value;
    return existing[0].value;
  }

  const generated = crypto.randomBytes(32).toString("hex");
  await db.insert(appKv).values({ key: "session_secret", value: generated }).onConflictDoNothing();
  const stored = await db
    .select({ value: appKv.value })
    .from(appKv)
    .where(eq(appKv.key, "session_secret"))
    .limit(1);
  const resolved = stored[0]?.value ?? generated;
  g[GLOBAL_SESSION_SECRET] = resolved;
  return resolved;
}

async function signTokenParts(headerAndPayload: string): Promise<string> {
  const secret = await getPgSessionSecret();
  return crypto.createHmac("sha256", secret).update(headerAndPayload, "utf8").digest("base64url");
}

function mapUserRow(u: typeof users.$inferSelect): PgUserRow {
  const acct =
    u.accountStatus === "banned" || u.accountStatus === "suspended" ? u.accountStatus : "active";
  return {
    id: u.id,
    uid: u.uid ?? null,
    email: u.email,
    password_hash: u.passwordHash ?? null,
    display_name: u.displayName,
    email_verified: u.emailVerified,
    account_status: acct,
    suspended_until: u.suspendedUntil ?? null,
    ban_reason: u.banReason ?? null,
    chat_restricted: Boolean(u.chatRestricted),
    created_at: u.createdAt,
  };
}

async function resolveActiveUserRestriction(user: PgUserRow): Promise<string | null> {
  if (user.account_status === "banned") {
    return user.ban_reason
      ? `Your account is banned: ${user.ban_reason}`
      : "Your account has been permanently banned by an administrator.";
  }
  if (user.account_status === "suspended") {
    if (user.suspended_until) {
      const expiresMs = new Date(user.suspended_until).getTime();
      if (Number.isFinite(expiresMs) && expiresMs <= Date.now()) {
        await db
          .update(users)
          .set({ accountStatus: "active", suspendedUntil: null })
          .where(eq(users.id, user.id));
        user.account_status = "active";
        user.suspended_until = null;
        return null;
      }
    }
    return user.ban_reason
      ? `Your account is suspended: ${user.ban_reason}`
      : "Your account is temporarily suspended by an administrator.";
  }
  return null;
}

function publicUser(u: PgUserRow) {
  return {
    id: u.id,
    email: u.email,
    created_at: u.created_at,
    identities: [{ id: u.id }],
    user_metadata: {
      display_name: u.display_name,
      email_verified: u.email_verified,
      has_password: Boolean(u.password_hash),
      google_linked: Boolean(u.uid),
      account_status: u.account_status,
      suspended_until: u.suspended_until,
      ban_reason: u.ban_reason,
      chat_restricted: u.chat_restricted,
    },
  };
}

export async function pgFindUserByEmail(email: string): Promise<PgUserRow | null> {
  await ensurePgSeeded();
  const normalized = email.trim().toLowerCase();
  if (!normalized) return null;
  const rows = await db
    .select()
    .from(users)
    .where(sql`lower(${users.email}) = ${normalized}`)
    .limit(1);
  return rows[0] ? mapUserRow(rows[0]) : null;
}

export async function pgFindUserById(userId: string): Promise<PgUserRow | null> {
  await ensurePgSeeded();
  const rows = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  return rows[0] ? mapUserRow(rows[0]) : null;
}

export async function getPgUserRole(userId: string): Promise<AppRole> {
  const rows = await db
    .select({ role: userRoles.role })
    .from(userRoles)
    .where(eq(userRoles.userId, userId));
  const roles = rows.map((r) => r.role);
  if (roles.includes("admin")) return "admin";
  if (roles.includes("merchant")) return "merchant";
  return "customer";
}

async function issuePgToken(
  user: PgUserRow,
  ttlSeconds = 60 * 60 * 24 * 7,
  isRecovery = false,
): Promise<string> {
  const header = toBase64Url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const nowSec = Math.floor(Date.now() / 1000);
  const payload = toBase64Url(
    JSON.stringify({
      sub: user.id,
      email: user.email,
      iat: nowSec,
      exp: nowSec + ttlSeconds,
      jti: crypto.randomUUID(),
    }),
  );
  const body = `${header}.${payload}`;
  const sig = await signTokenParts(body);
  const token = `${body}.${sig}`;
  await db
    .insert(sessions)
    .values({
      tokenHash: sha256Hex(token),
      userId: user.id,
      expiresAt: Date.now() + ttlSeconds * 1000,
      isRecovery,
      createdAt: new Date().toISOString(),
    })
    .onConflictDoUpdate({
      target: sessions.tokenHash,
      set: {
        userId: user.id,
        expiresAt: Date.now() + ttlSeconds * 1000,
        isRecovery,
      },
    });
  return token;
}

export async function getPgSessionFromToken(
  token?: string | null,
): Promise<{ user: PgUserRow; isRecovery: boolean } | null> {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [header, payload, sig] = parts;
  if (!header || !payload || !sig) return null;
  const expectedSig = await signTokenParts(`${header}.${payload}`);
  const sigBuf = Buffer.from(sig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  await ensurePgSeeded();
  const tokenHash = sha256Hex(token);
  const rows = await db.select().from(sessions).where(eq(sessions.tokenHash, tokenHash)).limit(1);
  const entry = rows[0];
  if (!entry) return null;
  if (Date.now() >= entry.expiresAt) {
    await db.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
    return null;
  }
  const user = await pgFindUserById(entry.userId);
  if (!user) return null;
  const blocked = await resolveActiveUserRestriction(user);
  if (blocked) return null;
  return { user, isRecovery: Boolean(entry.isRecovery) };
}

export async function getPgUserFromToken(token?: string | null): Promise<PgUserRow | null> {
  const session = await getPgSessionFromToken(token);
  // Recovery sessions from a password-reset link may ONLY complete auth.updateUser.
  if (!session || session.isRecovery) return null;
  return session.user;
}

export async function pgRevokeUserSessions(userId: string, exceptToken?: string | null) {
  const exceptHash = exceptToken ? sha256Hex(exceptToken) : null;
  if (exceptHash) {
    await db
      .delete(sessions)
      .where(and(eq(sessions.userId, userId), sql`${sessions.tokenHash} <> ${exceptHash}`));
  } else {
    await db.delete(sessions).where(eq(sessions.userId, userId));
  }
}

export async function checkPgRateLimit(
  key: string,
  limit: number,
  windowMs: number,
): Promise<boolean> {
  await ensurePgSeeded();
  const now = Date.now();
  return db.transaction(async (tx) => {
    const existing = await tx.select().from(rateLimits).where(eq(rateLimits.key, key)).limit(1);
    const stamps = (existing[0]?.timestamps ?? []).filter((t) => now - t < windowMs);
    if (stamps.length >= limit) {
      await tx
        .insert(rateLimits)
        .values({ key, timestamps: stamps, updatedAt: now })
        .onConflictDoUpdate({
          target: rateLimits.key,
          set: { timestamps: stamps, updatedAt: now },
        });
      return true;
    }
    stamps.push(now);
    await tx
      .insert(rateLimits)
      .values({ key, timestamps: stamps, updatedAt: now })
      .onConflictDoUpdate({
        target: rateLimits.key,
        set: { timestamps: stamps, updatedAt: now },
      });
    return false;
  });
}

export async function pgCreateUser(params: {
  email: string;
  password: string;
  displayName?: string;
  role?: string;
  emailConfirm?: boolean;
}) {
  await ensurePgSeeded();
  const email = params.email.trim().toLowerCase();
  const existing = await pgFindUserByEmail(email);
  if (existing) {
    return {
      data: { user: null },
      error: { message: "User already registered" },
    };
  }
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const displayName = (params.displayName ?? "").trim() || email.split("@")[0] || "User";
  const assignedRole: AppRole = params.role === "merchant" ? "merchant" : "customer";
  const passwordHash = await hashPassword(params.password);
  const emailVerified = params.emailConfirm !== false;

  await db.transaction(async (tx) => {
    await tx.insert(users).values({
      id,
      email,
      passwordHash,
      displayName,
      emailVerified,
      createdAt: now,
    });
    await tx.insert(profiles).values({
      id,
      displayName,
      email,
      createdAt: now,
      preferences: {},
      preferredLanguage: null,
    });
    await tx.insert(userRoles).values({
      id: crypto.randomUUID(),
      userId: id,
      role: assignedRole,
    });

    if (assignedRole === "merchant") {
      const mid = "m-" + id.replaceAll("-", "");
      await tx.insert(merchants).values({
        id: mid,
        ownerUserId: id,
        ownerName: displayName,
        email,
        categories: [],
        status: "suspended",
        approved: false,
        reviewStatus: "pending",
        reviewedAt: null,
        reviewRound: 0,
        joinedAt: now,
      });
      await tx.insert(stores).values({
        merchantId: mid,
        name: `${displayName}'s Store`,
        description: "New Yosti Store merchant awaiting approval.",
        logo: "/images/yosti-store-logo.jpg",
        email,
        phone: "+251 911 000 000",
        city: "Addis Ababa",
        status: "suspended",
        isMain: false,
      });
    }
  });

  const createdRow: PgUserRow = {
    id,
    uid: null,
    email,
    password_hash: passwordHash,
    display_name: displayName,
    email_verified: emailVerified,
    account_status: "active",
    suspended_until: null,
    ban_reason: null,
    chat_restricted: false,
    created_at: now,
  };
  return { data: { user: publicUser(createdRow) }, error: null };
}

export async function pgSignInWithPassword(email: string, password: string) {
  await ensurePgSeeded();
  const user = await pgFindUserByEmail(email);
  const valid = await verifyPassword(password, user?.password_hash ?? null);
  if (!user || !valid) {
    return {
      data: { user: null, session: null },
      error: { message: "Invalid email or password." },
    };
  }
  const restriction = await resolveActiveUserRestriction(user);
  if (restriction) {
    return {
      data: { user: null, session: null },
      error: { message: restriction },
    };
  }
  const settings = await db.select().from(appSettings).where(eq(appSettings.id, true)).limit(1);
  if (settings[0]?.requireEmailConfirmation && !user.email_verified) {
    return {
      data: { user: null, session: null },
      error: { message: "Email not confirmed" },
    };
  }
  const accessToken = await issuePgToken(user);
  const pub = publicUser(user);
  return {
    data: {
      user: pub,
      session: { access_token: accessToken, token_type: "bearer", user: pub },
    },
    error: null,
  };
}

async function verifyGoogleFirebaseToken(
  idToken: string,
): Promise<
  | { ok: true; uid: string; email: string; displayName: string }
  | { ok: false; error: string; status: number }
> {
  if (!idToken || idToken.length > 10000) {
    return { ok: false, error: "Invalid authentication token.", status: 400 };
  }
  let decoded: Awaited<ReturnType<typeof adminAuth.verifyIdToken>>;
  try {
    // Verify signature/audience/issuer/expiry via Google's public certs (checkRevoked=true requires
    // cross-project Identity Toolkit IAM credentials that are absent in this runtime).
    decoded = await adminAuth.verifyIdToken(idToken, false);
  } catch (err) {
    console.error("[firebase-auth] verifyIdToken failed", err);
    return { ok: false, error: "Invalid or expired Google sign-in token.", status: 401 };
  }

  const provider = decoded.firebase?.sign_in_provider;
  if (provider && provider !== "google.com") {
    return { ok: false, error: "Please sign in with Google.", status: 403 };
  }

  const email = decoded.email?.trim().toLowerCase();
  if (!email || decoded.email_verified !== true) {
    return {
      ok: false,
      error: "A verified Google email address is required to sign in.",
      status: 403,
    };
  }

  const displayName =
    (typeof decoded.name === "string" ? decoded.name.trim() : "") || email.split("@")[0] || "User";
  return { ok: true, uid: decoded.uid, email, displayName };
}

export async function pgSignInWithFirebaseIdToken(idToken: string): Promise<
  | {
      ok: true;
      user: ReturnType<typeof publicUser>;
      accessToken: string;
    }
  | { ok: false; error: string; status: number; code?: string }
> {
  await ensurePgSeeded();
  const verified = await verifyGoogleFirebaseToken(idToken);
  if (!verified.ok) return verified;

  const { uid, email, displayName } = verified;

  const outcome = await db.transaction(async (tx) => {
    const byUid = await tx.select().from(users).where(eq(users.uid, uid)).limit(1);
    if (byUid[0]) {
      if (!byUid[0].emailVerified) {
        await tx.update(users).set({ emailVerified: true }).where(eq(users.id, byUid[0].id));
      }
      return { kind: "signed_in" as const, user: mapUserRow({ ...byUid[0], emailVerified: true }) };
    }

    const byEmail = await tx
      .select()
      .from(users)
      .where(sql`lower(${users.email}) = ${email}`)
      .limit(1);
    if (byEmail[0]) {
      // Never silently link an unlinked email/password account solely on matching email.
      return { kind: "link_required" as const, hasPassword: Boolean(byEmail[0].passwordHash) };
    }

    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const inserted = {
      id,
      uid,
      email,
      passwordHash: null,
      displayName,
      emailVerified: true,
      createdAt: now,
    };
    await tx.insert(users).values(inserted);
    await tx.insert(profiles).values({
      id,
      displayName,
      email,
      createdAt: now,
      preferences: {},
      preferredLanguage: null,
    });
    await tx.insert(userRoles).values({
      id: crypto.randomUUID(),
      userId: id,
      role: "customer",
    });
    return { kind: "signed_in" as const, user: mapUserRow(inserted) };
  });

  if (outcome.kind === "link_required") {
    return {
      ok: false,
      status: 409,
      code: "ACCOUNT_LINK_REQUIRED",
      error: outcome.hasPassword
        ? "An account with this email already exists. Log in with your password first, or confirm your existing password to link Google Sign-In."
        : "This email is already linked to a different Google account.",
    };
  }

  const restriction = await resolveActiveUserRestriction(outcome.user);
  if (restriction) {
    return { ok: false, status: 403, error: restriction };
  }

  const accessToken = await issuePgToken(outcome.user);
  return { ok: true, user: publicUser(outcome.user), accessToken };
}

export async function pgLinkGoogleToAuthenticatedUser(params: {
  actorUserId: string;
  idToken: string;
  currentPassword?: string;
}): Promise<
  { ok: true; user: ReturnType<typeof publicUser> } | { ok: false; error: string; status: number }
> {
  await ensurePgSeeded();
  const actor = await pgFindUserById(params.actorUserId);
  if (!actor) {
    return { ok: false, error: "Account not found.", status: 404 };
  }
  if (actor.password_hash) {
    if (!params.currentPassword) {
      return {
        ok: false,
        error: "Enter your current password to link Google Sign-In.",
        status: 401,
      };
    }
    const valid = await verifyPassword(params.currentPassword, actor.password_hash);
    if (!valid) {
      return { ok: false, error: "Your current password is incorrect.", status: 401 };
    }
  }

  const verified = await verifyGoogleFirebaseToken(params.idToken);
  if (!verified.ok) return verified;

  if (verified.email !== actor.email.trim().toLowerCase()) {
    return {
      ok: false,
      error: "Please select the Google account matching your Yosti Store email address.",
      status: 403,
    };
  }

  const outcome = await db.transaction(async (tx) => {
    const currentRows = await tx.select().from(users).where(eq(users.id, actor.id)).limit(1);
    const current = currentRows[0];
    if (!current) return { ok: false as const, error: "Account not found.", status: 404 };
    if (current.uid && current.uid !== verified.uid) {
      return {
        ok: false as const,
        error: "Another Google account is already linked to this profile.",
        status: 409,
      };
    }

    const other = await tx
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.uid, verified.uid), ne(users.id, actor.id)))
      .limit(1);
    if (other[0]) {
      return {
        ok: false as const,
        error: "This Google account is already linked to another Yosti Store account.",
        status: 409,
      };
    }

    const [saved] = await tx
      .update(users)
      .set({ uid: verified.uid, emailVerified: true })
      .where(eq(users.id, actor.id))
      .returning();
    return { ok: true as const, user: mapUserRow(saved!) };
  });

  if (!outcome.ok) return outcome;
  return { ok: true, user: publicUser(outcome.user) };
}

export async function pgLinkGoogleWithPasswordLogin(params: {
  email: string;
  password: string;
  idToken: string;
}): Promise<
  | { ok: true; user: ReturnType<typeof publicUser>; accessToken: string }
  | { ok: false; error: string; status: number }
> {
  await ensurePgSeeded();
  const user = await pgFindUserByEmail(params.email);
  const valid = await verifyPassword(params.password, user?.password_hash ?? null);
  if (!user || !valid) {
    return { ok: false, error: "Invalid email or password.", status: 401 };
  }

  const settings = await db.select().from(appSettings).where(eq(appSettings.id, true)).limit(1);
  if (settings[0]?.requireEmailConfirmation && !user.email_verified) {
    return {
      ok: false,
      error: "Please confirm your email first — open the link we sent to your inbox.",
      status: 403,
    };
  }

  const verified = await verifyGoogleFirebaseToken(params.idToken);
  if (!verified.ok) return verified;

  if (verified.email !== user.email.trim().toLowerCase()) {
    return {
      ok: false,
      error: "The Google account email must match your Yosti Store account email.",
      status: 403,
    };
  }

  const linked = await pgLinkGoogleToAuthenticatedUser({
    actorUserId: user.id,
    idToken: params.idToken,
    currentPassword: params.password,
  });
  if (!linked.ok) return linked;

  const refreshed = (await pgFindUserById(user.id)) ?? { ...user, uid: verified.uid };
  const accessToken = await issuePgToken(refreshed);
  return { ok: true, user: publicUser(refreshed), accessToken };
}

export async function pgUnlinkGoogleFromUser(params: {
  actorUserId: string;
  currentPassword: string;
}): Promise<
  { ok: true; user: ReturnType<typeof publicUser> } | { ok: false; error: string; status: number }
> {
  await ensurePgSeeded();
  const actor = await pgFindUserById(params.actorUserId);
  if (!actor) return { ok: false, error: "Account not found.", status: 404 };
  if (!actor.password_hash) {
    return {
      ok: false,
      error: "Set a password before unlinking Google so you keep access to your account.",
      status: 400,
    };
  }
  const valid = await verifyPassword(params.currentPassword, actor.password_hash);
  if (!valid) {
    return { ok: false, error: "Your current password is incorrect.", status: 401 };
  }
  const [saved] = await db
    .update(users)
    .set({ uid: null })
    .where(eq(users.id, actor.id))
    .returning();
  return { ok: true, user: publicUser(mapUserRow(saved!)) };
}

export async function pgSetInitialPasswordForUser(params: {
  actorUserId: string;
  newPassword: string;
}): Promise<
  { ok: true; user: ReturnType<typeof publicUser> } | { ok: false; error: string; status: number }
> {
  await ensurePgSeeded();
  const actor = await pgFindUserById(params.actorUserId);
  if (!actor) return { ok: false, error: "Account not found.", status: 404 };
  if (actor.password_hash !== null) {
    return {
      ok: false,
      error: "A password is already set on this account. Use Change Password instead.",
      status: 409,
    };
  }
  const parsed = passwordSchema.safeParse(params.newPassword);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Choose a stronger password.",
      status: 400,
    };
  }
  const nextHash = await hashPassword(parsed.data);
  const updated = await db
    .update(users)
    .set({ passwordHash: nextHash })
    .where(and(eq(users.id, actor.id), isNull(users.passwordHash)))
    .returning();
  if (!updated[0]) {
    return {
      ok: false,
      error: "A password is already set on this account. Use Change Password instead.",
      status: 409,
    };
  }
  void sendPasswordChangedEmail({ email: actor.email }).catch(() => undefined);
  return { ok: true, user: publicUser(mapUserRow(updated[0])) };
}

export async function pgCreateEmailVerificationToken(userId: string): Promise<string> {
  await ensurePgSeeded();
  const rawToken = crypto.randomBytes(32).toString("hex");
  const tokenHash = `verify:${sha256Hex(rawToken)}`;
  await db.transaction(async (tx) => {
    await tx
      .update(resetTokens)
      .set({ used: true })
      .where(
        and(
          eq(resetTokens.userId, userId),
          eq(resetTokens.used, false),
          like(resetTokens.tokenHash, "verify:%"),
        ),
      );
    await tx.insert(resetTokens).values({
      tokenHash,
      userId,
      expiresAt: Date.now() + 24 * 60 * 60 * 1000,
      used: false,
      createdAt: new Date().toISOString(),
    });
  });
  return rawToken;
}

export async function pgVerifyEmailToken(rawToken: string) {
  await ensurePgSeeded();
  const trimmed = rawToken.trim();
  if (!trimmed || trimmed.length < 32) {
    return {
      ok: false as const,
      error: "Invalid or expired verification link.",
    };
  }
  const tokenHash = `verify:${sha256Hex(trimmed)}`;
  const userId = await db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(resetTokens)
      .where(eq(resetTokens.tokenHash, tokenHash))
      .limit(1);
    const row = rows[0];
    if (!row || row.used || Date.now() >= row.expiresAt) return null;
    const updated = await tx
      .update(resetTokens)
      .set({ used: true })
      .where(and(eq(resetTokens.tokenHash, tokenHash), eq(resetTokens.used, false)))
      .returning({ userId: resetTokens.userId });
    if (!updated[0]) return null;
    await tx.update(users).set({ emailVerified: true }).where(eq(users.id, updated[0].userId));
    return updated[0].userId;
  });

  if (!userId) {
    return {
      ok: false as const,
      error: "Invalid or expired verification link.",
    };
  }
  const user = await pgFindUserById(userId);
  if (!user) return { ok: false as const, error: "Account not found." };
  const accessToken = await issuePgToken(user);
  return {
    ok: true as const,
    user: publicUser(user),
    accessToken,
  };
}

export async function pgCreatePasswordResetTokenForEmail(
  email: string,
): Promise<{ rawToken: string | null }> {
  await ensurePgSeeded();
  const user = await pgFindUserByEmail(email);
  if (!user) return { rawToken: null };
  const rawToken = crypto.randomBytes(32).toString("hex");
  const tokenHash = sha256Hex(rawToken);
  await db.transaction(async (tx) => {
    await tx
      .update(resetTokens)
      .set({ used: true })
      .where(
        and(
          eq(resetTokens.userId, user.id),
          eq(resetTokens.used, false),
          sql`${resetTokens.tokenHash} NOT LIKE 'verify:%'`,
        ),
      );
    await tx.insert(resetTokens).values({
      tokenHash,
      userId: user.id,
      expiresAt: Date.now() + 15 * 60 * 1000,
      used: false,
      createdAt: new Date().toISOString(),
    });
  });
  return { rawToken };
}

export async function pgVerifyPasswordResetToken(rawToken: string) {
  await ensurePgSeeded();
  const trimmed = rawToken.trim();
  if (!trimmed || trimmed.length < 32) {
    return {
      data: { user: null, session: null },
      error: { message: "Invalid or expired reset link." },
    };
  }
  const tokenHash = sha256Hex(trimmed);
  const consumedUserId = await db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(resetTokens)
      .where(eq(resetTokens.tokenHash, tokenHash))
      .limit(1);
    const row = rows[0];
    if (!row || row.used || Date.now() >= row.expiresAt) return null;
    const updated = await tx
      .update(resetTokens)
      .set({ used: true })
      .where(and(eq(resetTokens.tokenHash, tokenHash), eq(resetTokens.used, false)))
      .returning({ userId: resetTokens.userId });
    return updated[0]?.userId ?? null;
  });

  if (!consumedUserId) {
    return {
      data: { user: null, session: null },
      error: { message: "Invalid or expired reset link." },
    };
  }
  const user = await pgFindUserById(consumedUserId);
  if (!user) {
    return {
      data: { user: null, session: null },
      error: { message: "Account not found." },
    };
  }
  const accessToken = await issuePgToken(user, 15 * 60, true);
  const pub = publicUser(user);
  return {
    data: {
      user: pub,
      session: { access_token: accessToken, token_type: "bearer", user: pub },
    },
    error: null,
  };
}

export async function pgResolveExistingOwnerUserId(
  target: "admin" | "merchant",
): Promise<string | null> {
  await ensurePgSeeded();
  if (target === "admin") {
    const roleRow = await db
      .select({ userId: userRoles.userId })
      .from(userRoles)
      .where(eq(userRoles.role, "admin"))
      .limit(1);
    if (roleRow[0]?.userId) return roleRow[0].userId;
    return (await pgFindUserById(ADMIN_USER_ID))?.id ?? null;
  }

  const mainStore = await db
    .select({ merchantId: stores.merchantId })
    .from(stores)
    .where(eq(stores.isMain, true))
    .limit(1);
  if (mainStore[0]?.merchantId) {
    const m = await db
      .select({ ownerUserId: merchants.ownerUserId })
      .from(merchants)
      .where(eq(merchants.id, mainStore[0].merchantId))
      .limit(1);
    if (m[0]?.ownerUserId) return m[0].ownerUserId;
  }
  const roleRow = await db
    .select({ userId: userRoles.userId })
    .from(userRoles)
    .where(eq(userRoles.role, "merchant"))
    .limit(1);
  if (roleRow[0]?.userId) return roleRow[0].userId;
  return (await pgFindUserById(MERCHANT_USER_ID))?.id ?? null;
}

export async function pgGetAdminRecoveryStatus() {
  await ensurePgSeeded();
  const adminId = await pgResolveExistingOwnerUserId("admin");
  const merchantId = await pgResolveExistingOwnerUserId("merchant");
  const admin = adminId ? await pgFindUserById(adminId) : null;
  const merchant = merchantId ? await pgFindUserById(merchantId) : null;
  const hasRecoverySecret = Boolean(process.env.ADMIN_RECOVERY_SECRET?.trim());
  const canClaimAdmin = Boolean(admin && admin.password_hash === null && !hasRecoverySecret);
  return {
    canClaimAdmin,
    hasRecoverySecret,
    adminEmail: admin?.email ?? ADMIN_ACCOUNT_EMAIL,
    merchantEmail: merchant?.email ?? MERCHANT_ACCOUNT_EMAIL,
  };
}

export async function pgUpdateUserCredentialsById(
  userId: string,
  opts: { email?: string; password?: string },
): Promise<{ ok: true } | { ok: false; error: string }> {
  await ensurePgSeeded();
  const dbUser = await pgFindUserById(userId);
  if (!dbUser) return { ok: false, error: "User not found." };

  let changed = false;
  if (opts.email !== undefined) {
    const nextEmail = opts.email.trim().toLowerCase();
    if (!nextEmail) return { ok: false, error: "Enter a valid email address." };
    const existingWithEmail = await pgFindUserByEmail(nextEmail);
    if (existingWithEmail && existingWithEmail.id !== userId) {
      return { ok: false, error: "That email address is already registered to another account." };
    }
    const prevEmail = dbUser.email.toLowerCase();
    if (nextEmail !== prevEmail) {
      await db.transaction(async (tx) => {
        await tx.update(users).set({ email: nextEmail }).where(eq(users.id, userId));
        await tx.update(profiles).set({ email: nextEmail }).where(eq(profiles.id, userId));
        await tx
          .update(merchants)
          .set({ email: nextEmail })
          .where(eq(merchants.ownerUserId, userId));
        const ownedMerchants = await tx
          .select({ id: merchants.id })
          .from(merchants)
          .where(eq(merchants.ownerUserId, userId));
        for (const om of ownedMerchants) {
          await tx
            .update(stores)
            .set({ email: nextEmail })
            .where(and(eq(stores.merchantId, om.id), sql`lower(${stores.email}) = ${prevEmail}`));
        }
      });
      changed = true;
    }
  }

  if (opts.password !== undefined) {
    const nextHash = await hashPassword(opts.password);
    await db.update(users).set({ passwordHash: nextHash }).where(eq(users.id, userId));
    changed = true;
  }

  if (changed) {
    await pgRevokeUserSessions(userId);
  }
  return { ok: true };
}

export async function pgSubscribeNewsletter(
  emailInput: string,
): Promise<{ ok: true; alreadySubscribed: boolean } | { ok: false; error: string }> {
  await ensurePgSeeded();
  const email = emailInput.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, error: "Please enter a valid email address." };
  }
  const existing = await db
    .select({ email: newsletterSubscribers.email })
    .from(newsletterSubscribers)
    .where(eq(newsletterSubscribers.email, email))
    .limit(1);
  if (existing[0]) {
    return { ok: true, alreadySubscribed: true };
  }
  await db
    .insert(newsletterSubscribers)
    .values({ email, subscribedAt: new Date().toISOString() })
    .onConflictDoNothing();
  return { ok: true, alreadySubscribed: false };
}

function validateImagePayload(
  dataUrl: string,
): { mime: string; byteLength: number } | { error: string } {
  const match = /^data:(image\/(?:jpeg|jpg|png|gif|webp));base64,([A-Za-z0-9+/=]+)$/i.exec(
    dataUrl.trim(),
  );
  if (!match) {
    return { error: "Only JPEG, PNG, GIF, and WebP image files are allowed." };
  }
  const declaredMime =
    match[1]!.toLowerCase() === "image/jpg" ? "image/jpeg" : match[1]!.toLowerCase();
  const b64 = match[2]!;
  const buf = Buffer.from(b64, "base64");
  if (buf.length === 0 || buf.length > 5 * 1024 * 1024) {
    return { error: "Image must be between 1 byte and 5 MB." };
  }

  const isJpeg = buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const isPng =
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a;
  const isGif =
    buf.length >= 6 &&
    (buf.subarray(0, 6).toString("ascii") === "GIF87a" ||
      buf.subarray(0, 6).toString("ascii") === "GIF89a");
  const isWebp =
    buf.length >= 12 &&
    buf.subarray(0, 4).toString("ascii") === "RIFF" &&
    buf.subarray(8, 12).toString("ascii") === "WEBP";

  if (
    (declaredMime === "image/jpeg" && !isJpeg) ||
    (declaredMime === "image/png" && !isPng) ||
    (declaredMime === "image/gif" && !isGif) ||
    (declaredMime === "image/webp" && !isWebp)
  ) {
    return { error: "Uploaded file contents do not match a valid image signature." };
  }
  return { mime: declaredMime, byteLength: buf.length };
}

function applyFilters<T extends Record<string, unknown>>(
  rows: T[],
  filters: MockFilter[] = [],
): T[] {
  if (!Array.isArray(filters) || filters.length === 0) return rows;
  return rows.filter((row) =>
    filters.every((f) => {
      const val = row[f.column];
      if (f.op === "eq") return val === f.value;
      if (f.op === "gte") return String(val ?? "") >= String(f.value ?? "");
      if (f.op === "in") return Array.isArray(f.value) && f.value.includes(val);
      return true;
    }),
  );
}

function pickColumns<T extends Record<string, unknown>>(
  row: T,
  selectCols?: string,
): Record<string, unknown> {
  if (!selectCols || selectCols === "*") return { ...row };
  const cols = selectCols
    .split(",")
    .map((c) => c.trim())
    .filter((c) => c && !c.includes("("));
  if (cols.includes("*")) return { ...row };
  const out: Record<string, unknown> = {};
  for (const col of cols) {
    if (col in row) out[col] = row[col];
  }
  return out;
}

function toProductSnake(
  p: typeof products.$inferSelect,
  stats?: { unitsSold: number; unitsDelivered: number },
) {
  return {
    id: p.id,
    name: p.name,
    description: p.description,
    price: Number(p.price),
    original_price: p.originalPrice == null ? null : Number(p.originalPrice),
    category: p.category,
    image: p.image,
    images: p.images,
    rating: Number(p.rating),
    review_count: p.reviewCount,
    units_sold: stats?.unitsSold ?? 0,
    units_delivered: stats?.unitsDelivered ?? 0,
    stock: p.stock,
    sku: p.sku,
    merchant_id: p.merchantId,
    featured: p.featured,
    tags: p.tags,
    created_at: p.createdAt,
    status: p.status,
    approval_status: p.approvalStatus,
    approval_note: p.approvalNote ?? null,
    submitted_at: p.submittedAt ?? null,
    reviewed_at: p.reviewedAt ?? null,
    reviewed_by: p.reviewedBy ?? null,
    source: p.source,
  };
}

async function computeProductSalesStatsMap(): Promise<
  Map<string, { unitsSold: number; unitsDelivered: number }>
> {
  const rows = await db
    .select({
      productId: orderItems.productId,
      itemStatus: orderItems.status,
      quantity: orderItems.quantity,
      orderStatus: orders.status,
    })
    .from(orderItems)
    .innerJoin(orders, eq(orderItems.orderId, orders.id));
  const map = new Map<string, { unitsSold: number; unitsDelivered: number }>();
  for (const r of rows) {
    if (r.orderStatus === "cancelled") continue;
    if (r.itemStatus === "pending" || r.itemStatus === "rejected" || r.itemStatus === "cancelled") {
      continue;
    }
    const cur = map.get(r.productId) ?? { unitsSold: 0, unitsDelivered: 0 };
    cur.unitsSold += Number(r.quantity ?? 0);
    if (r.itemStatus === "delivered") {
      cur.unitsDelivered += Number(r.quantity ?? 0);
    }
    map.set(r.productId, cur);
  }
  return map;
}

export async function createInAppNotificationPg(params: {
  userId: string;
  type: string;
  title: string;
  body: string;
  link?: string;
  metadata?: Record<string, unknown>;
  dedupeKey?: string;
}) {
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const row = {
    id,
    userId: params.userId,
    type: params.type,
    title: params.title,
    body: params.body,
    link: params.link ?? "",
    metadata: params.metadata ?? {},
    dedupeKey: params.dedupeKey ?? null,
    isRead: false,
    isDismissed: false,
    createdAt: now,
    readAt: null,
  };
  try {
    if (params.dedupeKey) {
      const inserted = await db.insert(notifications).values(row).onConflictDoNothing().returning();
      if (!inserted[0]) return null;
      publishToUsers([params.userId], "notification:new", inserted[0]);
      return inserted[0];
    }
    const [inserted] = await db.insert(notifications).values(row).returning();
    if (inserted) {
      publishToUsers([params.userId], "notification:new", inserted);
    }
    return inserted ?? null;
  } catch {
    return null;
  }
}

async function notifyAdminsOfProductSubmissionPg(params: {
  productId: string;
  productName: string;
  merchantName: string;
  submittedAt: string;
}) {
  const adminRoleRows = await db
    .select({ userId: userRoles.userId })
    .from(userRoles)
    .where(eq(userRoles.role, "admin"));
  const adminIds = Array.from(new Set(adminRoleRows.map((r) => r.userId)));
  if (adminIds.length === 0) return;
  const adminUsers = await db.select().from(users);
  const adminUserMap = new Map(adminUsers.map((u) => [u.id, u]));

  for (const aid of adminIds) {
    await createInAppNotificationPg({
      userId: aid,
      type: "product_submission",
      title: "Product pending approval",
      body: `${params.merchantName} submitted "${params.productName}" for review.`,
      link: "/admin/products",
      metadata: {
        productId: params.productId,
        merchantName: params.merchantName,
        submittedAt: params.submittedAt,
      },
      dedupeKey: `prod-sub:${params.productId}:${aid}:${params.submittedAt}`,
    });
    const adminUser = adminUserMap.get(aid);
    if (adminUser?.email) {
      void sendAdminProductSubmissionEmail({
        recipient: adminUser.email,
        merchantName: params.merchantName,
        productName: params.productName,
        productId: params.productId,
        submittedAt: params.submittedAt,
      }).catch(() => undefined);
    }
  }
  publishToRoles(["admin"], "product:updated", {
    productId: params.productId,
    approvalStatus: "pending",
  });
}

function toMerchantSnake(m: typeof merchants.$inferSelect) {
  return {
    id: m.id,
    owner_user_id: m.ownerUserId,
    owner_name: m.ownerName,
    email: m.email,
    categories: m.categories,
    status: m.status,
    approved: m.approved,
    review_status: m.reviewStatus,
    reviewed_at: m.reviewedAt,
    review_round: m.reviewRound,
    joined_at: m.joinedAt,
  };
}

function toStoreSnake(s: typeof stores.$inferSelect) {
  return {
    merchant_id: s.merchantId,
    name: s.name,
    description: s.description,
    logo: s.logo,
    email: s.email,
    phone: s.phone,
    city: s.city,
    status: s.status,
    is_main: s.isMain,
  };
}

async function validateProductFieldsPg(
  candidate: {
    name: string;
    description: string;
    price: number;
    original_price: number | null;
    category: string;
    stock: number;
    sku: string;
    image: string;
    status: string;
  },
  merchant: typeof merchants.$inferSelect | undefined,
  enforceMerchantCategory: boolean,
): Promise<string | null> {
  if (candidate.name.trim().length < 3) return "Name must be at least 3 characters.";
  if (candidate.description.trim().length < 10)
    return "Description must be at least 10 characters.";
  if (!Number.isFinite(candidate.price) || candidate.price <= 0)
    return "Enter a price greater than 0.";
  if (
    candidate.original_price !== null &&
    (!Number.isFinite(candidate.original_price) || candidate.original_price <= candidate.price)
  ) {
    return "Original price must be higher than the price.";
  }

  const validCats = await db
    .select({ id: categories.id })
    .from(categories)
    .where(eq(categories.id, candidate.category))
    .limit(1);
  if (!validCats[0]) return "Choose a valid category.";

  if (
    enforceMerchantCategory &&
    merchant &&
    merchant.categories.length > 0 &&
    !merchant.categories.includes(candidate.category)
  ) {
    return "Your store is not allowed to sell in this category.";
  }
  if (!Number.isInteger(candidate.stock) || candidate.stock < 0)
    return "Stock must be a whole number >= 0.";
  if (!/^[A-Z0-9-]{4,20}$/i.test(candidate.sku.trim()))
    return "SKU: 4-20 letters, numbers or dashes.";
  const img = candidate.image.trim();
  if (!img || /^(javascript|vbscript|data:text\/html):/i.test(img))
    return "Add a valid product image.";
  if (candidate.status !== "active" && candidate.status !== "draft")
    return "Invalid product status.";
  return null;
}

export async function executePgQuery(
  payload: MockQueryPayload,
  actorUserId: string | null,
  bypassRls = false,
): Promise<{ data: unknown; error: { message: string } | null; count?: number | null }> {
  await ensurePgSeeded();
  const isAdmin =
    bypassRls || (actorUserId ? (await getPgUserRole(actorUserId)) === "admin" : false);
  const ownedMerchantRows = actorUserId
    ? await db.select().from(merchants).where(eq(merchants.ownerUserId, actorUserId))
    : [];
  const myMerchantIds = new Set(ownedMerchantRows.map((m) => m.id));

  const finalize = (rows: Record<string, unknown>[], totalCount?: number) => {
    const countVal = payload.count === "exact" ? (totalCount ?? rows.length) : undefined;
    if (payload.head) {
      return { data: null, error: null, count: countVal ?? 0 };
    }
    if (payload.singleMode === "single") {
      if (rows.length === 0) {
        return {
          data: null,
          error: { message: "JSON object requested, multiple (or no) rows returned" },
          count: countVal,
        };
      }
      return { data: rows[0], error: null, count: countVal };
    }
    if (payload.singleMode === "maybeSingle") {
      return { data: rows[0] ?? null, error: null, count: countVal };
    }
    return { data: rows, error: null, count: countVal };
  };

  if (payload.action === "select") {
    let source: Record<string, unknown>[] = [];
    switch (payload.table) {
      case "products": {
        const [rows, statsMap] = await Promise.all([
          db.select().from(products),
          computeProductSalesStatsMap(),
        ]);
        source = rows
          .filter(
            (p) =>
              isAdmin ||
              myMerchantIds.has(p.merchantId) ||
              (p.status === "active" && p.approvalStatus === "approved"),
          )
          .map((p) => toProductSnake(p, statsMap.get(p.id)) as unknown as Record<string, unknown>);
        break;
      }
      case "categories": {
        const rows = await db.select().from(categories).orderBy(asc(categories.sortOrder));
        source = rows
          .filter((c) => isAdmin || c.active)
          .map((c) => ({
            id: c.id,
            name: c.name,
            description: c.description,
            image: c.image,
            sort_order: c.sortOrder,
            active: c.active,
            created_at: c.createdAt,
          }));
        break;
      }
      case "product_reviews": {
        const rows = await db.select().from(productReviews).orderBy(desc(productReviews.createdAt));
        source = rows
          .filter((r) => isAdmin || !r.isHidden)
          .map((r) => ({
            id: r.id,
            product_id: r.productId,
            order_item_id: r.orderItemId ?? null,
            user_id: r.userId,
            author_name: r.authorName,
            rating: r.rating,
            comment: r.comment,
            is_hidden: r.isHidden,
            moderation_reason: isAdmin ? (r.moderationReason ?? null) : null,
            created_at: r.createdAt,
          }));
        break;
      }
      case "merchants": {
        const rows = await db.select().from(merchants);
        source = rows.map((m) => {
          const clone = toMerchantSnake(m) as Record<string, unknown>;
          if (!isAdmin && !bypassRls && (!actorUserId || m.ownerUserId !== actorUserId)) {
            delete clone.email;
          }
          return clone;
        });
        break;
      }
      case "stores": {
        const rows = await db.select().from(stores);
        source = rows.map((s) => toStoreSnake(s) as unknown as Record<string, unknown>);
        break;
      }
      case "profiles": {
        if (!actorUserId && !bypassRls) return finalize([]);
        const rows = isAdmin
          ? await db.select().from(profiles)
          : await db.select().from(profiles).where(eq(profiles.id, actorUserId!));
        source = rows.map((p) => ({
          id: p.id,
          display_name: p.displayName,
          email: p.email,
          created_at: p.createdAt,
          preferences: p.preferences,
          preferred_language: p.preferredLanguage,
        }));
        break;
      }
      case "user_roles": {
        if (!actorUserId && !bypassRls) return finalize([]);
        const rows = isAdmin
          ? await db.select().from(userRoles)
          : await db.select().from(userRoles).where(eq(userRoles.userId, actorUserId!));
        source = rows.map((r) => ({ id: r.id, user_id: r.userId, role: r.role }));
        break;
      }
      case "orders": {
        if (!actorUserId && !bypassRls) return finalize([]);
        const allOrders = await db.select().from(orders);
        const allItems = await db.select().from(orderItems);
        const visible = allOrders.filter((o) => {
          if (isAdmin || o.userId === actorUserId) return true;
          return allItems.some((i) => i.orderId === o.id && myMerchantIds.has(i.merchantId));
        });
        source = visible.map((o) => {
          const row: Record<string, unknown> = {
            id: o.id,
            user_id: o.userId ?? "",
            customer: o.customer,
            subtotal: Number(o.subtotal),
            shipping: Number(o.shipping),
            total: Number(o.total),
            status: o.status,
            created_at: o.createdAt,
            updated_at: o.updatedAt,
          };
          if (payload.selectCols?.includes("order_items")) {
            row.order_items = allItems
              .filter(
                (i) =>
                  i.orderId === o.id &&
                  (isAdmin || o.userId === actorUserId || myMerchantIds.has(i.merchantId)),
              )
              .map((i) => ({
                id: i.id,
                order_id: i.orderId,
                product_id: i.productId,
                name: i.name,
                image: i.image,
                price: Number(i.price),
                quantity: i.quantity,
                merchant_id: i.merchantId,
                merchant_name: i.merchantName,
                status: i.status,
                updated_at: i.updatedAt,
              }));
          }
          return row;
        });
        break;
      }
      case "order_items": {
        if (!actorUserId && !bypassRls) return finalize([]);
        const allOrders = await db.select({ id: orders.id, userId: orders.userId }).from(orders);
        const orderOwner = new Map(allOrders.map((o) => [o.id, o.userId]));
        const items = await db.select().from(orderItems);
        source = items
          .filter(
            (i) =>
              isAdmin ||
              myMerchantIds.has(i.merchantId) ||
              orderOwner.get(i.orderId) === actorUserId,
          )
          .map((i) => ({
            id: i.id,
            order_id: i.orderId,
            product_id: i.productId,
            name: i.name,
            image: i.image,
            price: Number(i.price),
            quantity: i.quantity,
            merchant_id: i.merchantId,
            merchant_name: i.merchantName,
            status: i.status,
            updated_at: i.updatedAt,
          }));
        break;
      }
      case "order_events": {
        if (!actorUserId && !bypassRls) return finalize([]);
        const [allOrders, allItems, allEvents] = await Promise.all([
          db.select({ id: orders.id, userId: orders.userId }).from(orders),
          db
            .select({
              id: orderItems.id,
              orderId: orderItems.orderId,
              merchantId: orderItems.merchantId,
            })
            .from(orderItems),
          db.select().from(orderEvents),
        ]);
        const orderOwner = new Map(allOrders.map((o) => [o.id, o.userId]));
        const itemMap = new Map(allItems.map((i) => [i.id, i]));
        source = allEvents
          .filter((ev) => {
            if (isAdmin) return true;
            if (orderOwner.get(ev.orderId) === actorUserId) return true;
            const involvesMerchant = allItems.some(
              (i) => i.orderId === ev.orderId && myMerchantIds.has(i.merchantId),
            );
            if (!involvesMerchant) return false;
            if (!ev.orderItemId) return true;
            const item = itemMap.get(ev.orderItemId);
            return Boolean(item && myMerchantIds.has(item.merchantId));
          })
          .map((ev) => ({
            id: ev.id,
            order_id: ev.orderId,
            order_item_id: ev.orderItemId,
            status: ev.status,
            changed_by: ev.changedBy,
            created_at: ev.createdAt,
          }));
        break;
      }
      case "wishlists": {
        if (!actorUserId && !bypassRls) return finalize([]);
        const rows = isAdmin
          ? await db.select().from(wishlists)
          : await db.select().from(wishlists).where(eq(wishlists.userId, actorUserId!));
        source = rows.map((w) => ({
          user_id: w.userId,
          product_id: w.productId,
          added_at: w.addedAt,
        }));
        break;
      }
      case "app_settings": {
        if (!isAdmin) return finalize([]);
        const rows = await db.select().from(appSettings);
        source = rows.map((s) => ({
          id: s.id,
          require_email_confirmation: s.requireEmailConfirmation,
          updated_at: s.updatedAt,
          updated_by: s.updatedBy,
        }));
        break;
      }
      case "merchant_notifications": {
        if (!isAdmin) return finalize([]);
        const rows = await db.select().from(merchantNotifications);
        source = rows.map((n) => ({
          id: n.id,
          merchant_id: n.merchantId,
          kind: n.kind,
          review_round: n.reviewRound,
          recipient: n.recipient,
          status: n.status,
          error: n.error,
          created_at: n.createdAt,
          updated_at: n.updatedAt,
        }));
        break;
      }
      case "email_events": {
        if (!isAdmin) return finalize([]);
        const rows = await db
          .select()
          .from(emailEvents)
          .orderBy(desc(emailEvents.createdAt))
          .limit(50);
        source = rows.map((e) => ({
          id: e.id,
          event_type: e.eventType,
          recipient: e.recipient,
          subject: e.subject,
          status: e.status,
          provider: e.provider,
          provider_message_id: e.providerMessageId,
          error: e.error,
          created_at: e.createdAt,
          updated_at: e.updatedAt,
        }));
        break;
      }
      default:
        source = [];
    }

    let matched = applyFilters(source, payload.filters);
    if (payload.order) {
      const { column, ascending } = payload.order;
      matched = [...matched].sort((a, b) => {
        const av = String(a[column] ?? "");
        const bv = String(b[column] ?? "");
        return ascending ? av.localeCompare(bv) : bv.localeCompare(av);
      });
    }
    const totalCount = matched.length;
    if (typeof payload.limitCount === "number") {
      matched = matched.slice(0, payload.limitCount);
    }
    const projected = matched.map((r) => {
      const picked = pickColumns(r, payload.selectCols);
      if (payload.selectCols?.includes("order_items") && "order_items" in r) {
        picked.order_items = r.order_items;
      }
      return picked;
    });
    return finalize(projected, totalCount);
  }

  if (payload.action === "insert") {
    const rows = Array.isArray(payload.values)
      ? payload.values
      : payload.values
        ? [payload.values]
        : [];
    const inserted: Record<string, unknown>[] = [];

    if (payload.table === "products") {
      if (!actorUserId && !bypassRls) {
        return {
          data: null,
          error: { message: "new row violates row-level security policy for table products" },
        };
      }
      const actorMerchant = ownedMerchantRows[0];

      for (const r of rows) {
        const requestedMid = String(r.merchant_id ?? "").trim();
        let merchant: typeof merchants.$inferSelect | undefined;
        let merchantId = "";

        if (isAdmin) {
          merchantId = requestedMid;
          const target = await db
            .select()
            .from(merchants)
            .where(eq(merchants.id, merchantId))
            .limit(1);
          merchant = target[0];
          if (!merchant) {
            return { data: null, error: { message: "Selected merchant store does not exist." } };
          }
        } else {
          if (!actorMerchant) {
            return {
              data: null,
              error: { message: "new row violates row-level security policy for table products" },
            };
          }
          if (requestedMid && requestedMid !== actorMerchant.id) {
            return {
              data: null,
              error: { message: "new row violates row-level security policy for table products" },
            };
          }
          if (!actorMerchant.approved || actorMerchant.status !== "active") {
            return {
              data: null,
              error: { message: "new row violates row-level security policy for table products" },
            };
          }
          merchant = actorMerchant;
          merchantId = actorMerchant.id;
        }

        const sku = String(r.sku ?? "")
          .trim()
          .toUpperCase();
        const candidate = {
          name: String(r.name ?? "").trim(),
          description: String(r.description ?? "").trim(),
          price: Number(r.price ?? 0),
          original_price: r.original_price == null ? null : Number(r.original_price),
          category: String(r.category ?? ""),
          stock: Number(r.stock ?? 0),
          sku,
          image: String(r.image ?? "").trim(),
          status: String(r.status ?? "active"),
        };
        const validationError = await validateProductFieldsPg(candidate, merchant, !isAdmin);
        if (validationError) {
          return { data: null, error: { message: validationError } };
        }
        const dupSku = await db
          .select({ id: products.id })
          .from(products)
          .where(sql`lower(${products.sku}) = ${sku.toLowerCase()}`)
          .limit(1);
        if (dupSku[0]) {
          return {
            data: null,
            error: { message: "duplicate key value violates products_sku_key" },
          };
        }

        const newId = String(r.id ?? `pm-${crypto.randomUUID().slice(0, 8)}`);
        const now = new Date().toISOString();
        const approvalStatus = isAdmin ? "approved" : "pending";
        const created = {
          id: newId,
          name: candidate.name,
          description: candidate.description,
          price: candidate.price,
          originalPrice: candidate.original_price,
          category: candidate.category,
          image: candidate.image,
          images:
            Array.isArray(r.images) && r.images.length ? (r.images as string[]) : [candidate.image],
          rating: 0,
          reviewCount: 0,
          stock: candidate.stock,
          sku,
          merchantId,
          featured: Boolean(r.featured ?? false),
          tags: Array.isArray(r.tags) ? (r.tags as string[]) : [],
          createdAt: now,
          status: candidate.status as "active" | "draft",
          approvalStatus,
          approvalNote: null,
          submittedAt: now,
          reviewedAt: isAdmin ? now : null,
          reviewedBy: isAdmin ? actorUserId : null,
          source: isAdmin ? String(r.source ?? "merchant") : "merchant",
        };
        await db.insert(products).values(created);
        if (!isAdmin) {
          const storeRow = await db
            .select({ name: stores.name })
            .from(stores)
            .where(eq(stores.merchantId, merchantId))
            .limit(1);
          void notifyAdminsOfProductSubmissionPg({
            productId: created.id,
            productName: created.name,
            merchantName: storeRow[0]?.name || merchant?.ownerName || "Merchant",
            submittedAt: now,
          });
        }
        inserted.push(
          pickColumns(
            toProductSnake(created) as unknown as Record<string, unknown>,
            payload.selectCols,
          ),
        );
      }
      return finalize(inserted);
    }

    if (payload.table === "wishlists") {
      for (const r of rows) {
        const uid = String(r.user_id ?? "");
        const pid = String(r.product_id ?? "");
        if (!isAdmin && uid !== actorUserId) {
          return { data: null, error: { message: "violates row-level security policy" } };
        }
        const addedAt = new Date().toISOString();
        await db
          .insert(wishlists)
          .values({ userId: uid, productId: pid, addedAt })
          .onConflictDoNothing();
        inserted.push({ user_id: uid, product_id: pid, added_at: addedAt });
      }
      return finalize(inserted);
    }

    return { data: null, error: { message: "violates row-level security policy" } };
  }

  if (payload.action === "update") {
    const patch = (Array.isArray(payload.values) ? payload.values[0] : payload.values) ?? {};
    const updated: Record<string, unknown>[] = [];

    if (payload.table === "profiles") {
      const all = isAdmin
        ? await db.select().from(profiles)
        : actorUserId
          ? await db.select().from(profiles).where(eq(profiles.id, actorUserId))
          : [];
      const mapped = all.map((p) => ({
        id: p.id,
        display_name: p.displayName,
        email: p.email,
        created_at: p.createdAt,
        preferences: p.preferences,
        preferred_language: p.preferredLanguage,
      }));
      for (const p of applyFilters(mapped, payload.filters)) {
        if (!isAdmin && p.id !== actorUserId) continue;
        const nextDisplay =
          "display_name" in patch ? String(patch.display_name ?? "") : p.display_name;
        const nextPrefs =
          "preferences" in patch ? (patch.preferences as Record<string, unknown>) : p.preferences;
        const nextLang =
          "preferred_language" in patch
            ? (patch.preferred_language as string | null)
            : p.preferred_language;
        await db
          .update(profiles)
          .set({
            displayName: nextDisplay,
            preferences: nextPrefs,
            preferredLanguage: nextLang,
          })
          .where(eq(profiles.id, p.id));
        const nextRow = {
          ...p,
          display_name: nextDisplay,
          preferences: nextPrefs,
          preferred_language: nextLang,
        };
        updated.push(pickColumns(nextRow, payload.selectCols));
      }
      return finalize(updated);
    }

    if (payload.table === "products") {
      if (!actorUserId && !bypassRls) {
        return { data: null, error: { message: "violates row-level security policy" } };
      }
      const allProds = await db.select().from(products);
      const snakeRows = allProds.map((p) => toProductSnake(p) as Record<string, unknown>);
      for (const p of applyFilters(snakeRows, payload.filters)) {
        const mid = String(p.merchant_id ?? "");
        const merchantRows = await db
          .select()
          .from(merchants)
          .where(eq(merchants.id, mid))
          .limit(1);
        const merchant = merchantRows[0];
        if (!isAdmin) {
          if (!myMerchantIds.has(mid)) continue;
          if (!merchant?.approved || merchant.status !== "active") {
            return {
              data: null,
              error: {
                message: "Your merchant account must be approved and active to manage products.",
              },
            };
          }
          if ("merchant_id" in patch && String(patch.merchant_id) !== mid) {
            return {
              data: null,
              error: { message: "violates row-level security policy for table products" },
            };
          }
        } else if ("merchant_id" in patch) {
          const nextMid = String(patch.merchant_id ?? "");
          const exists = await db
            .select({ id: merchants.id })
            .from(merchants)
            .where(eq(merchants.id, nextMid))
            .limit(1);
          if (!exists[0]) {
            return { data: null, error: { message: "Target merchant store does not exist." } };
          }
        }

        const merged = {
          name: "name" in patch ? String(patch.name ?? "").trim() : String(p.name ?? ""),
          description:
            "description" in patch
              ? String(patch.description ?? "").trim()
              : String(p.description ?? ""),
          price: "price" in patch ? Number(patch.price) : Number(p.price),
          original_price:
            "original_price" in patch
              ? patch.original_price == null
                ? null
                : Number(patch.original_price)
              : (p.original_price as number | null),
          category: "category" in patch ? String(patch.category ?? "") : String(p.category ?? ""),
          stock: "stock" in patch ? Number(patch.stock) : Number(p.stock),
          sku:
            "sku" in patch
              ? String(patch.sku ?? "")
                  .trim()
                  .toUpperCase()
              : String(p.sku ?? ""),
          image: "image" in patch ? String(patch.image ?? "").trim() : String(p.image ?? ""),
          status: "status" in patch ? String(patch.status ?? "") : String(p.status ?? ""),
        };
        const validationError = await validateProductFieldsPg(merged, merchant, !isAdmin);
        if (validationError) {
          return { data: null, error: { message: validationError } };
        }
        const dupSku = await db
          .select({ id: products.id })
          .from(products)
          .where(
            and(
              sql`lower(${products.sku}) = ${merged.sku.toLowerCase()}`,
              sql`${products.id} <> ${String(p.id)}`,
            ),
          )
          .limit(1);
        if (dupSku[0]) {
          return {
            data: null,
            error: { message: "duplicate key value violates products_sku_key" },
          };
        }

        const nextMerchantId = isAdmin && "merchant_id" in patch ? String(patch.merchant_id) : mid;
        const nextImages =
          "images" in patch && Array.isArray(patch.images)
            ? (patch.images as string[])
            : (p.images as string[]);
        const nextTags =
          "tags" in patch && Array.isArray(patch.tags)
            ? (patch.tags as string[])
            : (p.tags as string[]);
        const nextFeatured = "featured" in patch ? Boolean(patch.featured) : Boolean(p.featured);
        const now = new Date().toISOString();
        const wasRejected = String(p.approval_status ?? "approved") === "rejected";
        const resubmitPending = !isAdmin && wasRejected;

        const [saved] = await db
          .update(products)
          .set({
            name: merged.name,
            description: merged.description,
            price: merged.price,
            originalPrice: merged.original_price,
            category: merged.category,
            stock: merged.stock,
            sku: merged.sku,
            image: merged.image,
            images: nextImages,
            tags: nextTags,
            featured: nextFeatured,
            status: merged.status as "active" | "draft",
            merchantId: nextMerchantId,
            ...(resubmitPending
              ? {
                  approvalStatus: "pending",
                  approvalNote: null,
                  submittedAt: now,
                  reviewedAt: null,
                  reviewedBy: null,
                }
              : {}),
          })
          .where(eq(products.id, String(p.id)))
          .returning();
        if (saved) {
          if (resubmitPending) {
            const storeRow = await db
              .select({ name: stores.name })
              .from(stores)
              .where(eq(stores.merchantId, mid))
              .limit(1);
            void notifyAdminsOfProductSubmissionPg({
              productId: saved.id,
              productName: saved.name,
              merchantName: storeRow[0]?.name || merchant?.ownerName || "Merchant",
              submittedAt: now,
            });
          }
          updated.push(
            pickColumns(
              toProductSnake(saved) as unknown as Record<string, unknown>,
              payload.selectCols,
            ),
          );
        }
      }
      return finalize(updated);
    }

    if (payload.table === "stores") {
      const allStores = await db.select().from(stores);
      const snakeStores = allStores.map((s) => toStoreSnake(s) as Record<string, unknown>);
      for (const s of applyFilters(snakeStores, payload.filters)) {
        const mid = String(s.merchant_id ?? "");
        const merchant = (
          await db.select().from(merchants).where(eq(merchants.id, mid)).limit(1)
        )[0];
        if (!isAdmin) {
          if (!myMerchantIds.has(mid)) continue;
          if (!merchant?.approved || merchant.status !== "active") continue;
          if ("status" in patch || "is_main" in patch || "merchant_id" in patch) continue;
        }
        const [saved] = await db
          .update(stores)
          .set({
            name: "name" in patch ? String(patch.name ?? "") : String(s.name),
            description:
              "description" in patch ? String(patch.description ?? "") : String(s.description),
            logo: "logo" in patch ? String(patch.logo ?? "") : String(s.logo),
            email: "email" in patch ? String(patch.email ?? "") : String(s.email),
            phone: "phone" in patch ? String(patch.phone ?? "") : String(s.phone),
            city: "city" in patch ? String(patch.city ?? "") : String(s.city),
            status:
              isAdmin && "status" in patch
                ? (String(patch.status) as "active" | "suspended")
                : (s.status as "active" | "suspended"),
          })
          .where(eq(stores.merchantId, mid))
          .returning();
        if (saved) {
          updated.push(
            pickColumns(
              toStoreSnake(saved) as unknown as Record<string, unknown>,
              payload.selectCols,
            ),
          );
        }
      }
      return finalize(updated);
    }

    if (payload.table === "merchants") {
      if (!isAdmin) return finalize([]);
      const allMerchants = await db.select().from(merchants);
      const snakeMerchants = allMerchants.map((m) => toMerchantSnake(m) as Record<string, unknown>);
      for (const m of applyFilters(snakeMerchants, payload.filters)) {
        const [saved] = await db
          .update(merchants)
          .set({
            status:
              "status" in patch
                ? (String(patch.status) as "active" | "suspended")
                : (m.status as "active" | "suspended"),
            categories:
              "categories" in patch && Array.isArray(patch.categories)
                ? (patch.categories as string[])
                : (m.categories as string[]),
          })
          .where(eq(merchants.id, String(m.id)))
          .returning();
        if (saved) {
          updated.push(
            pickColumns(
              toMerchantSnake(saved) as unknown as Record<string, unknown>,
              payload.selectCols,
            ),
          );
        }
      }
      return finalize(updated);
    }

    if (payload.table === "app_settings") {
      if (!isAdmin) return finalize([]);
      const rows = await db.select().from(appSettings);
      const mapped = rows.map((s) => ({
        id: s.id,
        require_email_confirmation: s.requireEmailConfirmation,
        updated_at: s.updatedAt,
        updated_by: s.updatedBy,
      }));
      for (const row of applyFilters(mapped, payload.filters)) {
        const [saved] = await db
          .update(appSettings)
          .set({
            requireEmailConfirmation:
              "require_email_confirmation" in patch
                ? Boolean(patch.require_email_confirmation)
                : row.require_email_confirmation,
            updatedAt: "updated_at" in patch ? String(patch.updated_at) : new Date().toISOString(),
            updatedBy: "updated_by" in patch ? (patch.updated_by as string | null) : row.updated_by,
          })
          .where(eq(appSettings.id, true))
          .returning();
        if (saved) {
          updated.push(
            pickColumns(
              {
                id: saved.id,
                require_email_confirmation: saved.requireEmailConfirmation,
                updated_at: saved.updatedAt,
                updated_by: saved.updatedBy,
              },
              payload.selectCols,
            ),
          );
        }
      }
      return finalize(updated);
    }

    if (payload.table === "merchant_notifications") {
      if (!isAdmin) return finalize([]);
      const all = await db.select().from(merchantNotifications);
      const mapped = all.map((n) => ({
        id: n.id,
        merchant_id: n.merchantId,
        kind: n.kind,
        review_round: n.reviewRound,
        recipient: n.recipient,
        status: n.status,
        error: n.error,
        created_at: n.createdAt,
        updated_at: n.updatedAt,
      }));
      for (const n of applyFilters(mapped, payload.filters)) {
        const [saved] = await db
          .update(merchantNotifications)
          .set({
            status: "status" in patch ? String(patch.status) : n.status,
            error: "error" in patch ? (patch.error as string | null) : n.error,
            updatedAt: "updated_at" in patch ? String(patch.updated_at) : new Date().toISOString(),
          })
          .where(eq(merchantNotifications.id, n.id))
          .returning();
        if (saved) {
          updated.push(
            pickColumns(
              {
                id: saved.id,
                merchant_id: saved.merchantId,
                kind: saved.kind,
                review_round: saved.reviewRound,
                recipient: saved.recipient,
                status: saved.status,
                error: saved.error,
                created_at: saved.createdAt,
                updated_at: saved.updatedAt,
              },
              payload.selectCols,
            ),
          );
        }
      }
      return finalize(updated);
    }

    return finalize(updated);
  }

  if (payload.action === "delete") {
    if (payload.table === "products") {
      if (!actorUserId && !bypassRls) {
        return { data: null, error: { message: "violates row-level security policy" } };
      }
      const allProds = await db.select().from(products);
      const matches = applyFilters(
        allProds.map((p) => toProductSnake(p) as Record<string, unknown>),
        payload.filters,
      );
      const deleted: Record<string, unknown>[] = [];
      for (const m of matches) {
        const pid = String(m.id);
        const mid = String(m.merchant_id ?? "");
        const merchant = (
          await db.select().from(merchants).where(eq(merchants.id, mid)).limit(1)
        )[0];
        if (!isAdmin) {
          if (!myMerchantIds.has(mid)) continue;
          if (!merchant?.approved || merchant.status !== "active") {
            return {
              data: null,
              error: {
                message: "Your merchant account must be approved and active to delete products.",
              },
            };
          }
        }
        const ordered = await db
          .select({ id: orderItems.id })
          .from(orderItems)
          .where(eq(orderItems.productId, pid))
          .limit(1);
        if (ordered[0]) {
          return {
            data: null,
            error: {
              message: "update or delete on table products violates foreign key constraint",
            },
          };
        }
        const [removed] = await db.delete(products).where(eq(products.id, pid)).returning();
        if (removed) {
          deleted.push(
            pickColumns(
              toProductSnake(removed) as unknown as Record<string, unknown>,
              payload.selectCols,
            ),
          );
        }
      }
      return finalize(deleted);
    }

    if (payload.table === "wishlists") {
      const allW = await db.select().from(wishlists);
      const matches = applyFilters(
        allW.map((w) => ({
          user_id: w.userId,
          product_id: w.productId,
          added_at: w.addedAt,
        })),
        payload.filters,
      );
      const deleted: Record<string, unknown>[] = [];
      for (const m of matches) {
        if (!isAdmin && m.user_id !== actorUserId) continue;
        await db
          .delete(wishlists)
          .where(
            and(
              eq(wishlists.userId, String(m.user_id)),
              eq(wishlists.productId, String(m.product_id)),
            ),
          );
        deleted.push(m);
      }
      return finalize(deleted);
    }

    return finalize([]);
  }

  return finalize([]);
}

const VALID_ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  pending: ["pending", "processing", "shipped", "delivered", "cancelled"],
  processing: ["processing", "shipped", "delivered", "cancelled"],
  shipped: ["shipped", "delivered", "cancelled"],
  delivered: ["delivered"],
  cancelled: ["cancelled"],
};

const VALID_ORDER_ITEM_TRANSITIONS: Record<OrderItemStatus, OrderItemStatus[]> = {
  pending: ["pending", "approved", "processing", "shipped", "delivered", "rejected", "cancelled"],
  approved: ["approved", "processing", "shipped", "delivered", "rejected", "cancelled"],
  processing: ["processing", "shipped", "delivered", "rejected", "cancelled"],
  shipped: ["shipped", "delivered", "cancelled"],
  delivered: ["delivered"],
  rejected: ["rejected"],
  cancelled: ["cancelled"],
};

function deriveOrderStatusFromItems(items: Array<{ status: string }>): OrderStatus {
  if (items.length === 0) return "pending";
  if (items.every((i) => i.status === "rejected" || i.status === "cancelled")) {
    return "cancelled";
  }
  const active = items.filter((i) => i.status !== "rejected" && i.status !== "cancelled");
  if (active.length === 0) return "cancelled";
  if (active.every((i) => i.status === "delivered")) return "delivered";
  if (active.some((i) => i.status === "shipped" || i.status === "delivered")) return "shipped";
  if (active.some((i) => i.status === "approved" || i.status === "processing")) return "processing";
  return "pending";
}

export async function executePgRpc(
  fn: string,
  args: Record<string, unknown> | undefined,
  actorUserId: string | null,
  bypassRls = false,
): Promise<{ data: unknown; error: { message: string } | null }> {
  await ensurePgSeeded();
  const isAdmin =
    bypassRls || (actorUserId ? (await getPgUserRole(actorUserId)) === "admin" : false);

  switch (fn) {
    case "signup_requires_email_confirmation": {
      const s = await db.select().from(appSettings).where(eq(appSettings.id, true)).limit(1);
      return { data: Boolean(s[0]?.requireEmailConfirmation ?? false), error: null };
    }

    case "admin_merchant_emails": {
      if (!isAdmin) {
        return { data: null, error: { message: "Administrator access required" } };
      }
      const rows = await db
        .select({ merchant_id: merchants.id, email: merchants.email })
        .from(merchants);
      return { data: rows, error: null };
    }

    case "admin_review_merchant": {
      if (!isAdmin) {
        return { data: null, error: { message: "Administrator access required" } };
      }
      const merchantId = String(args?._merchant_id ?? "");
      const decision = String(args?._decision ?? "");
      if (decision !== "approved" && decision !== "rejected") {
        return { data: null, error: { message: "Invalid decision" } };
      }

      return db.transaction(async (tx) => {
        const mRows = await tx
          .select()
          .from(merchants)
          .where(eq(merchants.id, merchantId))
          .limit(1);
        const m = mRows[0];
        if (!m) {
          return { data: null, error: { message: "Merchant not found" } };
        }
        if (m.reviewStatus === decision) {
          return { data: null, error: null };
        }

        const nextStatus = decision === "approved" ? "active" : "suspended";
        const now = new Date().toISOString();
        const nextRound = m.reviewRound + 1;
        let nextCategories = m.categories;
        if (decision === "approved" && nextCategories.length === 0) {
          const allCats = await tx.select({ id: categories.id }).from(categories);
          nextCategories = allCats.map((c) => c.id);
        }

        await tx
          .update(merchants)
          .set({
            reviewStatus: decision,
            reviewedAt: now,
            reviewRound: nextRound,
            approved: decision === "approved",
            status: nextStatus,
            categories: nextCategories,
          })
          .where(eq(merchants.id, merchantId));
        await tx
          .update(stores)
          .set({ status: nextStatus })
          .where(eq(stores.merchantId, merchantId));

        const nid = crypto.randomUUID();
        await tx.insert(merchantNotifications).values({
          id: nid,
          merchantId,
          kind: decision,
          reviewRound: nextRound,
          recipient: m.email,
          status: "pending",
          error: null,
          createdAt: now,
          updatedAt: now,
        });
        return { data: nid, error: null };
      });
    }

    case "admin_set_merchant_active": {
      if (!isAdmin) {
        return { data: null, error: { message: "Administrator access required" } };
      }
      const merchantId = String(args?._merchant_id ?? "");
      const active = Boolean(args?._active);
      const res = await db.transaction(async (tx) => {
        const mRows = await tx
          .select()
          .from(merchants)
          .where(eq(merchants.id, merchantId))
          .limit(1);
        const m = mRows[0];
        if (!m) return { error: "Merchant not found" as const };
        if (m.reviewStatus !== "approved") {
          return { error: "Only approved merchants can be suspended or reactivated." as const };
        }
        const nextStatus = active ? "active" : "suspended";
        if (m.status === nextStatus) {
          return { notificationId: null, merchant: m, kind: null };
        }
        const now = new Date().toISOString();
        await tx.update(merchants).set({ status: nextStatus }).where(eq(merchants.id, merchantId));
        await tx
          .update(stores)
          .set({ status: nextStatus })
          .where(eq(stores.merchantId, merchantId));
        const kind = active ? "reactivated" : "suspended";
        const nid = crypto.randomUUID();
        await tx.insert(merchantNotifications).values({
          id: nid,
          merchantId,
          kind,
          reviewRound: m.reviewRound + 1,
          recipient: m.email,
          status: "pending",
          error: null,
          createdAt: now,
          updatedAt: now,
        });
        return { notificationId: nid, merchant: m, kind };
      });

      if ("error" in res) {
        return { data: null, error: { message: res.error! } };
      }
      if (res.notificationId && res.kind) {
        try {
          const { sendMerchantStatusEmail } = await import("@/lib/emailService.server");
          const emailRes = await sendMerchantStatusEmail({
            id: res.notificationId,
            recipient: res.merchant.email,
            kind: res.kind,
            merchant_id: merchantId,
          });
          await db
            .update(merchantNotifications)
            .set({
              status: emailRes.status,
              error: emailRes.error ?? null,
              providerMessageId: emailRes.providerMessageId ?? null,
              updatedAt: new Date().toISOString(),
            })
            .where(eq(merchantNotifications.id, res.notificationId));
        } catch {
          /* notification row preserved */
        }
      }
      return { data: res.notificationId ?? null, error: null };
    }

    case "place_order": {
      if (!actorUserId) {
        return { data: null, error: { message: "Sign in required" } };
      }
      const rawItems = Array.isArray(args?._items)
        ? (args._items as { productId: string; quantity: number }[])
        : [];
      const customer = (args?._customer ?? {}) as Record<string, unknown>;
      const idempotencyKey =
        typeof args?._idempotency_key === "string" && args._idempotency_key.trim()
          ? args._idempotency_key.trim().slice(0, 128)
          : null;

      if (!rawItems.length) {
        return { data: null, error: { message: "Your cart is empty." } };
      }
      if (
        String(customer.name ?? "").trim().length < 2 ||
        !/^\S+@\S+\.\S+$/.test(String(customer.email ?? "").trim()) ||
        !/^\+?[0-9\s-]{9,15}$/.test(String(customer.phone ?? "").trim()) ||
        String(customer.address ?? "").trim().length < 5 ||
        String(customer.city ?? "").trim().length < 2
      ) {
        return { data: null, error: { message: "Enter valid delivery details." } };
      }

      const qtyByProduct = new Map<string, number>();
      for (const item of rawItems as {
        productId?: unknown;
        product_id?: unknown;
        quantity?: unknown;
      }[]) {
        const pid = String(item.productId ?? item.product_id ?? "");
        const qty = Number(item.quantity);
        if (!pid || !Number.isInteger(qty) || qty < 1) {
          return { data: null, error: { message: "Invalid item quantity." } };
        }
        qtyByProduct.set(pid, (qtyByProduct.get(pid) ?? 0) + qty);
      }

      try {
        const result = await db.transaction(async (tx) => {
          if (idempotencyKey) {
            const existingOrder = await tx
              .select({ id: orders.id, userId: orders.userId })
              .from(orders)
              .where(eq(orders.idempotencyKey, idempotencyKey))
              .limit(1);
            if (existingOrder[0]) {
              if (existingOrder[0].userId !== actorUserId) {
                throw new Error("Order key conflict.");
              }
              return {
                orderId: existingOrder[0].id,
                total: 0,
                isDuplicate: true,
              };
            }
          }

          const orderId = `ORD-${Date.now().toString(36).toUpperCase()}-${crypto.randomUUID().slice(0, 4).toUpperCase()}`;
          const now = new Date().toISOString();
          let subtotal = 0;
          const lineItems: (typeof orderItems.$inferInsert)[] = [];

          for (const [productId, qty] of qtyByProduct.entries()) {
            const prodRows = await tx
              .select()
              .from(products)
              .where(eq(products.id, productId))
              .limit(1);
            const prod = prodRows[0];
            if (!prod || prod.status !== "active" || prod.approvalStatus !== "approved") {
              throw new Error("An item in your cart is unavailable.");
            }
            const [merchantRows, storeRows] = await Promise.all([
              tx.select().from(merchants).where(eq(merchants.id, prod.merchantId)).limit(1),
              tx.select().from(stores).where(eq(stores.merchantId, prod.merchantId)).limit(1),
            ]);
            const merchant = merchantRows[0];
            const store = storeRows[0];
            if (
              !merchant ||
              !merchant.approved ||
              merchant.status !== "active" ||
              !store ||
              store.status !== "active"
            ) {
              throw new Error("An item in your cart is unavailable.");
            }

            // Atomic stock decrement inside transaction prevents overselling under concurrency
            const decremented = await tx
              .update(products)
              .set({ stock: sql`${products.stock} - ${qty}` })
              .where(and(eq(products.id, prod.id), gte(products.stock, qty)))
              .returning({ id: products.id });

            if (!decremented[0]) {
              throw new Error(`Not enough stock for ${prod.name}.`);
            }

            subtotal += Number(prod.price) * qty;
            lineItems.push({
              id: crypto.randomUUID(),
              orderId,
              productId: prod.id,
              name: prod.name,
              image: prod.image,
              price: Number(prod.price),
              quantity: qty,
              merchantId: prod.merchantId,
              merchantName: store.name,
              status: "pending",
              updatedAt: now,
            });
          }

          const shipping = shippingFor(subtotal);
          const total = subtotal + shipping;
          await tx.insert(orders).values({
            id: orderId,
            userId: actorUserId,
            idempotencyKey,
            customer: {
              name: String(customer.name).trim(),
              email: String(customer.email).trim(),
              phone: String(customer.phone).trim(),
              address: String(customer.address).trim(),
              city: String(customer.city).trim(),
              notes: String(customer.notes ?? ""),
            },
            subtotal,
            shipping,
            total,
            status: "pending",
            createdAt: now,
            updatedAt: now,
          });
          await tx.insert(orderItems).values(lineItems);
          await tx.insert(orderEvents).values({
            id: crypto.randomUUID(),
            orderId,
            orderItemId: null,
            status: "pending",
            changedBy: actorUserId,
            createdAt: now,
          });

          return { orderId, total, isDuplicate: false };
        });

        if (!result.isDuplicate) {
          void sendOrderNotificationEmail({
            orderId: result.orderId,
            recipient: String(customer.email).trim(),
            customerName: String(customer.name).trim(),
            status: "pending",
            total: result.total,
          }).catch(() => undefined);
          publishToAll("order:updated", { orderId: result.orderId, status: "pending" });
        }

        return { data: result.orderId, error: null };
      } catch (err) {
        return {
          data: null,
          error: { message: err instanceof Error ? err.message : "Could not place your order." },
        };
      }
    }

    case "set_order_item_status": {
      if (!actorUserId) {
        return { data: null, error: { message: "Unauthorized" } };
      }
      const itemId = String(args?._item_id ?? "");
      const status = String(args?._status ?? "") as OrderItemStatus;
      if (
        status !== "pending" &&
        status !== "approved" &&
        status !== "processing" &&
        status !== "shipped" &&
        status !== "delivered" &&
        status !== "rejected" &&
        status !== "cancelled"
      ) {
        return { data: null, error: { message: "Invalid item status." } };
      }

      try {
        const outcome = await db.transaction(async (tx) => {
          const itemRows = await tx
            .select()
            .from(orderItems)
            .where(eq(orderItems.id, itemId))
            .limit(1);
          const item = itemRows[0];
          if (!item) throw new Error("Order item not found.");

          if (!isAdmin) {
            const ownerMerchant = await tx
              .select()
              .from(merchants)
              .where(and(eq(merchants.id, item.merchantId), eq(merchants.ownerUserId, actorUserId)))
              .limit(1);
            if (
              !ownerMerchant[0] ||
              !ownerMerchant[0].approved ||
              ownerMerchant[0].status !== "active"
            ) {
              throw new Error("Permission denied.");
            }
          }

          const currentItemStatus = item.status as OrderItemStatus;
          const allowed = VALID_ORDER_ITEM_TRANSITIONS[currentItemStatus] ?? [];
          if (!allowed.includes(status)) {
            throw new Error(`Cannot change item from ${currentItemStatus} to ${status}.`);
          }
          if (currentItemStatus === status) {
            return {
              orderId: item.orderId,
              customerUserId: null as string | null,
              nextOrderStatus: null as OrderStatus | null,
            };
          }

          const now = new Date().toISOString();
          await tx
            .update(orderItems)
            .set({ status, updatedAt: now })
            .where(eq(orderItems.id, itemId));

          const isCancellingPreShipped =
            (status === "rejected" || status === "cancelled") &&
            (currentItemStatus === "pending" ||
              currentItemStatus === "approved" ||
              currentItemStatus === "processing");
          if (isCancellingPreShipped) {
            await tx
              .update(products)
              .set({ stock: sql`${products.stock} + ${item.quantity}` })
              .where(eq(products.id, item.productId));
          }

          await tx.insert(orderEvents).values({
            id: crypto.randomUUID(),
            orderId: item.orderId,
            orderItemId: item.id,
            status,
            changedBy: actorUserId,
            createdAt: now,
          });

          const orderRows = await tx
            .select()
            .from(orders)
            .where(eq(orders.id, item.orderId))
            .limit(1);
          const order = orderRows[0];
          let nextOrderStatus: OrderStatus | null = null;
          if (order) {
            const siblings = await tx
              .select()
              .from(orderItems)
              .where(eq(orderItems.orderId, order.id));
            const computed = deriveOrderStatusFromItems(siblings);
            if (order.status !== computed) {
              nextOrderStatus = computed;
              await tx
                .update(orders)
                .set({ status: computed, updatedAt: now })
                .where(eq(orders.id, order.id));
              await tx.insert(orderEvents).values({
                id: crypto.randomUUID(),
                orderId: order.id,
                orderItemId: null,
                status: computed,
                changedBy: actorUserId,
                createdAt: now,
              });
            }
          }
          return {
            orderId: item.orderId,
            customerUserId: order?.userId ?? null,
            nextOrderStatus,
            itemName: item.name,
          };
        });

        publishToAll("order:updated", {
          orderId: outcome.orderId,
          status: outcome.nextOrderStatus ?? status,
        });
        if (outcome.customerUserId && outcome.itemName) {
          void createInAppNotificationPg({
            userId: outcome.customerUserId,
            type: "order_update",
            title: `Order ${outcome.orderId} updated`,
            body: `${outcome.itemName} is now ${status}.`,
            link: `/orders/${outcome.orderId}`,
            dedupeKey: `oi-status:${itemId}:${status}:${Date.now()}`,
          });
        }
        return { data: null, error: null };
      } catch (err) {
        return {
          data: null,
          error: { message: err instanceof Error ? err.message : "Permission denied." },
        };
      }
    }

    case "admin_set_order_status": {
      if (!isAdmin) {
        return { data: null, error: { message: "Administrator access required." } };
      }
      const orderId = String(args?._order_id ?? "");
      const status = String(args?._status ?? "") as OrderStatus;
      if (
        status !== "pending" &&
        status !== "processing" &&
        status !== "shipped" &&
        status !== "delivered" &&
        status !== "cancelled"
      ) {
        return { data: null, error: { message: "Invalid order status." } };
      }

      const orderRows = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
      const order = orderRows[0];
      if (!order) {
        return { data: null, error: { message: "Order not found." } };
      }

      const currentStatus = order.status as OrderStatus;
      const allowed = VALID_ORDER_TRANSITIONS[currentStatus] ?? [];
      if (!allowed.includes(status)) {
        return {
          data: null,
          error: {
            message: `Cannot change order from ${currentStatus} back to ${status}.`,
          },
        };
      }

      if (currentStatus !== status) {
        const now = new Date().toISOString();
        await db.transaction(async (tx) => {
          await tx.update(orders).set({ status, updatedAt: now }).where(eq(orders.id, orderId));
          const items = await tx.select().from(orderItems).where(eq(orderItems.orderId, orderId));
          for (const it of items) {
            if (
              it.status === "rejected" ||
              it.status === "cancelled" ||
              it.status === "delivered"
            ) {
              continue;
            }
            let nextItemStatus: OrderItemStatus | null = null;
            if (status === "processing" && (it.status === "pending" || it.status === "approved")) {
              nextItemStatus = "processing";
            } else if (
              status === "shipped" &&
              (it.status === "pending" || it.status === "approved" || it.status === "processing")
            ) {
              nextItemStatus = "shipped";
            } else if (status === "delivered") {
              nextItemStatus = "delivered";
            } else if (status === "cancelled") {
              nextItemStatus = "cancelled";
              if (it.status !== "shipped") {
                await tx
                  .update(products)
                  .set({ stock: sql`${products.stock} + ${it.quantity}` })
                  .where(eq(products.id, it.productId));
              }
            }
            if (nextItemStatus && nextItemStatus !== it.status) {
              await tx
                .update(orderItems)
                .set({ status: nextItemStatus, updatedAt: now })
                .where(eq(orderItems.id, it.id));
              await tx.insert(orderEvents).values({
                id: crypto.randomUUID(),
                orderId,
                orderItemId: it.id,
                status: nextItemStatus,
                changedBy: actorUserId,
                createdAt: now,
              });
            }
          }
          await tx.insert(orderEvents).values({
            id: crypto.randomUUID(),
            orderId,
            orderItemId: null,
            status,
            changedBy: actorUserId,
            createdAt: now,
          });
        });
        void sendOrderNotificationEmail({
          orderId,
          recipient: order.customer.email,
          customerName: order.customer.name,
          status,
          total: Number(order.total),
        }).catch(() => undefined);
        if (order.userId) {
          void createInAppNotificationPg({
            userId: order.userId,
            type: "order_update",
            title: `Order ${orderId} is now ${status}`,
            body: `Your order status was updated to ${status}.`,
            link: `/orders/${orderId}`,
            dedupeKey: `order-status:${orderId}:${status}:${now}`,
          });
        }
        publishToAll("order:updated", { orderId, status });
      }
      return { data: null, error: null };
    }

    case "admin_review_product": {
      if (!isAdmin) {
        return { data: null, error: { message: "Administrator access required." } };
      }
      const productId = String(args?._product_id ?? "").trim();
      const decision = String(args?._decision ?? "").trim();
      const note = String(args?._note ?? "")
        .trim()
        .slice(0, 600);
      if (decision !== "approved" && decision !== "rejected") {
        return { data: null, error: { message: "Decision must be approved or rejected." } };
      }
      const prodRows = await db.select().from(products).where(eq(products.id, productId)).limit(1);
      const prod = prodRows[0];
      if (!prod) {
        return { data: null, error: { message: "Product not found." } };
      }
      const now = new Date().toISOString();
      const wasAlreadyApproved = prod.approvalStatus === "approved";

      await db
        .update(products)
        .set({
          approvalStatus: decision,
          approvalNote: note || null,
          reviewedAt: now,
          reviewedBy: actorUserId,
        })
        .where(eq(products.id, productId));

      const [merchantRows, storeRows] = await Promise.all([
        db.select().from(merchants).where(eq(merchants.id, prod.merchantId)).limit(1),
        db.select().from(stores).where(eq(stores.merchantId, prod.merchantId)).limit(1),
      ]);
      const merchant = merchantRows[0];
      const storeName = storeRows[0]?.name || merchant?.ownerName || "Yosti Store";

      if (merchant?.ownerUserId) {
        void createInAppNotificationPg({
          userId: merchant.ownerUserId,
          type: "product_review",
          title: decision === "approved" ? "Product approved" : "Product requires changes",
          body:
            decision === "approved"
              ? `"${prod.name}" has been approved and is now live.`
              : `"${prod.name}" was rejected.${note ? ` Note: ${note}` : ""}`,
          link: "/merchant/products",
          metadata: { productId: prod.id, decision, note },
          dedupeKey: `prod-review:${prod.id}:${decision}:${now}`,
        });
      }
      if (merchant?.email) {
        void sendProductApprovalDecisionEmail({
          recipient: merchant.email,
          merchantName: storeName,
          productName: prod.name,
          productId: prod.id,
          decision,
          note: note || null,
        }).catch(() => undefined);
      }

      if (decision === "approved" && !wasAlreadyApproved && prod.status === "active") {
        const [customerRoleRows, priorBuyerOrders, allUsers, allProfiles] = await Promise.all([
          db
            .select({ userId: userRoles.userId })
            .from(userRoles)
            .where(eq(userRoles.role, "customer")),
          db
            .select({ userId: orders.userId })
            .from(orderItems)
            .innerJoin(orders, eq(orderItems.orderId, orders.id))
            .where(eq(orderItems.merchantId, prod.merchantId)),
          db.select().from(users),
          db.select().from(profiles),
        ]);
        const priorBuyers = new Set(
          priorBuyerOrders.map((r) => r.userId).filter(Boolean) as string[],
        );
        const customerIds = Array.from(new Set(customerRoleRows.map((r) => r.userId))).sort(
          (a, b) => Number(priorBuyers.has(b)) - Number(priorBuyers.has(a)),
        );
        const userMap = new Map(allUsers.map((u) => [u.id, u]));
        const profileMap = new Map(allProfiles.map((p) => [p.id, p]));

        for (const cid of customerIds) {
          const cu = userMap.get(cid);
          if (!cu || cu.accountStatus !== "active") continue;
          const prof = profileMap.get(cid);
          const prefs = (prof?.preferences ?? {}) as Record<string, unknown>;
          const wantsInApp = prefs.inAppProductUpdates !== false;
          const wantsEmail = prefs.emailProductUpdates === true;

          if (wantsInApp) {
            await createInAppNotificationPg({
              userId: cid,
              type: "product_published",
              title: `New arrival from ${storeName}`,
              body: `"${prod.name}" is now available on Yosti Store for ETB ${Number(prod.price).toLocaleString("en-US")}.`,
              link: `/product/${prod.id}`,
              metadata: {
                productId: prod.id,
                merchantId: prod.merchantId,
                priorBuyer: priorBuyers.has(cid),
              },
              dedupeKey: `product-published:${prod.id}`,
            });
          }
          if (wantsEmail && cu.email) {
            void sendCustomerNewProductEmail({
              recipient: cu.email,
              customerName: cu.displayName,
              merchantName: storeName,
              productName: prod.name,
              productId: prod.id,
              price: Number(prod.price),
            }).catch(() => undefined);
          }
        }
      }

      publishToAll("product:updated", { productId, approvalStatus: decision });
      return { data: { productId, approvalStatus: decision }, error: null };
    }

    case "admin_moderate_review": {
      if (!isAdmin) {
        return { data: null, error: { message: "Administrator access required." } };
      }
      const reviewId = String(args?._review_id ?? "").trim();
      const action = String(args?._action ?? "").trim();
      const reason = String(args?._reason ?? "")
        .trim()
        .slice(0, 500);
      if (action !== "hide" && action !== "unhide" && action !== "delete") {
        return { data: null, error: { message: "Invalid moderation action." } };
      }
      try {
        const res = await db.transaction(async (tx) => {
          const rows = await tx
            .select()
            .from(productReviews)
            .where(eq(productReviews.id, reviewId))
            .limit(1);
          const rev = rows[0];
          if (!rev) throw new Error("Review not found.");
          const now = new Date().toISOString();

          if (action === "delete") {
            await tx.delete(productReviews).where(eq(productReviews.id, reviewId));
          } else {
            await tx
              .update(productReviews)
              .set({
                isHidden: action === "hide",
                moderatedAt: now,
                moderatedBy: actorUserId,
                moderationReason: reason || null,
              })
              .where(eq(productReviews.id, reviewId));
          }

          await tx.insert(moderationActions).values({
            id: crypto.randomUUID(),
            targetUserId: rev.userId,
            reviewId: action === "delete" ? null : rev.id,
            actionType:
              action === "delete"
                ? "delete_review"
                : action === "hide"
                  ? "hide_review"
                  : "lift_restriction",
            reason,
            actorAdminId: actorUserId!,
            createdAt: now,
          });

          const agg = await tx
            .select({
              avgRating: sql<number>`COALESCE(ROUND(AVG(${productReviews.rating})::numeric, 1)::double precision, 0)`,
              cnt: sql<number>`COUNT(*)::int`,
            })
            .from(productReviews)
            .where(
              and(eq(productReviews.productId, rev.productId), eq(productReviews.isHidden, false)),
            );
          const avgRating = Number(agg[0]?.avgRating ?? 0);
          const cnt = Number(agg[0]?.cnt ?? 0);
          await tx
            .update(products)
            .set({ rating: avgRating, reviewCount: cnt })
            .where(eq(products.id, rev.productId));
          return { rating: avgRating, reviewCount: cnt };
        });
        return { data: res, error: null };
      } catch (err) {
        return {
          data: null,
          error: { message: err instanceof Error ? err.message : "Could not moderate review." },
        };
      }
    }

    case "manage_user_role": {
      if (!isAdmin) {
        return { data: null, error: { message: "Administrator access required." } };
      }
      const targetUser = String(args?.target_user ?? "");
      const newRole = String(args?.new_role ?? "") as AppRole;
      if (newRole !== "admin" && newRole !== "merchant" && newRole !== "customer") {
        return { data: null, error: { message: "Invalid role." } };
      }
      if (targetUser === actorUserId) {
        return { data: null, error: { message: "You cannot change your own role." } };
      }
      if (newRole === "merchant") {
        const approvedMerchant = await db
          .select({ id: merchants.id })
          .from(merchants)
          .where(and(eq(merchants.ownerUserId, targetUser), eq(merchants.approved, true)))
          .limit(1);
        if (!approvedMerchant[0]) {
          return {
            data: null,
            error: { message: "Only people with an approved merchant store can be merchants." },
          };
        }
      }
      await db.transaction(async (tx) => {
        const existing = await tx
          .select({ id: userRoles.id })
          .from(userRoles)
          .where(eq(userRoles.userId, targetUser))
          .limit(1);
        if (existing[0]) {
          await tx.update(userRoles).set({ role: newRole }).where(eq(userRoles.id, existing[0].id));
        } else {
          await tx.insert(userRoles).values({
            id: crypto.randomUUID(),
            userId: targetUser,
            role: newRole,
          });
        }
      });
      return { data: null, error: null };
    }

    case "submit_product_review": {
      if (!actorUserId) {
        return { data: null, error: { message: "Sign in required to submit a review." } };
      }
      const productId = String(args?._product_id ?? "");
      const requestedOrderItemId = String(args?._order_item_id ?? "").trim();
      const rating = Number(args?._rating ?? 0);
      const comment = String(args?._comment ?? "").trim();
      if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
        return { data: null, error: { message: "Choose a star rating from 1 to 5." } };
      }
      if (comment.length > 1500) {
        return {
          data: null,
          error: { message: "Review comment must be 1500 characters or fewer." },
        };
      }

      try {
        const result = await db.transaction(async (tx) => {
          const prodRows = await tx
            .select()
            .from(products)
            .where(eq(products.id, productId))
            .limit(1);
          const prod = prodRows[0];
          if (!prod || prod.status !== "active" || prod.approvalStatus !== "approved") {
            throw new Error("Product not found.");
          }
          const ownerRows = await tx
            .select({ ownerUserId: merchants.ownerUserId })
            .from(merchants)
            .where(eq(merchants.id, prod.merchantId))
            .limit(1);
          if (ownerRows[0]?.ownerUserId === actorUserId) {
            throw new Error("Merchants cannot rate or review their own products.");
          }

          const deliveredItems = await tx
            .select({
              orderItemId: orderItems.id,
              itemStatus: orderItems.status,
              orderStatus: orders.status,
              createdAt: orders.createdAt,
            })
            .from(orderItems)
            .innerJoin(orders, eq(orderItems.orderId, orders.id))
            .where(and(eq(orders.userId, actorUserId), eq(orderItems.productId, productId)))
            .orderBy(desc(orders.createdAt));

          const eligibleItems = deliveredItems.filter(
            (row) =>
              row.itemStatus === "delivered" ||
              (row.orderStatus === "delivered" &&
                row.itemStatus !== "rejected" &&
                row.itemStatus !== "cancelled"),
          );
          if (eligibleItems.length === 0) {
            throw new Error(
              "You can only rate and review a product after your order is delivered.",
            );
          }

          const userReviews = await tx
            .select()
            .from(productReviews)
            .where(
              and(eq(productReviews.productId, productId), eq(productReviews.userId, actorUserId)),
            );

          let targetOrderItemId = requestedOrderItemId;
          if (targetOrderItemId) {
            if (!eligibleItems.some((e) => e.orderItemId === targetOrderItemId)) {
              throw new Error("Selected order item is not a delivered purchase for this product.");
            }
          } else {
            const reviewedItemIds = new Set(userReviews.map((r) => r.orderItemId).filter(Boolean));
            const unreviewed = eligibleItems.find((e) => !reviewedItemIds.has(e.orderItemId));
            targetOrderItemId = unreviewed?.orderItemId ?? eligibleItems[0]!.orderItemId;
          }

          const prof = await tx
            .select({ displayName: profiles.displayName })
            .from(profiles)
            .where(eq(profiles.id, actorUserId))
            .limit(1);
          const authorName = prof[0]?.displayName?.trim() || "Verified Shopper";
          const now = new Date().toISOString();

          const existing = userReviews.find((r) => r.orderItemId === targetOrderItemId);
          if (existing) {
            await tx
              .update(productReviews)
              .set({ rating, comment, authorName, createdAt: now })
              .where(eq(productReviews.id, existing.id));
          } else {
            await tx.insert(productReviews).values({
              id: crypto.randomUUID(),
              productId,
              orderItemId: targetOrderItemId,
              userId: actorUserId,
              authorName,
              rating,
              comment,
              isHidden: false,
              createdAt: now,
            });
          }

          const agg = await tx
            .select({
              avgRating: sql<number>`COALESCE(ROUND(AVG(${productReviews.rating})::numeric, 1)::double precision, 0)`,
              cnt: sql<number>`COUNT(*)::int`,
            })
            .from(productReviews)
            .where(
              and(eq(productReviews.productId, productId), eq(productReviews.isHidden, false)),
            );
          const avgRating = Number(agg[0]?.avgRating ?? rating);
          const cnt = Number(agg[0]?.cnt ?? 1);

          await tx
            .update(products)
            .set({ rating: avgRating, reviewCount: cnt })
            .where(eq(products.id, productId));

          return { rating: avgRating, reviewCount: cnt, orderItemId: targetOrderItemId };
        });
        return { data: result, error: null };
      } catch (err) {
        return {
          data: null,
          error: { message: err instanceof Error ? err.message : "Could not save review." },
        };
      }
    }

    case "admin_upsert_category": {
      if (!isAdmin) {
        return { data: null, error: { message: "Administrator access required." } };
      }
      const id = String(args?._id ?? "")
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9-]/g, "");
      const name = String(args?._name ?? "").trim();
      const description = String(args?._description ?? "").trim();
      const image = String(args?._image ?? "").trim() || "/images/cat-electronics.jpg";
      const sortOrder = Number.isInteger(Number(args?._sort_order)) ? Number(args?._sort_order) : 0;
      const active = args?._active === undefined ? true : Boolean(args?._active);

      if (!id || id.length < 2 || id.length > 40) {
        return {
          data: null,
          error: { message: "Category slug must be 2-40 letters/numbers/dashes." },
        };
      }
      if (name.length < 2 || name.length > 80) {
        return { data: null, error: { message: "Category name must be 2-80 characters." } };
      }
      if (/^(javascript|vbscript|data:text\/html):/i.test(image)) {
        return { data: null, error: { message: "Invalid category image URL." } };
      }

      const existing = await db
        .select({ id: categories.id })
        .from(categories)
        .where(eq(categories.id, id))
        .limit(1);
      if (existing[0]) {
        await db
          .update(categories)
          .set({ name, description, image, sortOrder, active })
          .where(eq(categories.id, id));
      } else {
        await db.insert(categories).values({
          id,
          name,
          description,
          image,
          sortOrder,
          active,
          createdAt: new Date().toISOString(),
        });
      }
      return { data: { id }, error: null };
    }

    case "admin_delete_category": {
      if (!isAdmin) {
        return { data: null, error: { message: "Administrator access required." } };
      }
      const id = String(args?._id ?? "").trim();
      if (!id) return { data: null, error: { message: "Category ID is required." } };
      const inUse = await db
        .select({ id: products.id })
        .from(products)
        .where(eq(products.category, id))
        .limit(1);
      if (inUse[0]) {
        return {
          data: null,
          error: { message: "Cannot delete a category that has existing products." },
        };
      }
      await db.delete(categories).where(eq(categories.id, id));
      return { data: null, error: null };
    }

    default:
      return { data: null, error: { message: `Unknown RPC: ${fn}` } };
  }
}

function parseCookies(cookieHeader: string | null): Map<string, string> {
  const map = new Map<string, string>();
  if (!cookieHeader) return map;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    map.set(key, val);
  }
  return map;
}

export function extractPgTokenFromRequest(request: Request): string | null {
  const authHeader = request.headers.get("authorization") ?? "";
  if (authHeader.startsWith("Bearer ")) {
    const t = authHeader.slice(7).trim();
    if (t) return t;
  }
  const cookies = parseCookies(request.headers.get("cookie"));
  return cookies.get(PG_SESSION_COOKIE) ?? null;
}

export function buildPgSessionCookie(request: Request, token: string | null): string {
  const reqUrl = new URL(request.url);
  const proto = request.headers.get("x-forwarded-proto") ?? reqUrl.protocol.replace(":", "");
  const isHttps = proto === "https";
  const sameSite = isHttps ? "SameSite=None; Secure; Partitioned" : "SameSite=Lax";
  if (!token) {
    return `${PG_SESSION_COOKIE}=; HttpOnly; Path=/; ${sameSite}; Max-Age=0`;
  }
  return `${PG_SESSION_COOKIE}=${encodeURIComponent(token)}; HttpOnly; Path=/; ${sameSite}; Max-Age=604800`;
}

export async function getPgUploadedImage(objectPath: string) {
  await ensurePgSeeded();
  const rows = await db
    .select()
    .from(uploadedImages)
    .where(eq(uploadedImages.path, objectPath))
    .limit(1);
  return rows[0] ?? null;
}

export async function handlePgSupabaseRequest(request: Request): Promise<Response> {
  try {
    await ensurePgSeeded();
    const token = extractPgTokenFromRequest(request);
    const sessionInfo = await getPgSessionFromToken(token);
    const actor = sessionInfo && !sessionInfo.isRecovery ? sessionInfo.user : null;
    const body = (await request.json()) as Record<string, unknown>;
    const op = String(body.op ?? "");
    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip") ||
      "local";

    if (op === "auth.signInWithPassword") {
      if (await checkPgRateLimit(`login:${ip}`, 20, 5 * 60 * 1000)) {
        return Response.json(
          {
            data: { user: null, session: null },
            error: { message: "Too many login attempts. Please wait a few minutes." },
          },
          { status: 429 },
        );
      }
      const res = await pgSignInWithPassword(String(body.email ?? ""), String(body.password ?? ""));
      const headers = new Headers();
      if (!res.error && res.data.session?.access_token) {
        headers.set("set-cookie", buildPgSessionCookie(request, res.data.session.access_token));
      }
      return Response.json(res, { headers });
    }

    if (op === "auth.signUp") {
      if (await checkPgRateLimit(`signup:${ip}`, 30, 10 * 60 * 1000)) {
        return Response.json({
          data: { user: null, session: null },
          error: { message: "Too many sign-ups right now. Please try again in a few minutes." },
        });
      }
      const password = String(body.password ?? "");
      const parsed = passwordSchema.safeParse(password);
      if (!parsed.success) {
        return Response.json({
          data: { user: null, session: null },
          error: { message: parsed.error.issues[0]?.message ?? "Choose a stronger password." },
        });
      }
      const settings = await db.select().from(appSettings).where(eq(appSettings.id, true)).limit(1);
      const requireConfirmation = Boolean(settings[0]?.requireEmailConfirmation ?? false);
      const created = await pgCreateUser({
        email: String(body.email ?? ""),
        password,
        displayName: String(body.displayName ?? ""),
        role: String(body.role ?? "customer"),
        emailConfirm: !requireConfirmation,
      });
      if (created.error) {
        return Response.json({ data: { user: null, session: null }, error: created.error });
      }

      if (requireConfirmation && created.data.user) {
        const verifyToken = await pgCreateEmailVerificationToken(created.data.user.id);
        const origin = new URL(request.url).origin;
        await sendRegistrationConfirmationEmail({
          email: created.data.user.email,
          name: String(created.data.user.user_metadata?.display_name ?? ""),
          confirmPath: `/verify-email?token=${verifyToken}`,
          origin,
        });
        return Response.json({
          data: { user: created.data.user, session: null },
          error: null,
        });
      }

      const signedIn = await pgSignInWithPassword(String(body.email ?? ""), password);
      const headers = new Headers();
      if (!signedIn.error && signedIn.data.session?.access_token) {
        headers.set(
          "set-cookie",
          buildPgSessionCookie(request, signedIn.data.session.access_token),
        );
      }
      return Response.json(signedIn, { headers });
    }

    if (op === "auth.getSession") {
      if (!actor || !token) {
        return Response.json({ data: { session: null }, error: null });
      }
      return Response.json({
        data: {
          session: { access_token: token, token_type: "bearer", user: publicUser(actor) },
        },
        error: null,
      });
    }

    if (op === "auth.getUser") {
      if (!actor) {
        return Response.json({ data: { user: null }, error: null });
      }
      return Response.json({ data: { user: publicUser(actor) }, error: null });
    }

    if (op === "auth.signOut") {
      if (token) {
        await db.delete(sessions).where(eq(sessions.tokenHash, sha256Hex(token)));
      }
      return Response.json(
        { error: null },
        { headers: { "set-cookie": buildPgSessionCookie(request, null) } },
      );
    }

    if (op === "auth.updateUser") {
      const targetActor = sessionInfo?.user ?? null;
      if (!targetActor || !token) {
        return Response.json({ data: { user: null }, error: { message: "Not authenticated" } });
      }
      let nextActor = targetActor;
      const headers = new Headers();
      if (typeof body.password === "string" && body.password.length > 0) {
        const parsed = passwordSchema.safeParse(body.password);
        if (!parsed.success) {
          return Response.json({
            data: { user: null },
            error: { message: parsed.error.issues[0]?.message ?? "Choose a stronger password." },
          });
        }
        const tokenHash = sha256Hex(token);
        if (!sessionInfo?.isRecovery) {
          if (typeof body.current_password !== "string" || !body.current_password) {
            return Response.json({
              data: { user: null },
              error: { message: "Enter your current password." },
            });
          }
          const ok = await verifyPassword(body.current_password, targetActor.password_hash);
          if (!ok) {
            return Response.json({
              data: { user: null },
              error: { message: "Your current password is incorrect." },
            });
          }
        }
        const nextHash = await hashPassword(parsed.data);
        await db.transaction(async (tx) => {
          await tx
            .update(users)
            .set({ passwordHash: nextHash })
            .where(eq(users.id, targetActor.id));
          await tx
            .update(sessions)
            .set({ isRecovery: false })
            .where(eq(sessions.tokenHash, tokenHash));
          await tx
            .delete(sessions)
            .where(
              and(eq(sessions.userId, targetActor.id), sql`${sessions.tokenHash} <> ${tokenHash}`),
            );
        });
        nextActor = { ...targetActor, password_hash: nextHash };
        if (sessionInfo?.isRecovery) {
          headers.set("set-cookie", buildPgSessionCookie(request, token));
        }
        void sendPasswordChangedEmail({ email: targetActor.email }).catch(() => undefined);
      }
      return Response.json({ data: { user: publicUser(nextActor) }, error: null }, { headers });
    }

    if (op === "auth.resetPasswordForEmail") {
      if (await checkPgRateLimit(`reset:${ip}`, 10, 15 * 60 * 1000)) {
        return Response.json({
          data: null,
          error: { message: "Too many requests. Rate limit exceeded." },
        });
      }
      const email = String(body.email ?? "").trim();
      const { rawToken } = await pgCreatePasswordResetTokenForEmail(email);
      let emailStatus: EmailSendResult["status"] = "not_configured";
      if (rawToken) {
        const origin = new URL(request.url).origin;
        const sent = await sendPasswordResetEmail({
          email,
          resetPath: `/reset-password?token=${rawToken}`,
          origin,
        });
        emailStatus = sent.status;
      }
      return Response.json({ data: { emailStatus }, error: null });
    }

    if (op === "auth.verifyRecoveryToken") {
      const res = await pgVerifyPasswordResetToken(String(body.token ?? ""));
      const headers = new Headers();
      if (!res.error && res.data.session?.access_token) {
        headers.set("set-cookie", buildPgSessionCookie(request, res.data.session.access_token));
      }
      return Response.json(res, { headers });
    }

    if (op === "query") {
      const res = await executePgQuery(body.payload as MockQueryPayload, actor?.id ?? null);
      return Response.json(res);
    }

    if (op === "rpc") {
      const res = await executePgRpc(
        String(body.fn ?? ""),
        (body.args as Record<string, unknown>) ?? {},
        actor?.id ?? null,
      );
      return Response.json(res);
    }

    if (op === "storage.upload") {
      if (!actor) {
        return Response.json({ data: null, error: { message: "Unauthorized" } });
      }
      const role = await getPgUserRole(actor.id);
      const isAdmin = role === "admin";
      const activeMerchant = await db
        .select({ id: merchants.id })
        .from(merchants)
        .where(
          and(
            eq(merchants.ownerUserId, actor.id),
            eq(merchants.approved, true),
            eq(merchants.status, "active"),
          ),
        )
        .limit(1);
      if (!isAdmin && !activeMerchant[0]) {
        return Response.json({
          data: null,
          error: { message: "Only active merchants and administrators can upload photos." },
        });
      }
      const objectPath = String(body.path ?? "");
      if (
        !objectPath ||
        objectPath.includes("..") ||
        !objectPath.startsWith(`${actor.id}/`) ||
        !/^[a-zA-Z0-9_-]+\/[a-zA-Z0-9._-]+$/.test(objectPath)
      ) {
        return Response.json({
          data: null,
          error: { message: "Permission denied for target upload path." },
        });
      }
      const dataUrl = String(body.dataUrl ?? "");
      const validated = validateImagePayload(dataUrl);
      if ("error" in validated) {
        return Response.json({ data: null, error: { message: validated.error } });
      }
      await db
        .insert(uploadedImages)
        .values({
          path: objectPath,
          ownerUserId: actor.id,
          mimeType: validated.mime,
          dataUrl,
          byteLength: validated.byteLength,
          createdAt: new Date().toISOString(),
        })
        .onConflictDoUpdate({
          target: uploadedImages.path,
          set: {
            mimeType: validated.mime,
            dataUrl,
            byteLength: validated.byteLength,
          },
        });
      return Response.json({ data: { path: objectPath }, error: null });
    }

    if (op === "storage.createSignedUrl") {
      const objectPath = String(body.path ?? "");
      const img = await getPgUploadedImage(objectPath);
      if (!img) {
        return Response.json({ data: null, error: { message: "Object not found" } });
      }
      return Response.json({ data: { signedUrl: img.dataUrl }, error: null });
    }

    return Response.json({ error: { message: "Unsupported operation" } }, { status: 400 });
  } catch (err) {
    console.error("[pgStore] request error", err);
    return Response.json(
      { error: { message: err instanceof Error ? err.message : "Database request error" } },
      { status: 500 },
    );
  }
}

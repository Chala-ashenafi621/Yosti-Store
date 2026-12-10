import crypto from "node:crypto";
import { promisify } from "node:util";
import bcrypt from "bcryptjs";
import { categories as allCategories, isValidCategory } from "@/data/categories";
import { merchants as seedMerchants, stores as seedStores } from "@/data/merchants";
import { getInitialProducts } from "@/data/products";
import { passwordSchema } from "@/services/authRules";
import { shippingFor } from "@/services/orderService";
import {
  closeAuthDbForTest,
  dbClearSessionRecovery,
  dbConsumeResetToken,
  dbDeleteSession,
  dbFindSession,
  dbFindUserByEmail,
  dbFindUserById,
  dbInsertNewUser,
  dbInsertResetToken,
  dbInsertSession,
  dbRevokeUserSessions,
  dbSaveMarketplaceSnapshot,
  dbSetUserRole,
  dbSyncProfile,
  dbUpdateUserEmail,
  dbUpdateUserPasswordHash,
  getOrCreatePersistentSessionSecret,
  seedAndMigrateAuthState,
  type MarketplaceSnapshot,
  type PersistedUserRow,
} from "./authDb.server";
import type { Database } from "./types";

const scryptAsync = promisify(crypto.scrypt);
const BCRYPT_ROUNDS = 12;
// Precomputed valid 12-round bcrypt hash of random bytes used only for constant-time rejection when no hash exists.
const DUMMY_BCRYPT_HASH = "$2b$12$C6UzMDM.H6dfI/f/IKxGhu6y6v9eC1i9Q0g4d8U7K2S0qL2vY7Q9m";

type Tables = Database["public"]["Tables"];
type AppRole = Database["public"]["Enums"]["app_role"];

export const ADMIN_ACCOUNT_EMAIL = "chalaashenafi5@gmail.com";
export const MERCHANT_ACCOUNT_EMAIL = "yosti829@gmail.com";
export const MOCK_SESSION_COOKIE = "storeifly_mock_session";

const ADMIN_USER_ID = "00000000-0000-4000-8000-000000000001";
const MERCHANT_USER_ID = "00000000-0000-4000-8000-000000000002";

export type MockUserRecord = PersistedUserRow;

export type MockProductReview = {
  id: string;
  product_id: string;
  order_item_id: string | null;
  user_id: string;
  author_name: string;
  rating: number;
  comment: string;
  is_hidden: boolean;
  moderated_at: string | null;
  moderated_by: string | null;
  moderation_reason: string | null;
  created_at: string;
};

export type MockNotification = {
  id: string;
  user_id: string;
  type: string;
  title: string;
  body: string;
  link: string;
  metadata: Record<string, unknown>;
  dedupe_key: string | null;
  is_read: boolean;
  is_dismissed: boolean;
  created_at: string;
  read_at: string | null;
};

export type MockConversation = {
  id: string;
  type: "merchant_admin" | "merchant_general" | "customer_complaint" | "product_inquiry";
  merchant_id: string | null;
  customer_user_id: string | null;
  product_id: string | null;
  order_id: string | null;
  title: string;
  last_message_at: string | null;
  last_message_preview: string;
  created_at: string;
  updated_at: string;
};

export type MockConversationParticipant = {
  conversation_id: string;
  user_id: string;
  role_in_thread: string;
  last_read_at: string | null;
  joined_at: string;
};

export type MockMessage = {
  id: string;
  conversation_id: string;
  sender_user_id: string;
  sender_role: string;
  sender_name: string;
  body: string;
  is_hidden: boolean;
  moderated_at: string | null;
  moderated_by: string | null;
  moderation_reason: string | null;
  created_at: string;
  updated_at: string;
};

export type MockMessageRead = {
  message_id: string;
  user_id: string;
  read_at: string;
};

export type MockModerationReport = {
  id: string;
  reporter_user_id: string;
  target_user_id: string | null;
  conversation_id: string | null;
  message_id: string | null;
  reason: string;
  details: string;
  status: "pending" | "reviewed" | "dismissed";
  created_at: string;
  resolved_at: string | null;
  resolved_by: string | null;
};

export type MockModerationAction = {
  id: string;
  target_user_id: string | null;
  merchant_id: string | null;
  conversation_id: string | null;
  message_id: string | null;
  review_id: string | null;
  report_id: string | null;
  action_type: string;
  reason: string;
  duration_hours: number | null;
  expires_at: string | null;
  actor_admin_id: string;
  created_at: string;
};

export type MockUserModeration = {
  account_status: "active" | "suspended" | "banned";
  suspended_until: string | null;
  ban_reason: string | null;
  chat_restricted: boolean;
};

export interface MockDb {
  users: MockUserRecord[];
  userModeration: Map<string, MockUserModeration>;
  rateLimits: Map<string, number[]>;
  profiles: Tables["profiles"]["Row"][];
  user_roles: Tables["user_roles"]["Row"][];
  merchants: Tables["merchants"]["Row"][];
  stores: Tables["stores"]["Row"][];
  products: Tables["products"]["Row"][];
  product_reviews: MockProductReview[];
  orders: Tables["orders"]["Row"][];
  order_items: Tables["order_items"]["Row"][];
  order_events: Tables["order_events"]["Row"][];
  wishlists: Tables["wishlists"]["Row"][];
  app_settings: Tables["app_settings"]["Row"];
  merchant_notifications: Tables["merchant_notifications"]["Row"][];
  notifications: MockNotification[];
  conversations: MockConversation[];
  conversation_participants: MockConversationParticipant[];
  messages: MockMessage[];
  message_reads: MockMessageRead[];
  moderation_reports: MockModerationReport[];
  moderation_actions: MockModerationAction[];
  newsletter_subscribers: { email: string; subscribed_at: string }[];
  storage: Map<string, string>;
}

const GLOBAL_DB_KEY = "__storeiflyMockDb__";

function getSessionSecret(): string {
  return getOrCreatePersistentSessionSecret();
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

function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}

function createInitialDb(): MockDb {
  const now = new Date().toISOString();

  const users: MockUserRecord[] = [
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

  const profiles: Tables["profiles"]["Row"][] = users.map((u) => ({
    id: u.id,
    display_name: u.display_name,
    email: u.email,
    created_at: u.created_at,
    preferences: {},
    preferred_language: null,
  }));

  const user_roles: Tables["user_roles"]["Row"][] = [
    { id: "00000000-0000-4000-8000-000000000101", user_id: ADMIN_USER_ID, role: "admin" },
    { id: "00000000-0000-4000-8000-000000000102", user_id: MERCHANT_USER_ID, role: "merchant" },
  ];

  const merchants: Tables["merchants"]["Row"][] = [
    {
      id: "m-yosti-store",
      owner_user_id: MERCHANT_USER_ID,
      owner_name: "Yosti Store",
      email: MERCHANT_ACCOUNT_EMAIL,
      categories: ["electronics", "fashion", "home", "beauty", "sports"],
      status: "active",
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

  const stores: Tables["stores"]["Row"][] = [
    {
      merchant_id: "m-yosti-store",
      name: "Yosti Store",
      description:
        "Ethiopia's curated multi-vendor marketplace destination for electronics, fashion, homeware and more.",
      logo: "/images/yosti-store-logo.jpg",
      email: MERCHANT_ACCOUNT_EMAIL,
      phone: "+251 911 000 000",
      city: "Addis Ababa",
      status: "active",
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

  const products: Tables["products"]["Row"][] = getInitialProducts().map((p) => ({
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
    approval_status: "approved",
    approval_note: null,
    submitted_at: p.createdAt,
    reviewed_at: p.createdAt,
    reviewed_by: ADMIN_USER_ID,
    source: p.source,
  }));

  const defaultSnapshot: MarketplaceSnapshot = {
    merchants,
    stores,
    products,
    orders: [],
    order_items: [],
    order_events: [],
    wishlists: [],
    app_settings: {
      id: true,
      require_email_confirmation: false,
      updated_at: now,
      updated_by: null,
    },
    merchant_notifications: [],
    newsletter_subscribers: [],
  };

  const hydrated = seedAndMigrateAuthState({
    users,
    profiles,
    user_roles,
    snapshot: defaultSnapshot,
  });

  return {
    users: hydrated.users,
    userModeration: new Map(),
    rateLimits: new Map(),
    profiles: hydrated.profiles,
    user_roles: hydrated.user_roles,
    merchants: hydrated.snapshot.merchants,
    stores: hydrated.snapshot.stores,
    products: hydrated.snapshot.products.map((p) => ({
      ...p,
      approval_status: p.approval_status ?? "approved",
      approval_note: p.approval_note ?? null,
      submitted_at: p.submitted_at ?? p.created_at,
      reviewed_at: p.reviewed_at ?? null,
      reviewed_by: p.reviewed_by ?? null,
    })),
    product_reviews: [],
    orders: hydrated.snapshot.orders,
    order_items: hydrated.snapshot.order_items,
    order_events: hydrated.snapshot.order_events,
    wishlists: hydrated.snapshot.wishlists,
    app_settings: hydrated.snapshot.app_settings,
    merchant_notifications: hydrated.snapshot.merchant_notifications,
    notifications: [],
    conversations: [],
    conversation_participants: [],
    messages: [],
    message_reads: [],
    moderation_reports: [],
    moderation_actions: [],
    newsletter_subscribers: hydrated.snapshot.newsletter_subscribers,
    storage: new Map(),
  };
}

function persistMarketplaceState(db: MockDb) {
  dbSaveMarketplaceSnapshot({
    merchants: db.merchants,
    stores: db.stores,
    products: db.products,
    orders: db.orders,
    order_items: db.order_items,
    order_events: db.order_events,
    wishlists: db.wishlists,
    app_settings: db.app_settings,
    merchant_notifications: db.merchant_notifications,
    newsletter_subscribers: db.newsletter_subscribers,
  });
}

export function subscribeMockNewsletter(
  emailInput: string,
): { ok: true; alreadySubscribed: boolean } | { ok: false; error: string } {
  const email = emailInput.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, error: "Please enter a valid email address." };
  }
  const db = getMockDb();
  if (db.newsletter_subscribers.some((s) => s.email === email)) {
    return { ok: true, alreadySubscribed: true };
  }
  db.newsletter_subscribers.push({ email, subscribed_at: new Date().toISOString() });
  persistMarketplaceState(db);
  return { ok: true, alreadySubscribed: false };
}

export function getMockDb(): MockDb {
  const g = globalThis as Record<string, unknown>;
  if (!g[GLOBAL_DB_KEY]) {
    g[GLOBAL_DB_KEY] = createInitialDb();
  }
  return g[GLOBAL_DB_KEY] as MockDb;
}

export function resetMockDbForTest() {
  const g = globalThis as Record<string, unknown>;
  delete g[GLOBAL_DB_KEY];
  closeAuthDbForTest();
}

function toBase64Url(input: string): string {
  return Buffer.from(input, "utf8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function signTokenParts(headerAndPayload: string): string {
  return crypto
    .createHmac("sha256", getSessionSecret())
    .update(headerAndPayload, "utf8")
    .digest("base64url");
}

function issueToken(
  user: MockUserRecord,
  ttlSeconds = 60 * 60 * 24 * 7,
  isRecovery = false,
): string {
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
  const sig = signTokenParts(body);
  const token = `${body}.${sig}`;
  dbInsertSession({
    token_hash: sha256Hex(token),
    user_id: user.id,
    expires_at: Date.now() + ttlSeconds * 1000,
    is_recovery: isRecovery ? 1 : 0,
    created_at: new Date().toISOString(),
  });
  return token;
}

export function revokeUserSessions(userId: string, exceptToken?: string | null) {
  dbRevokeUserSessions(userId, exceptToken ? sha256Hex(exceptToken) : null);
}

export function getUserRole(db: MockDb, userId: string): AppRole {
  const roles = db.user_roles.filter((r) => r.user_id === userId).map((r) => r.role);
  if (roles.includes("admin")) return "admin";
  if (roles.includes("merchant")) return "merchant";
  return "customer";
}

export function resolveMockUserRestriction(db: MockDb, userId: string): string | null {
  const mod = db.userModeration.get(userId);
  if (!mod || mod.account_status === "active") return null;
  if (mod.account_status === "banned") {
    return mod.ban_reason
      ? `Your account is banned: ${mod.ban_reason}`
      : "Your account has been permanently banned by an administrator.";
  }
  if (mod.account_status === "suspended") {
    if (mod.suspended_until) {
      const expiresMs = new Date(mod.suspended_until).getTime();
      if (Number.isFinite(expiresMs) && expiresMs <= Date.now()) {
        mod.account_status = "active";
        mod.suspended_until = null;
        return null;
      }
    }
    return mod.ban_reason
      ? `Your account is suspended: ${mod.ban_reason}`
      : "Your account is temporarily suspended by an administrator.";
  }
  return null;
}

export function getSessionFromToken(
  token?: string | null,
): { user: MockUserRecord; isRecovery: boolean } | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [header, payload, sig] = parts;
  if (!header || !payload || !sig) return null;
  const expectedSig = signTokenParts(`${header}.${payload}`);
  const sigBuf = Buffer.from(sig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  const db = getMockDb();
  const tokenHash = sha256Hex(token);
  const entry = dbFindSession(tokenHash);
  if (!entry) return null;
  if (Date.now() >= entry.expires_at) {
    dbDeleteSession(tokenHash);
    return null;
  }
  const user = dbFindUserById(entry.user_id);
  if (!user) return null;
  if (resolveMockUserRestriction(db, user.id)) return null;
  return { user, isRecovery: entry.is_recovery === 1 };
}

export function getUserFromToken(token?: string | null): MockUserRecord | null {
  const session = getSessionFromToken(token);
  // Recovery sessions from a password-reset link may ONLY complete auth.updateUser.
  if (!session || session.isRecovery) return null;
  return session.user;
}

function publicUser(u: MockUserRecord) {
  const db = getMockDb();
  const mod = db.userModeration.get(u.id);
  return {
    id: u.id,
    email: u.email,
    created_at: u.created_at,
    identities: [{ id: u.id }],
    user_metadata: {
      display_name: u.display_name,
      has_password: Boolean(u.password_hash),
      google_linked: false,
      account_status: mod?.account_status ?? "active",
      suspended_until: mod?.suspended_until ?? null,
      ban_reason: mod?.ban_reason ?? null,
      chat_restricted: Boolean(mod?.chat_restricted),
    },
  };
}

export async function mockCreateUser(params: {
  email: string;
  password: string;
  displayName?: string;
  role?: string;
}) {
  const db = getMockDb();
  const email = params.email.trim().toLowerCase();
  if (dbFindUserByEmail(email)) {
    return {
      data: { user: null },
      error: { message: "User already registered" },
    };
  }
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const displayName = (params.displayName ?? "").trim() || email.split("@")[0] || "User";
  const requestedRole = params.role;
  // Never allow public admin signup; only customer or merchant.
  const assignedRole: AppRole = requestedRole === "merchant" ? "merchant" : "customer";
  const password_hash = await hashPassword(params.password);

  const user: MockUserRecord = {
    id,
    email,
    password_hash,
    display_name: displayName,
    created_at: now,
  };
  const profile: Tables["profiles"]["Row"] = {
    id,
    display_name: displayName,
    email,
    created_at: now,
    preferences: {},
    preferred_language: null,
  };
  const roleRow: Tables["user_roles"]["Row"] = {
    id: crypto.randomUUID(),
    user_id: id,
    role: assignedRole,
  };

  dbInsertNewUser({ user, profile, roleRow });
  db.users.push(user);
  db.profiles.push(profile);
  db.user_roles.push(roleRow);

  if (assignedRole === "merchant") {
    const mid = "m-" + id.replaceAll("-", "");
    db.merchants.push({
      id: mid,
      owner_user_id: id,
      owner_name: displayName,
      email,
      categories: [],
      status: "suspended",
      approved: false,
      review_status: "pending",
      reviewed_at: null,
      review_round: 0,
      joined_at: now,
    });
    db.stores.push({
      merchant_id: mid,
      name: `${displayName}'s Store`,
      description: "New Yosti Store merchant awaiting approval.",
      logo: "/images/yosti-store-logo.jpg",
      email,
      phone: "+251 911 000 000",
      city: "Addis Ababa",
      status: "suspended",
      is_main: false,
    });
    persistMarketplaceState(db);
  }

  return { data: { user: publicUser(user) }, error: null };
}

export async function mockSignInWithPassword(email: string, password: string) {
  const db = getMockDb();
  const user = dbFindUserByEmail(email);
  const valid = await verifyPassword(password, user?.password_hash ?? null);
  if (!user || !valid) {
    return {
      data: { user: null, session: null },
      error: { message: "Invalid email or password." },
    };
  }
  const restriction = resolveMockUserRestriction(db, user.id);
  if (restriction) {
    return {
      data: { user: null, session: null },
      error: { message: restriction },
    };
  }
  const access_token = issueToken(user);
  const pub = publicUser(user);
  return {
    data: {
      user: pub,
      session: { access_token, token_type: "bearer", user: pub },
    },
    error: null,
  };
}

export function createPasswordResetTokenForEmail(email: string): { rawToken: string | null } {
  getMockDb();
  const user = dbFindUserByEmail(email);
  if (!user) return { rawToken: null };
  const rawToken = crypto.randomBytes(32).toString("hex");
  dbInsertResetToken({
    token_hash: sha256Hex(rawToken),
    user_id: user.id,
    expires_at: Date.now() + 15 * 60 * 1000,
    used: 0,
    created_at: new Date().toISOString(),
  });
  return { rawToken };
}

export function verifyPasswordResetToken(rawToken: string) {
  getMockDb();
  const trimmed = rawToken.trim();
  if (!trimmed || trimmed.length < 32) {
    return {
      data: { user: null, session: null },
      error: { message: "Invalid or expired reset link." },
    };
  }
  const entry = dbConsumeResetToken(sha256Hex(trimmed));
  if (!entry) {
    return {
      data: { user: null, session: null },
      error: { message: "Invalid or expired reset link." },
    };
  }
  const user = dbFindUserById(entry.user_id);
  if (!user) {
    return {
      data: { user: null, session: null },
      error: { message: "Account not found." },
    };
  }
  // Issue a short-lived 15-minute recovery session token.
  const access_token = issueToken(user, 15 * 60, true);
  const pub = publicUser(user);
  return {
    data: {
      user: pub,
      session: { access_token, token_type: "bearer", user: pub },
    },
    error: null,
  };
}

export function resolveExistingOwnerUserId(target: "admin" | "merchant"): string | null {
  const db = getMockDb();
  if (target === "admin") {
    const roleRow = db.user_roles.find((r) => r.role === "admin");
    if (roleRow) return roleRow.user_id;
    return db.users.find((u) => u.id === ADMIN_USER_ID)?.id ?? null;
  }
  const mainStore = db.stores.find((s) => s.is_main);
  if (mainStore) {
    const mainMerchant = db.merchants.find((m) => m.id === mainStore.merchant_id);
    if (mainMerchant?.owner_user_id) return mainMerchant.owner_user_id;
  }
  const roleRow = db.user_roles.find((r) => r.role === "merchant");
  if (roleRow) return roleRow.user_id;
  return db.users.find((u) => u.id === MERCHANT_USER_ID)?.id ?? null;
}

export async function updateUserCredentialsById(
  userId: string,
  opts: { email?: string; password?: string },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const db = getMockDb();
  const dbUser = dbFindUserById(userId);
  if (!dbUser) return { ok: false, error: "User not found." };
  const memUser = db.users.find((u) => u.id === userId);

  let changed = false;
  let marketplaceChanged = false;
  if (opts.email !== undefined) {
    const nextEmail = opts.email.trim().toLowerCase();
    if (!nextEmail) return { ok: false, error: "Enter a valid email address." };
    const existingWithEmail = dbFindUserByEmail(nextEmail);
    if (existingWithEmail && existingWithEmail.id !== userId) {
      return { ok: false, error: "That email address is already registered to another account." };
    }
    const prevEmail = dbUser.email.toLowerCase();
    if (nextEmail !== prevEmail) {
      dbUpdateUserEmail(userId, nextEmail);
      if (memUser) memUser.email = nextEmail;
      const profile = db.profiles.find((p) => p.id === userId);
      if (profile) profile.email = nextEmail;
      for (const m of db.merchants) {
        if (m.owner_user_id === userId) {
          m.email = nextEmail;
          marketplaceChanged = true;
          const store = db.stores.find((s) => s.merchant_id === m.id);
          if (store && store.email.toLowerCase() === prevEmail) {
            store.email = nextEmail;
          }
        }
      }
      changed = true;
    }
  }

  if (opts.password !== undefined) {
    const nextHash = await hashPassword(opts.password);
    dbUpdateUserPasswordHash(userId, nextHash);
    if (memUser) memUser.password_hash = nextHash;
    changed = true;
  }

  if (marketplaceChanged) {
    persistMarketplaceState(db);
  }
  if (changed) {
    revokeUserSessions(userId);
  }
  return { ok: true };
}

export async function setUserPasswordById(userId: string, newPassword: string): Promise<boolean> {
  const res = await updateUserCredentialsById(userId, { password: newPassword });
  return res.ok;
}

export function getMockAdminRecoveryStatus() {
  const db = getMockDb();
  const adminId = resolveExistingOwnerUserId("admin");
  const merchantId = resolveExistingOwnerUserId("merchant");
  const admin = adminId ? dbFindUserById(adminId) : undefined;
  const merchant = merchantId ? dbFindUserById(merchantId) : undefined;
  const hasRecoverySecret = Boolean(process.env.ADMIN_RECOVERY_SECRET?.trim());
  const canClaimAdmin = Boolean(admin && admin.password_hash === null && !hasRecoverySecret);
  return {
    canClaimAdmin,
    hasRecoverySecret,
    adminEmail:
      admin?.email ?? db.users.find((u) => u.id === adminId)?.email ?? ADMIN_ACCOUNT_EMAIL,
    merchantEmail:
      merchant?.email ?? db.users.find((u) => u.id === merchantId)?.email ?? MERCHANT_ACCOUNT_EMAIL,
  };
}

export interface MockFilter {
  op: "eq" | "gte" | "in";
  column: string;
  value: unknown;
}

export interface MockQueryPayload {
  table: string;
  action: "select" | "insert" | "update" | "delete";
  selectCols?: string;
  count?: "exact";
  head?: boolean;
  values?: Record<string, unknown> | Record<string, unknown>[];
  filters: MockFilter[];
  order?: { column: string; ascending: boolean } | null;
  limitCount?: number | null;
  singleMode?: "single" | "maybeSingle" | null;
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

function validateProductFields(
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
  merchant: Tables["merchants"]["Row"] | undefined,
  enforceMerchantCategory: boolean,
): string | null {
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
  if (!isValidCategory(candidate.category)) return "Choose a valid category.";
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

export function executeMockQuery(
  payload: MockQueryPayload,
  actorUserId: string | null,
  bypassRls = false,
): { data: unknown; error: { message: string } | null; count?: number | null } {
  const db = getMockDb();
  const isAdmin = bypassRls || (actorUserId ? getUserRole(db, actorUserId) === "admin" : false);
  const myMerchantIds = new Set(
    actorUserId ? db.merchants.filter((m) => m.owner_user_id === actorUserId).map((m) => m.id) : [],
  );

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
        const orderById = new Map(db.orders.map((o) => [o.id, o]));
        const stats = new Map<string, { units_sold: number; units_delivered: number }>();
        for (const oi of db.order_items) {
          const ord = orderById.get(oi.order_id);
          if (ord?.status === "cancelled") continue;
          if (oi.status === "pending" || oi.status === "rejected" || oi.status === "cancelled") {
            continue;
          }
          const cur = stats.get(oi.product_id) ?? { units_sold: 0, units_delivered: 0 };
          cur.units_sold += oi.quantity;
          if (oi.status === "delivered") cur.units_delivered += oi.quantity;
          stats.set(oi.product_id, cur);
        }
        source = db.products
          .filter((p) => {
            if (isAdmin) return true;
            if (myMerchantIds.has(p.merchant_id)) return true;
            return p.status === "active" && (p.approval_status ?? "approved") === "approved";
          })
          .map((p) => ({
            ...p,
            ...(stats.get(p.id) ?? { units_sold: 0, units_delivered: 0 }),
          })) as unknown as Record<string, unknown>[];
        break;
      }
      case "product_reviews": {
        source = db.product_reviews
          .filter((r) => isAdmin || !r.is_hidden)
          .map((r) => ({
            ...r,
            moderation_reason: isAdmin ? r.moderation_reason : null,
          })) as unknown as Record<string, unknown>[];
        break;
      }
      case "merchants": {
        source = db.merchants.map((m) => {
          const clone: Record<string, unknown> = { ...m };
          if (!isAdmin && !bypassRls && (!actorUserId || m.owner_user_id !== actorUserId)) {
            delete clone.email;
          }
          return clone;
        });
        break;
      }
      case "stores":
        source = db.stores as unknown as Record<string, unknown>[];
        break;
      case "profiles": {
        if (!actorUserId && !bypassRls) return finalize([]);
        source = db.profiles.filter((p) => isAdmin || p.id === actorUserId) as unknown as Record<
          string,
          unknown
        >[];
        break;
      }
      case "user_roles": {
        if (!actorUserId && !bypassRls) return finalize([]);
        source = db.user_roles.filter(
          (r) => isAdmin || r.user_id === actorUserId,
        ) as unknown as Record<string, unknown>[];
        break;
      }
      case "orders": {
        if (!actorUserId && !bypassRls) return finalize([]);
        const visibleOrders = db.orders.filter((o) => {
          if (isAdmin || o.user_id === actorUserId) return true;
          return db.order_items.some(
            (i) => i.order_id === o.id && myMerchantIds.has(i.merchant_id),
          );
        });
        source = visibleOrders.map((o) => {
          const row: Record<string, unknown> = { ...o };
          if (payload.selectCols?.includes("order_items")) {
            row.order_items = db.order_items.filter(
              (i) =>
                i.order_id === o.id &&
                (isAdmin || o.user_id === actorUserId || myMerchantIds.has(i.merchant_id)),
            );
          }
          return row;
        });
        break;
      }
      case "order_items": {
        if (!actorUserId && !bypassRls) return finalize([]);
        source = db.order_items.filter((i) => {
          if (isAdmin || myMerchantIds.has(i.merchant_id)) return true;
          const ord = db.orders.find((o) => o.id === i.order_id);
          return ord?.user_id === actorUserId;
        }) as unknown as Record<string, unknown>[];
        break;
      }
      case "order_events": {
        if (!actorUserId && !bypassRls) return finalize([]);
        source = db.order_events.filter((ev) => {
          if (isAdmin) return true;
          const ord = db.orders.find((o) => o.id === ev.order_id);
          if (!ord) return false;
          if (ord.user_id === actorUserId) return true;
          const involvesMerchant = db.order_items.some(
            (i) => i.order_id === ev.order_id && myMerchantIds.has(i.merchant_id),
          );
          if (!involvesMerchant) return false;
          if (!ev.order_item_id) return true;
          const item = db.order_items.find((i) => i.id === ev.order_item_id);
          return Boolean(item && myMerchantIds.has(item.merchant_id));
        }) as unknown as Record<string, unknown>[];
        break;
      }
      case "wishlists": {
        if (!actorUserId && !bypassRls) return finalize([]);
        source = db.wishlists.filter(
          (w) => isAdmin || w.user_id === actorUserId,
        ) as unknown as Record<string, unknown>[];
        break;
      }
      case "app_settings": {
        if (!isAdmin) return finalize([]);
        source = [db.app_settings as unknown as Record<string, unknown>];
        break;
      }
      case "merchant_notifications": {
        if (!isAdmin) return finalize([]);
        source = db.merchant_notifications as unknown as Record<string, unknown>[];
        break;
      }
      case "categories": {
        source = allCategories.map((c, idx) => ({
          id: c.id,
          name: c.name,
          description: c.description,
          image: c.image,
          sort_order: idx,
          active: true,
          created_at: new Date(0).toISOString(),
          updated_at: new Date(0).toISOString(),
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
      const actorMerchant = actorUserId
        ? db.merchants.find((m) => m.owner_user_id === actorUserId)
        : undefined;

      for (const r of rows) {
        const requestedMid = String(r.merchant_id ?? "").trim();
        let merchant: Tables["merchants"]["Row"] | undefined;
        let merchantId = "";

        if (isAdmin) {
          merchantId = requestedMid;
          merchant = db.merchants.find((m) => m.id === merchantId);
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
        const validationError = validateProductFields(candidate, merchant, !isAdmin);
        if (validationError) {
          return { data: null, error: { message: validationError } };
        }
        if (db.products.some((p) => p.sku.toLowerCase() === sku.toLowerCase())) {
          return {
            data: null,
            error: { message: "duplicate key value violates products_sku_key" },
          };
        }
        const now = new Date().toISOString();
        const approvalStatus = isAdmin ? "approved" : "pending";
        const created: Tables["products"]["Row"] = {
          id: String(r.id ?? `pm-${crypto.randomUUID().slice(0, 8)}`),
          name: candidate.name,
          description: candidate.description,
          price: candidate.price,
          original_price: candidate.original_price,
          category: candidate.category,
          image: candidate.image,
          images:
            Array.isArray(r.images) && r.images.length ? (r.images as string[]) : [candidate.image],
          rating: 0,
          review_count: 0,
          stock: candidate.stock,
          sku,
          merchant_id: merchantId,
          featured: Boolean(r.featured ?? false),
          tags: Array.isArray(r.tags) ? (r.tags as string[]) : [],
          created_at: now,
          status: candidate.status as "active" | "draft",
          approval_status: approvalStatus,
          approval_note: null,
          submitted_at: now,
          reviewed_at: isAdmin ? now : null,
          reviewed_by: isAdmin ? actorUserId : null,
          source: isAdmin ? String(r.source ?? "merchant") : "merchant",
        };
        db.products.unshift(created);
        if (!isAdmin) {
          const store = db.stores.find((s) => s.merchant_id === merchantId);
          for (const adminRole of db.user_roles.filter((ur) => ur.role === "admin")) {
            const key = `prod-sub:${created.id}:${adminRole.user_id}:${now}`;
            if (
              !db.notifications.some((n) => n.user_id === adminRole.user_id && n.dedupe_key === key)
            ) {
              db.notifications.unshift({
                id: crypto.randomUUID(),
                user_id: adminRole.user_id,
                type: "product_submission",
                title: "Product pending approval",
                body: `${store?.name || merchant?.owner_name || "Merchant"} submitted "${created.name}" for review.`,
                link: "/admin/products",
                metadata: { productId: created.id },
                dedupe_key: key,
                is_read: false,
                is_dismissed: false,
                created_at: now,
                read_at: null,
              });
            }
          }
        }
        inserted.push(
          pickColumns(created as unknown as Record<string, unknown>, payload.selectCols),
        );
      }
      if (inserted.length > 0) persistMarketplaceState(db);
      return finalize(inserted);
    }

    if (payload.table === "wishlists") {
      for (const r of rows) {
        const uid = String(r.user_id ?? "");
        const pid = String(r.product_id ?? "");
        if (!isAdmin && uid !== actorUserId) {
          return { data: null, error: { message: "violates row-level security policy" } };
        }
        if (!db.wishlists.some((w) => w.user_id === uid && w.product_id === pid)) {
          const w = { user_id: uid, product_id: pid, added_at: new Date().toISOString() };
          db.wishlists.push(w);
          inserted.push(w);
        }
      }
      if (inserted.length > 0) persistMarketplaceState(db);
      return finalize(inserted);
    }

    return { data: null, error: { message: "violates row-level security policy" } };
  }

  if (payload.action === "update") {
    const patch = (Array.isArray(payload.values) ? payload.values[0] : payload.values) ?? {};
    const updated: Record<string, unknown>[] = [];

    if (payload.table === "profiles") {
      for (const p of applyFilters(
        db.profiles as unknown as Record<string, unknown>[],
        payload.filters,
      )) {
        if (!isAdmin && p.id !== actorUserId) continue;
        Object.assign(p, patch);
        dbSyncProfile(p as unknown as Tables["profiles"]["Row"]);
        updated.push(pickColumns(p, payload.selectCols));
      }
      return finalize(updated);
    }

    if (payload.table === "products") {
      if (!actorUserId && !bypassRls) {
        return { data: null, error: { message: "violates row-level security policy" } };
      }
      for (const p of applyFilters(
        db.products as unknown as Record<string, unknown>[],
        payload.filters,
      )) {
        const mid = String(p.merchant_id ?? "");
        const merchant = db.merchants.find((m) => m.id === mid);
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
          if (!db.merchants.some((m) => m.id === nextMid)) {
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
        const validationError = validateProductFields(merged, merchant, !isAdmin);
        if (validationError) {
          return { data: null, error: { message: validationError } };
        }
        if (
          db.products.some(
            (other) => other.id !== p.id && other.sku.toLowerCase() === merged.sku.toLowerCase(),
          )
        ) {
          return {
            data: null,
            error: { message: "duplicate key value violates products_sku_key" },
          };
        }
        const safePatch: Record<string, unknown> = {
          ...patch,
          name: merged.name,
          description: merged.description,
          price: merged.price,
          original_price: merged.original_price,
          category: merged.category,
          stock: merged.stock,
          sku: merged.sku,
          image: merged.image,
          status: merged.status,
        };
        if (!isAdmin) {
          delete safePatch.merchant_id;
          delete safePatch.source;
          delete safePatch.rating;
          delete safePatch.review_count;
          delete safePatch.approval_status;
          delete safePatch.approval_note;
          delete safePatch.reviewed_at;
          delete safePatch.reviewed_by;
          if (p.approval_status === "rejected") {
            const now = new Date().toISOString();
            safePatch.approval_status = "pending";
            safePatch.approval_note = null;
            safePatch.submitted_at = now;
            safePatch.reviewed_at = null;
            safePatch.reviewed_by = null;
          }
        }
        Object.assign(p, safePatch);
        updated.push(pickColumns(p, payload.selectCols));
      }
      if (updated.length > 0) persistMarketplaceState(db);
      return finalize(updated);
    }

    if (payload.table === "stores") {
      for (const s of applyFilters(
        db.stores as unknown as Record<string, unknown>[],
        payload.filters,
      )) {
        const mid = String(s.merchant_id ?? "");
        const merchant = db.merchants.find((m) => m.id === mid);
        if (!isAdmin) {
          if (!myMerchantIds.has(mid)) continue;
          if (!merchant?.approved || merchant.status !== "active") continue;
          if ("status" in patch || "is_main" in patch || "merchant_id" in patch) continue;
        }
        Object.assign(s, patch);
        updated.push(pickColumns(s, payload.selectCols));
      }
      if (updated.length > 0) persistMarketplaceState(db);
      return finalize(updated);
    }

    if (payload.table === "merchants") {
      for (const m of applyFilters(
        db.merchants as unknown as Record<string, unknown>[],
        payload.filters,
      )) {
        if (!isAdmin) continue;
        Object.assign(m, patch);
        updated.push(pickColumns(m, payload.selectCols));
      }
      if (updated.length > 0) persistMarketplaceState(db);
      return finalize(updated);
    }

    if (payload.table === "app_settings") {
      if (!isAdmin) return finalize([]);
      const matches = applyFilters(
        [db.app_settings as unknown as Record<string, unknown>],
        payload.filters,
      );
      for (const row of matches) {
        Object.assign(row, patch);
        updated.push(pickColumns(row, payload.selectCols));
      }
      if (updated.length > 0) persistMarketplaceState(db);
      return finalize(updated);
    }

    if (payload.table === "merchant_notifications") {
      if (!isAdmin) return finalize([]);
      for (const n of applyFilters(
        db.merchant_notifications as unknown as Record<string, unknown>[],
        payload.filters,
      )) {
        Object.assign(n, patch);
        updated.push(pickColumns(n, payload.selectCols));
      }
      if (updated.length > 0) persistMarketplaceState(db);
      return finalize(updated);
    }

    return finalize(updated);
  }

  if (payload.action === "delete") {
    if (payload.table === "products") {
      if (!actorUserId && !bypassRls) {
        return { data: null, error: { message: "violates row-level security policy" } };
      }
      const matches = applyFilters(
        db.products as unknown as Record<string, unknown>[],
        payload.filters,
      );
      const deleted: Record<string, unknown>[] = [];
      for (const m of matches) {
        const mid = String(m.merchant_id ?? "");
        const merchant = db.merchants.find((x) => x.id === mid);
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
        if (db.order_items.some((oi) => oi.product_id === m.id)) {
          return {
            data: null,
            error: {
              message: "update or delete on table products violates foreign key constraint",
            },
          };
        }
        const idx = db.products.findIndex((p) => p.id === m.id);
        if (idx >= 0) {
          const [removed] = db.products.splice(idx, 1);
          db.wishlists = db.wishlists.filter((w) => w.product_id !== m.id);
          if (removed)
            deleted.push(
              pickColumns(removed as unknown as Record<string, unknown>, payload.selectCols),
            );
        }
      }
      if (deleted.length > 0) persistMarketplaceState(db);
      return finalize(deleted);
    }

    if (payload.table === "wishlists") {
      const matches = applyFilters(
        db.wishlists as unknown as Record<string, unknown>[],
        payload.filters,
      );
      const deleted: Record<string, unknown>[] = [];
      for (const m of matches) {
        if (!isAdmin && m.user_id !== actorUserId) continue;
        const idx = db.wishlists.findIndex(
          (w) => w.user_id === m.user_id && w.product_id === m.product_id,
        );
        if (idx >= 0) {
          const [removed] = db.wishlists.splice(idx, 1);
          if (removed) deleted.push(removed);
        }
      }
      if (deleted.length > 0) persistMarketplaceState(db);
      return finalize(deleted);
    }

    return finalize([]);
  }

  return finalize([]);
}

export function executeMockRpc(
  fn: string,
  args: Record<string, unknown> | undefined,
  actorUserId: string | null,
  bypassRls = false,
): { data: unknown; error: { message: string } | null } {
  const db = getMockDb();
  const isAdmin = bypassRls || (actorUserId ? getUserRole(db, actorUserId) === "admin" : false);

  switch (fn) {
    case "signup_requires_email_confirmation": {
      return { data: db.app_settings.require_email_confirmation, error: null };
    }

    case "admin_merchant_emails": {
      if (!isAdmin) {
        return { data: null, error: { message: "Administrator access required" } };
      }
      return {
        data: db.merchants.map((m) => ({ merchant_id: m.id, email: m.email })),
        error: null,
      };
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
      const m = db.merchants.find((x) => x.id === merchantId);
      if (!m) {
        return { data: null, error: { message: "Merchant not found" } };
      }
      if (m.review_status === decision) {
        return { data: null, error: null };
      }
      const nextStatus = decision === "approved" ? "active" : "suspended";
      m.review_status = decision;
      m.reviewed_at = new Date().toISOString();
      m.review_round += 1;
      m.approved = decision === "approved";
      m.status = nextStatus;
      if (decision === "approved" && m.categories.length === 0) {
        m.categories = allCategories.map((c) => c.id);
      }
      const store = db.stores.find((s) => s.merchant_id === merchantId);
      if (store) store.status = nextStatus;
      const nid = crypto.randomUUID();
      db.merchant_notifications.push({
        id: nid,
        merchant_id: merchantId,
        kind: decision,
        review_round: m.review_round,
        recipient: m.email,
        status: "pending",
        error: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      });
      persistMarketplaceState(db);
      return { data: nid, error: null };
    }

    case "place_order": {
      if (!actorUserId) {
        return { data: null, error: { message: "Sign in required" } };
      }
      const rawItems = Array.isArray(args?._items)
        ? (args._items as { productId: string; quantity: number }[])
        : [];
      const customer = (args?._customer ?? {}) as Record<string, unknown>;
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

      // Aggregate duplicate productIds so split lines cannot exceed stock.
      const qtyByProduct = new Map<string, number>();
      for (const item of rawItems) {
        const pid = String(item.productId ?? "");
        const qty = Number(item.quantity);
        if (!pid || !Number.isInteger(qty) || qty < 1) {
          return { data: null, error: { message: "Invalid item quantity." } };
        }
        qtyByProduct.set(pid, (qtyByProduct.get(pid) ?? 0) + qty);
      }

      const lineItems: Tables["order_items"]["Row"][] = [];
      let subtotal = 0;
      const orderId = `ORD-${Date.now().toString(36).toUpperCase()}-${crypto.randomUUID().slice(0, 4).toUpperCase()}`;
      const now = new Date().toISOString();

      for (const [productId, qty] of qtyByProduct.entries()) {
        const prod = db.products.find((p) => p.id === productId);
        if (
          !prod ||
          prod.status !== "active" ||
          (prod.approval_status ?? "approved") !== "approved"
        ) {
          return { data: null, error: { message: "An item in your cart is unavailable." } };
        }
        const merchant = db.merchants.find((m) => m.id === prod.merchant_id);
        const store = db.stores.find((s) => s.merchant_id === prod.merchant_id);
        if (
          !merchant ||
          !merchant.approved ||
          merchant.status !== "active" ||
          !store ||
          store.status !== "active"
        ) {
          return { data: null, error: { message: "An item in your cart is unavailable." } };
        }
        if (qty > prod.stock) {
          return { data: null, error: { message: `Not enough stock for ${prod.name}.` } };
        }
        subtotal += prod.price * qty;
        lineItems.push({
          id: crypto.randomUUID(),
          order_id: orderId,
          product_id: prod.id,
          name: prod.name,
          image: prod.image,
          price: prod.price,
          quantity: qty,
          merchant_id: prod.merchant_id,
          merchant_name: store.name,
          status: "pending",
          updated_at: now,
        });
      }

      for (const li of lineItems) {
        const prod = db.products.find((p) => p.id === li.product_id);
        if (prod) prod.stock -= li.quantity;
      }

      const shipping = shippingFor(subtotal);
      const order: Tables["orders"]["Row"] = {
        id: orderId,
        user_id: actorUserId,
        customer: customer as Tables["orders"]["Row"]["customer"],
        subtotal,
        shipping,
        total: subtotal + shipping,
        status: "pending",
        created_at: now,
        updated_at: now,
      };
      db.orders.unshift(order);
      db.order_items.push(...lineItems);
      db.order_events.push({
        id: crypto.randomUUID(),
        order_id: orderId,
        order_item_id: null,
        status: "pending",
        changed_by: actorUserId,
        created_at: now,
      });
      persistMarketplaceState(db);
      return { data: orderId, error: null };
    }

    case "set_order_item_status": {
      if (!actorUserId) {
        return { data: null, error: { message: "Unauthorized" } };
      }
      const itemId = String(args?._item_id ?? "");
      const status = String(
        args?._status ?? "",
      ) as Database["public"]["Enums"]["order_item_status"];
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
      const item = db.order_items.find((i) => i.id === itemId);
      if (!item) {
        return { data: null, error: { message: "Order item not found." } };
      }
      const ownerMerchant = db.merchants.find(
        (m) => m.id === item.merchant_id && m.owner_user_id === actorUserId,
      );
      if (
        !isAdmin &&
        (!ownerMerchant || !ownerMerchant.approved || ownerMerchant.status !== "active")
      ) {
        return { data: null, error: { message: "Permission denied." } };
      }
      const validTransitions: Record<string, string[]> = {
        pending: [
          "pending",
          "approved",
          "processing",
          "shipped",
          "delivered",
          "rejected",
          "cancelled",
        ],
        approved: ["approved", "processing", "shipped", "delivered", "rejected", "cancelled"],
        processing: ["processing", "shipped", "delivered", "rejected", "cancelled"],
        shipped: ["shipped", "delivered", "cancelled"],
        delivered: ["delivered"],
        rejected: ["rejected"],
        cancelled: ["cancelled"],
      };
      if (!validTransitions[item.status]?.includes(status)) {
        return {
          data: null,
          error: { message: `Cannot change item from ${item.status} to ${status}.` },
        };
      }
      if (item.status === status) return { data: null, error: null };

      const prevItemStatus = item.status;
      const now = new Date().toISOString();
      item.status = status;
      item.updated_at = now;
      if (
        (status === "rejected" || status === "cancelled") &&
        (prevItemStatus === "pending" ||
          prevItemStatus === "approved" ||
          prevItemStatus === "processing")
      ) {
        const prod = db.products.find((p) => p.id === item.product_id);
        if (prod) prod.stock += item.quantity;
      }
      db.order_events.push({
        id: crypto.randomUUID(),
        order_id: item.order_id,
        order_item_id: item.id,
        status,
        changed_by: actorUserId,
        created_at: now,
      });

      const order = db.orders.find((o) => o.id === item.order_id);
      if (order) {
        const siblings = db.order_items.filter((i) => i.order_id === order.id);
        const prevStatus = order.status;
        if (siblings.every((i) => i.status === "rejected" || i.status === "cancelled")) {
          order.status = "cancelled";
        } else {
          const active = siblings.filter(
            (i) => i.status !== "rejected" && i.status !== "cancelled",
          );
          if (active.every((i) => i.status === "delivered")) order.status = "delivered";
          else if (active.some((i) => i.status === "shipped" || i.status === "delivered"))
            order.status = "shipped";
          else if (active.some((i) => i.status === "approved" || i.status === "processing"))
            order.status = "processing";
          else order.status = "pending";
        }
        order.updated_at = now;
        if (order.status !== prevStatus) {
          db.order_events.push({
            id: crypto.randomUUID(),
            order_id: order.id,
            order_item_id: null,
            status: order.status,
            changed_by: actorUserId,
            created_at: now,
          });
        }
      }
      persistMarketplaceState(db);
      return { data: null, error: null };
    }

    case "admin_set_order_status": {
      if (!isAdmin) {
        return { data: null, error: { message: "Administrator access required." } };
      }
      const orderId = String(args?._order_id ?? "");
      const status = String(args?._status ?? "") as Database["public"]["Enums"]["order_status"];
      if (
        status !== "pending" &&
        status !== "processing" &&
        status !== "shipped" &&
        status !== "delivered" &&
        status !== "cancelled"
      ) {
        return { data: null, error: { message: "Invalid order status." } };
      }
      const order = db.orders.find((o) => o.id === orderId);
      if (!order) {
        return { data: null, error: { message: "Order not found." } };
      }
      const now = new Date().toISOString();
      order.status = status;
      order.updated_at = now;
      for (const it of db.order_items.filter((x) => x.order_id === orderId)) {
        if (it.status === "rejected" || it.status === "cancelled" || it.status === "delivered") {
          continue;
        }
        let nextItem: Database["public"]["Enums"]["order_item_status"] | null = null;
        if (status === "processing" && (it.status === "pending" || it.status === "approved")) {
          nextItem = "processing";
        } else if (
          status === "shipped" &&
          (it.status === "pending" || it.status === "approved" || it.status === "processing")
        ) {
          nextItem = "shipped";
        } else if (status === "delivered") {
          nextItem = "delivered";
        } else if (status === "cancelled") {
          nextItem = "cancelled";
          if (it.status !== "shipped") {
            const prod = db.products.find((p) => p.id === it.product_id);
            if (prod) prod.stock += it.quantity;
          }
        }
        if (nextItem && nextItem !== it.status) {
          it.status = nextItem;
          it.updated_at = now;
          db.order_events.push({
            id: crypto.randomUUID(),
            order_id: order.id,
            order_item_id: it.id,
            status: nextItem,
            changed_by: actorUserId,
            created_at: now,
          });
        }
      }
      db.order_events.push({
        id: crypto.randomUUID(),
        order_id: order.id,
        order_item_id: null,
        status,
        changed_by: actorUserId,
        created_at: now,
      });
      persistMarketplaceState(db);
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
      const prod = db.products.find((p) => p.id === productId);
      if (!prod) {
        return { data: null, error: { message: "Product not found." } };
      }
      const now = new Date().toISOString();
      const wasApproved = prod.approval_status === "approved";
      prod.approval_status = decision;
      prod.approval_note = note || null;
      prod.reviewed_at = now;
      prod.reviewed_by = actorUserId;

      const merchant = db.merchants.find((m) => m.id === prod.merchant_id);
      const store = db.stores.find((s) => s.merchant_id === prod.merchant_id);
      const storeName = store?.name || merchant?.owner_name || "Yosti Store";

      if (merchant?.owner_user_id) {
        db.notifications.unshift({
          id: crypto.randomUUID(),
          user_id: merchant.owner_user_id,
          type: "product_review",
          title: decision === "approved" ? "Product approved" : "Product requires changes",
          body:
            decision === "approved"
              ? `"${prod.name}" has been approved and is now live.`
              : `"${prod.name}" was rejected.${note ? ` Note: ${note}` : ""}`,
          link: "/merchant/products",
          metadata: { productId: prod.id, decision, note },
          dedupe_key: `prod-review:${prod.id}:${decision}:${now}`,
          is_read: false,
          is_dismissed: false,
          created_at: now,
          read_at: null,
        });
      }

      if (decision === "approved" && !wasApproved && prod.status === "active") {
        const customerRoles = db.user_roles.filter((r) => r.role === "customer");
        for (const cr of customerRoles) {
          const prof = db.profiles.find((p) => p.id === cr.user_id);
          const prefs = (prof?.preferences ?? {}) as Record<string, unknown>;
          if (prefs.inAppProductUpdates === false) continue;
          const dedupeKey = `product-published:${prod.id}`;
          if (
            db.notifications.some((n) => n.user_id === cr.user_id && n.dedupe_key === dedupeKey)
          ) {
            continue;
          }
          db.notifications.unshift({
            id: crypto.randomUUID(),
            user_id: cr.user_id,
            type: "product_published",
            title: `New arrival from ${storeName}`,
            body: `"${prod.name}" is now available on Yosti Store.`,
            link: `/product/${prod.id}`,
            metadata: { productId: prod.id, merchantId: prod.merchant_id },
            dedupe_key: dedupeKey,
            is_read: false,
            is_dismissed: false,
            created_at: now,
            read_at: null,
          });
        }
      }

      persistMarketplaceState(db);
      return { data: { productId, approvalStatus: decision }, error: null };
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
      const prod = db.products.find((p) => p.id === productId);
      if (
        !prod ||
        prod.status !== "active" ||
        (prod.approval_status ?? "approved") !== "approved"
      ) {
        return { data: null, error: { message: "Product not found." } };
      }
      const ownerMerchant = db.merchants.find((m) => m.id === prod.merchant_id);
      if (ownerMerchant?.owner_user_id === actorUserId) {
        return {
          data: null,
          error: { message: "Merchants cannot rate or review their own products." },
        };
      }
      const eligibleItems = db.order_items.filter((oi) => {
        if (oi.product_id !== productId) return false;
        const ord = db.orders.find((o) => o.id === oi.order_id);
        if (!ord || ord.user_id !== actorUserId) return false;
        return (
          oi.status === "delivered" ||
          (ord.status === "delivered" && oi.status !== "rejected" && oi.status !== "cancelled")
        );
      });
      if (eligibleItems.length === 0) {
        return {
          data: null,
          error: {
            message: "You can only rate and review a product after your order is delivered.",
          },
        };
      }
      const userReviews = db.product_reviews.filter(
        (r) => r.product_id === productId && r.user_id === actorUserId,
      );
      let targetOrderItemId = requestedOrderItemId;
      if (targetOrderItemId) {
        if (!eligibleItems.some((e) => e.id === targetOrderItemId)) {
          return {
            data: null,
            error: { message: "Selected order item is not a delivered purchase for this product." },
          };
        }
      } else {
        const reviewedIds = new Set(userReviews.map((r) => r.order_item_id).filter(Boolean));
        const unreviewed = eligibleItems.find((e) => !reviewedIds.has(e.id));
        targetOrderItemId = unreviewed?.id ?? eligibleItems[0]!.id;
      }

      const prof = db.profiles.find((p) => p.id === actorUserId);
      const authorName = prof?.display_name?.trim() || "Verified Shopper";
      const now = new Date().toISOString();
      const existing = userReviews.find((r) => r.order_item_id === targetOrderItemId);
      if (existing) {
        existing.rating = rating;
        existing.comment = comment;
        existing.author_name = authorName;
        existing.created_at = now;
      } else {
        db.product_reviews.unshift({
          id: crypto.randomUUID(),
          product_id: productId,
          order_item_id: targetOrderItemId,
          user_id: actorUserId,
          author_name: authorName,
          rating,
          comment,
          is_hidden: false,
          moderated_at: null,
          moderated_by: null,
          moderation_reason: null,
          created_at: now,
        });
      }
      const visible = db.product_reviews.filter((r) => r.product_id === productId && !r.is_hidden);
      const cnt = visible.length;
      const avgRating =
        cnt === 0 ? 0 : Math.round((visible.reduce((s, r) => s + r.rating, 0) / cnt) * 10) / 10;
      prod.rating = avgRating;
      prod.review_count = cnt;
      persistMarketplaceState(db);
      return {
        data: { rating: avgRating, reviewCount: cnt, orderItemId: targetOrderItemId },
        error: null,
      };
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
      const idx = db.product_reviews.findIndex((r) => r.id === reviewId);
      if (idx === -1) return { data: null, error: { message: "Review not found." } };
      const rev = db.product_reviews[idx]!;
      const now = new Date().toISOString();
      if (action === "delete") {
        db.product_reviews.splice(idx, 1);
      } else if (action === "hide" || action === "unhide") {
        rev.is_hidden = action === "hide";
        rev.moderated_at = now;
        rev.moderated_by = actorUserId;
        rev.moderation_reason = reason || null;
      } else {
        return { data: null, error: { message: "Invalid moderation action." } };
      }
      db.moderation_actions.unshift({
        id: crypto.randomUUID(),
        target_user_id: rev.user_id,
        merchant_id: null,
        conversation_id: null,
        message_id: null,
        review_id: action === "delete" ? null : rev.id,
        report_id: null,
        action_type:
          action === "delete"
            ? "delete_review"
            : action === "hide"
              ? "hide_review"
              : "lift_restriction",
        reason,
        duration_hours: null,
        expires_at: null,
        actor_admin_id: actorUserId!,
        created_at: now,
      });
      const prod = db.products.find((p) => p.id === rev.product_id);
      const visible = db.product_reviews.filter(
        (r) => r.product_id === rev.product_id && !r.is_hidden,
      );
      const cnt = visible.length;
      const avgRating =
        cnt === 0 ? 0 : Math.round((visible.reduce((s, r) => s + r.rating, 0) / cnt) * 10) / 10;
      if (prod) {
        prod.rating = avgRating;
        prod.review_count = cnt;
      }
      persistMarketplaceState(db);
      return { data: { rating: avgRating, reviewCount: cnt }, error: null };
    }

    case "manage_user_role": {
      if (!isAdmin) {
        return { data: null, error: { message: "Administrator access required." } };
      }
      const targetUser = String(args?.target_user ?? "");
      const newRole = String(args?.new_role ?? "") as AppRole;
      if (targetUser === actorUserId) {
        return { data: null, error: { message: "You cannot change your own role." } };
      }
      if (newRole === "merchant") {
        const hasApproved = db.merchants.some((m) => m.owner_user_id === targetUser && m.approved);
        if (!hasApproved) {
          return {
            data: null,
            error: { message: "Only people with an approved merchant store can be merchants." },
          };
        }
      }
      const existing = db.user_roles.find((r) => r.user_id === targetUser);
      if (existing) {
        existing.role = newRole;
      } else {
        db.user_roles.push({ id: crypto.randomUUID(), user_id: targetUser, role: newRole });
      }
      dbSetUserRole(targetUser, newRole);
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

export function extractMockTokenFromRequest(request: Request): string | null {
  const authHeader = request.headers.get("authorization") ?? "";
  if (authHeader.startsWith("Bearer ")) {
    const t = authHeader.slice(7).trim();
    if (t) return t;
  }
  const cookies = parseCookies(request.headers.get("cookie"));
  return cookies.get(MOCK_SESSION_COOKIE) ?? null;
}

function buildSessionCookie(request: Request, token: string | null): string {
  const reqUrl = new URL(request.url);
  const proto = request.headers.get("x-forwarded-proto") ?? reqUrl.protocol.replace(":", "");
  const isHttps = proto === "https";
  const sameSite = isHttps ? "SameSite=None; Secure; Partitioned" : "SameSite=Lax";
  if (!token) {
    return `${MOCK_SESSION_COOKIE}=; HttpOnly; Path=/; ${sameSite}; Max-Age=0`;
  }
  return `${MOCK_SESSION_COOKIE}=${encodeURIComponent(token)}; HttpOnly; Path=/; ${sameSite}; Max-Age=604800`;
}

function isRateLimited(key: string, limit: number, windowMs: number): boolean {
  const db = getMockDb();
  const now = Date.now();
  const stamps = (db.rateLimits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (stamps.length >= limit) {
    db.rateLimits.set(key, stamps);
    return true;
  }
  stamps.push(now);
  db.rateLimits.set(key, stamps);
  return false;
}

export async function handleMockSupabaseRequest(request: Request): Promise<Response> {
  try {
    const token = extractMockTokenFromRequest(request);
    const sessionInfo = getSessionFromToken(token);
    const actor = sessionInfo && !sessionInfo.isRecovery ? sessionInfo.user : null;
    const body = (await request.json()) as Record<string, unknown>;
    const op = String(body.op ?? "");
    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip") ||
      "local";

    if (op === "auth.signInWithPassword") {
      if (isRateLimited(`login:${ip}`, 20, 5 * 60 * 1000)) {
        return Response.json(
          {
            data: { user: null, session: null },
            error: { message: "Too many login attempts. Please wait a few minutes." },
          },
          { status: 429 },
        );
      }
      const res = await mockSignInWithPassword(
        String(body.email ?? ""),
        String(body.password ?? ""),
      );
      const headers = new Headers();
      if (!res.error && res.data.session?.access_token) {
        headers.set("set-cookie", buildSessionCookie(request, res.data.session.access_token));
      }
      return Response.json(res, { headers });
    }

    if (op === "auth.signUp") {
      const password = String(body.password ?? "");
      const parsed = passwordSchema.safeParse(password);
      if (!parsed.success) {
        return Response.json({
          data: { user: null, session: null },
          error: { message: parsed.error.issues[0]?.message ?? "Choose a stronger password." },
        });
      }
      const created = await mockCreateUser({
        email: String(body.email ?? ""),
        password,
        displayName: String(body.displayName ?? ""),
        role: String(body.role ?? "customer"),
      });
      if (created.error) {
        return Response.json({ data: { user: null, session: null }, error: created.error });
      }
      const db = getMockDb();
      if (db.app_settings.require_email_confirmation) {
        return Response.json({
          data: { user: created.data.user, session: null },
          error: null,
        });
      }
      const signedIn = await mockSignInWithPassword(String(body.email ?? ""), password);
      const headers = new Headers();
      if (!signedIn.error && signedIn.data.session?.access_token) {
        headers.set("set-cookie", buildSessionCookie(request, signedIn.data.session.access_token));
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
      if (token) dbDeleteSession(sha256Hex(token));
      return Response.json(
        { error: null },
        { headers: { "set-cookie": buildSessionCookie(request, null) } },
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
        dbUpdateUserPasswordHash(targetActor.id, nextHash);
        const memUser = getMockDb().users.find((u) => u.id === targetActor.id);
        if (memUser) {
          memUser.password_hash = nextHash;
          nextActor = memUser;
        }
        dbClearSessionRecovery(tokenHash);
        revokeUserSessions(targetActor.id, token);
        if (sessionInfo?.isRecovery) {
          headers.set("set-cookie", buildSessionCookie(request, token));
        }
      }
      return Response.json({ data: { user: publicUser(nextActor) }, error: null }, { headers });
    }

    if (op === "auth.resetPasswordForEmail") {
      if (isRateLimited(`reset:${ip}`, 10, 15 * 60 * 1000)) {
        return Response.json({
          data: null,
          error: { message: "Too many requests. Rate limit exceeded." },
        });
      }
      const email = String(body.email ?? "").trim();
      createPasswordResetTokenForEmail(email);
      return Response.json({ data: {}, error: null });
    }

    if (op === "auth.verifyRecoveryToken") {
      const res = verifyPasswordResetToken(String(body.token ?? ""));
      const headers = new Headers();
      if (!res.error && res.data.session?.access_token) {
        headers.set("set-cookie", buildSessionCookie(request, res.data.session.access_token));
      }
      return Response.json(res, { headers });
    }

    if (op === "query") {
      const res = executeMockQuery(body.payload as MockQueryPayload, actor?.id ?? null);
      return Response.json(res);
    }

    if (op === "rpc") {
      const res = executeMockRpc(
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
      const db = getMockDb();
      const role = getUserRole(db, actor.id);
      const isAdmin = role === "admin";
      const activeMerchant = db.merchants.some(
        (m) => m.owner_user_id === actor.id && m.approved && m.status === "active",
      );
      if (!isAdmin && !activeMerchant) {
        return Response.json({
          data: null,
          error: { message: "Only active merchants and administrators can upload photos." },
        });
      }
      const objectPath = String(body.path ?? "");
      if (!objectPath || objectPath.includes("..") || !objectPath.startsWith(`${actor.id}/`)) {
        return Response.json({
          data: null,
          error: { message: "Permission denied for target upload path." },
        });
      }
      const dataUrl = String(body.dataUrl ?? "");
      if (!dataUrl.startsWith("data:image/") || dataUrl.length > 7_500_000) {
        return Response.json({
          data: null,
          error: { message: "Invalid image upload payload." },
        });
      }
      db.storage.set(objectPath, dataUrl);
      return Response.json({ data: { path: objectPath }, error: null });
    }

    if (op === "storage.createSignedUrl") {
      const path = String(body.path ?? "");
      const signedUrl = getMockDb().storage.get(path) ?? null;
      if (!signedUrl) {
        return Response.json({ data: null, error: { message: "Object not found" } });
      }
      return Response.json({ data: { signedUrl }, error: null });
    }

    return Response.json({ error: { message: "Unsupported mock op" } }, { status: 400 });
  } catch (err) {
    return Response.json(
      { error: { message: err instanceof Error ? err.message : "Mock error" } },
      { status: 500 },
    );
  }
}

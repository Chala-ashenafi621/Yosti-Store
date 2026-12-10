import crypto from "node:crypto";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db/index.ts";
import {
  conversationParticipants,
  conversations,
  merchants,
  messageReads,
  messages,
  moderationActions,
  moderationReports,
  notifications,
  orderItems,
  orders,
  products,
  profiles,
  stores,
  userRoles,
  users,
} from "@/db/schema.ts";
import {
  createInAppNotificationPg,
  ensurePgSeeded,
  extractPgTokenFromRequest,
  getPgUserFromToken,
  getPgUserRole,
  isPgStoreEnabled,
  pgFindUserById,
  pgRevokeUserSessions,
} from "@/db/pgStore.server";
import {
  extractMockTokenFromRequest,
  getMockDb,
  getUserFromToken,
  getUserRole,
  revokeUserSessions,
} from "@/integrations/supabase/mockStore.server";
import { publishToAll, publishToRoles, publishToUsers } from "@/lib/realtime.server";
import type {
  ChatMessage,
  ConversationSummary,
  ConversationType,
  InAppNotification,
  MerchantSalesStat,
  ModerationActionItem,
  ModerationReportItem,
  NotificationPreferences,
} from "@/types/messaging";

export type AppRole = "customer" | "merchant" | "admin";

export interface AuthenticatedActor {
  userId: string;
  email: string;
  displayName: string;
  role: AppRole;
  accountStatus: "active" | "suspended" | "banned";
  chatRestricted: boolean;
}

export type ServiceResult<T> = { ok: true; data: T } | { ok: false; status: number; error: string };

const DEFAULT_PREFERENCES: NotificationPreferences = {
  inAppProductUpdates: true,
  emailProductUpdates: false,
  inAppOrderUpdates: true,
  inAppMessages: true,
};

function parsePreferences(raw: unknown): NotificationPreferences {
  const obj = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    inAppProductUpdates: obj.inAppProductUpdates !== false,
    emailProductUpdates: obj.emailProductUpdates === true,
    inAppOrderUpdates: obj.inAppOrderUpdates !== false,
    inAppMessages: obj.inAppMessages !== false,
  };
}

export function extractRequestTokenWithQueryFallback(request: Request, url?: URL): string | null {
  const fromHeaderOrCookie = isPgStoreEnabled()
    ? extractPgTokenFromRequest(request)
    : extractMockTokenFromRequest(request);
  if (fromHeaderOrCookie) return fromHeaderOrCookie;
  if (url) {
    const qToken = url.searchParams.get("token")?.trim();
    if (qToken) return qToken;
  }
  return null;
}

export async function resolveActorFromRequest(
  request: Request,
  url?: URL,
): Promise<AuthenticatedActor | null> {
  const token = extractRequestTokenWithQueryFallback(request, url);
  if (!token) return null;

  if (isPgStoreEnabled()) {
    const user = await getPgUserFromToken(token);
    if (!user) return null;
    const role = await getPgUserRole(user.id);
    return {
      userId: user.id,
      email: user.email,
      displayName: user.display_name,
      role,
      accountStatus: user.account_status,
      chatRestricted: user.chat_restricted,
    };
  }

  const user = getUserFromToken(token);
  if (!user) return null;
  const mockDb = getMockDb();
  const role = getUserRole(mockDb, user.id);
  const mod = mockDb.userModeration.get(user.id);
  return {
    userId: user.id,
    email: user.email,
    displayName: user.display_name,
    role,
    accountStatus: mod?.account_status ?? "active",
    chatRestricted: Boolean(mod?.chat_restricted),
  };
}

export async function resolveActorById(userId: string): Promise<AuthenticatedActor | null> {
  if (!userId) return null;
  if (isPgStoreEnabled()) {
    const user = await pgFindUserById(userId);
    if (!user) return null;
    const role = await getPgUserRole(user.id);
    return {
      userId: user.id,
      email: user.email,
      displayName: user.display_name,
      role,
      accountStatus: user.account_status,
      chatRestricted: user.chat_restricted,
    };
  }
  const mockDb = getMockDb();
  const user = mockDb.users.find((u) => u.id === userId);
  if (!user) return null;
  const role = getUserRole(mockDb, user.id);
  const mod = mockDb.userModeration.get(user.id);
  return {
    userId: user.id,
    email: user.email,
    displayName: user.display_name,
    role,
    accountStatus: mod?.account_status ?? "active",
    chatRestricted: Boolean(mod?.chat_restricted),
  };
}

function toNotificationDto(row: {
  id: string;
  userId?: string;
  user_id?: string;
  type: string;
  title: string;
  body: string;
  link: string;
  metadata: Record<string, unknown>;
  isRead?: boolean;
  is_read?: boolean;
  isDismissed?: boolean;
  is_dismissed?: boolean;
  createdAt?: string;
  created_at?: string;
  readAt?: string | null;
  read_at?: string | null;
}): InAppNotification {
  return {
    id: row.id,
    userId: row.userId ?? row.user_id ?? "",
    type: row.type,
    title: row.title,
    body: row.body,
    link: row.link,
    metadata: row.metadata ?? {},
    isRead: Boolean(row.isRead ?? row.is_read),
    isDismissed: Boolean(row.isDismissed ?? row.is_dismissed),
    createdAt: row.createdAt ?? row.created_at ?? "",
    readAt: row.readAt ?? row.read_at ?? null,
  };
}

export async function createInAppNotification(params: {
  userId: string;
  type: string;
  title: string;
  body: string;
  link?: string;
  metadata?: Record<string, unknown>;
  dedupeKey?: string;
}) {
  if (isPgStoreEnabled()) {
    await createInAppNotificationPg(params);
    return;
  }
  const mockDb = getMockDb();
  if (
    params.dedupeKey &&
    mockDb.notifications.some(
      (n) => n.user_id === params.userId && n.dedupe_key === params.dedupeKey,
    )
  ) {
    return;
  }
  const now = new Date().toISOString();
  const row = {
    id: crypto.randomUUID(),
    user_id: params.userId,
    type: params.type,
    title: params.title,
    body: params.body,
    link: params.link ?? "",
    metadata: params.metadata ?? {},
    dedupe_key: params.dedupeKey ?? null,
    is_read: false,
    is_dismissed: false,
    created_at: now,
    read_at: null,
  };
  mockDb.notifications.unshift(row);
  publishToUsers([params.userId], "notification:new", toNotificationDto(row));
}

export async function listNotificationsForUser(actor: AuthenticatedActor): Promise<
  ServiceResult<{
    notifications: InAppNotification[];
    unreadCount: number;
    preferences: NotificationPreferences;
  }>
> {
  if (isPgStoreEnabled()) {
    await ensurePgSeeded();
    const [rows, profRows] = await Promise.all([
      db
        .select()
        .from(notifications)
        .where(and(eq(notifications.userId, actor.userId), eq(notifications.isDismissed, false)))
        .orderBy(desc(notifications.createdAt))
        .limit(60),
      db
        .select({ preferences: profiles.preferences })
        .from(profiles)
        .where(eq(profiles.id, actor.userId))
        .limit(1),
    ]);
    const list = rows.map((r) => toNotificationDto(r));
    const unreadCount = list.filter((n) => !n.isRead).length;
    return {
      ok: true,
      data: {
        notifications: list,
        unreadCount,
        preferences: parsePreferences(profRows[0]?.preferences),
      },
    };
  }

  const mockDb = getMockDb();
  const list = mockDb.notifications
    .filter((n) => n.user_id === actor.userId && !n.is_dismissed)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, 60)
    .map((n) => toNotificationDto(n));
  const prof = mockDb.profiles.find((p) => p.id === actor.userId);
  return {
    ok: true,
    data: {
      notifications: list,
      unreadCount: list.filter((n) => !n.isRead).length,
      preferences: parsePreferences(prof?.preferences),
    },
  };
}

export async function markNotificationReadForUser(
  actor: AuthenticatedActor,
  notificationId: string,
): Promise<ServiceResult<{ ok: true }>> {
  const now = new Date().toISOString();
  if (isPgStoreEnabled()) {
    await ensurePgSeeded();
    await db
      .update(notifications)
      .set({ isRead: true, readAt: now })
      .where(and(eq(notifications.id, notificationId), eq(notifications.userId, actor.userId)));
    return { ok: true, data: { ok: true } };
  }
  const mockDb = getMockDb();
  const item = mockDb.notifications.find(
    (n) => n.id === notificationId && n.user_id === actor.userId,
  );
  if (item) {
    item.is_read = true;
    item.read_at = now;
  }
  return { ok: true, data: { ok: true } };
}

export async function markAllNotificationsReadForUser(
  actor: AuthenticatedActor,
): Promise<ServiceResult<{ ok: true }>> {
  const now = new Date().toISOString();
  if (isPgStoreEnabled()) {
    await ensurePgSeeded();
    await db
      .update(notifications)
      .set({ isRead: true, readAt: now })
      .where(and(eq(notifications.userId, actor.userId), eq(notifications.isRead, false)));
    return { ok: true, data: { ok: true } };
  }
  const mockDb = getMockDb();
  for (const n of mockDb.notifications) {
    if (n.user_id === actor.userId && !n.is_read) {
      n.is_read = true;
      n.read_at = now;
    }
  }
  return { ok: true, data: { ok: true } };
}

export async function dismissNotificationForUser(
  actor: AuthenticatedActor,
  notificationId: string,
): Promise<ServiceResult<{ ok: true }>> {
  const now = new Date().toISOString();
  if (isPgStoreEnabled()) {
    await ensurePgSeeded();
    await db
      .update(notifications)
      .set({ isDismissed: true, isRead: true, readAt: now })
      .where(and(eq(notifications.id, notificationId), eq(notifications.userId, actor.userId)));
    return { ok: true, data: { ok: true } };
  }
  const mockDb = getMockDb();
  const item = mockDb.notifications.find(
    (n) => n.id === notificationId && n.user_id === actor.userId,
  );
  if (item) {
    item.is_dismissed = true;
    item.is_read = true;
    item.read_at = item.read_at ?? now;
  }
  return { ok: true, data: { ok: true } };
}

export async function updateNotificationPreferencesForUser(
  actor: AuthenticatedActor,
  patch: Partial<NotificationPreferences>,
): Promise<ServiceResult<NotificationPreferences>> {
  if (isPgStoreEnabled()) {
    await ensurePgSeeded();
    const rows = await db
      .select({ preferences: profiles.preferences })
      .from(profiles)
      .where(eq(profiles.id, actor.userId))
      .limit(1);
    const current = parsePreferences(rows[0]?.preferences);
    const next: NotificationPreferences = {
      inAppProductUpdates:
        typeof patch.inAppProductUpdates === "boolean"
          ? patch.inAppProductUpdates
          : current.inAppProductUpdates,
      emailProductUpdates:
        typeof patch.emailProductUpdates === "boolean"
          ? patch.emailProductUpdates
          : current.emailProductUpdates,
      inAppOrderUpdates:
        typeof patch.inAppOrderUpdates === "boolean"
          ? patch.inAppOrderUpdates
          : current.inAppOrderUpdates,
      inAppMessages:
        typeof patch.inAppMessages === "boolean" ? patch.inAppMessages : current.inAppMessages,
    };
    await db
      .update(profiles)
      .set({
        preferences: {
          ...((rows[0]?.preferences as Record<string, unknown>) ?? {}),
          ...next,
        },
      })
      .where(eq(profiles.id, actor.userId));
    return { ok: true, data: next };
  }

  const mockDb = getMockDb();
  const prof = mockDb.profiles.find((p) => p.id === actor.userId);
  const current = parsePreferences(prof?.preferences);
  const next: NotificationPreferences = {
    inAppProductUpdates:
      typeof patch.inAppProductUpdates === "boolean"
        ? patch.inAppProductUpdates
        : current.inAppProductUpdates,
    emailProductUpdates:
      typeof patch.emailProductUpdates === "boolean"
        ? patch.emailProductUpdates
        : current.emailProductUpdates,
    inAppOrderUpdates:
      typeof patch.inAppOrderUpdates === "boolean"
        ? patch.inAppOrderUpdates
        : current.inAppOrderUpdates,
    inAppMessages:
      typeof patch.inAppMessages === "boolean" ? patch.inAppMessages : current.inAppMessages,
  };
  if (prof) {
    prof.preferences = {
      ...((prof.preferences as Record<string, unknown>) ?? {}),
      ...next,
    };
  }
  return { ok: true, data: next };
}

// ============================================================================
// MESSAGING & REAL-TIME READ RECEIPTS
// ============================================================================

const GENERAL_MERCHANT_CONV_ID = "conv-merchant-general";

interface InternalConvAccess {
  allowed: boolean;
  reason?: string;
}

async function checkConversationAccessPg(
  actor: AuthenticatedActor,
  conv: typeof conversations.$inferSelect,
): Promise<InternalConvAccess> {
  if (actor.role === "admin") return { allowed: true };

  if (conv.type === "merchant_general") {
    if (actor.role === "merchant") return { allowed: true };
    const ownsMerchant = await db
      .select({ id: merchants.id })
      .from(merchants)
      .where(eq(merchants.ownerUserId, actor.userId))
      .limit(1);
    return ownsMerchant[0]
      ? { allowed: true }
      : {
          allowed: false,
          reason: "General Merchant Discussion is restricted to merchants and admins.",
        };
  }

  if (conv.type === "merchant_admin") {
    if (!conv.merchantId) return { allowed: false, reason: "Conversation unavailable." };
    const m = await db
      .select({ ownerUserId: merchants.ownerUserId })
      .from(merchants)
      .where(eq(merchants.id, conv.merchantId))
      .limit(1);
    return m[0]?.ownerUserId === actor.userId
      ? { allowed: true }
      : { allowed: false, reason: "You do not have access to this merchant conversation." };
  }

  if (conv.type === "customer_complaint") {
    if (actor.role === "merchant") {
      return {
        allowed: false,
        reason: "Customer complaints are private between customers and administrators.",
      };
    }
    return conv.customerUserId === actor.userId
      ? { allowed: true }
      : { allowed: false, reason: "You do not have access to this complaint." };
  }

  if (conv.type === "product_inquiry") {
    if (conv.customerUserId === actor.userId) return { allowed: true };
    if (conv.merchantId) {
      const m = await db
        .select({ ownerUserId: merchants.ownerUserId })
        .from(merchants)
        .where(eq(merchants.id, conv.merchantId))
        .limit(1);
      if (m[0]?.ownerUserId === actor.userId) return { allowed: true };
    }
    return { allowed: false, reason: "You do not have access to this product inquiry." };
  }

  return { allowed: false, reason: "Forbidden" };
}

function checkConversationAccessMock(
  actor: AuthenticatedActor,
  conv: {
    type: ConversationType;
    merchant_id: string | null;
    customer_user_id: string | null;
  },
): InternalConvAccess {
  if (actor.role === "admin") return { allowed: true };
  const mockDb = getMockDb();

  if (conv.type === "merchant_general") {
    if (actor.role === "merchant") return { allowed: true };
    const owns = mockDb.merchants.some((m) => m.owner_user_id === actor.userId);
    return owns
      ? { allowed: true }
      : {
          allowed: false,
          reason: "General Merchant Discussion is restricted to merchants and admins.",
        };
  }

  if (conv.type === "merchant_admin") {
    const m = mockDb.merchants.find((x) => x.id === conv.merchant_id);
    return m?.owner_user_id === actor.userId
      ? { allowed: true }
      : { allowed: false, reason: "You do not have access to this merchant conversation." };
  }

  if (conv.type === "customer_complaint") {
    if (actor.role === "merchant") {
      return {
        allowed: false,
        reason: "Customer complaints are private between customers and administrators.",
      };
    }
    return conv.customer_user_id === actor.userId
      ? { allowed: true }
      : { allowed: false, reason: "You do not have access to this complaint." };
  }

  if (conv.type === "product_inquiry") {
    if (conv.customer_user_id === actor.userId) return { allowed: true };
    const m = mockDb.merchants.find((x) => x.id === conv.merchant_id);
    if (m?.owner_user_id === actor.userId) return { allowed: true };
    return { allowed: false, reason: "You do not have access to this product inquiry." };
  }

  return { allowed: false, reason: "Forbidden" };
}

async function ensureMerchantAdminAndGeneralThreadsPg(actor: AuthenticatedActor) {
  const now = new Date().toISOString();
  if (actor.role === "admin" || actor.role === "merchant") {
    await db
      .insert(conversations)
      .values({
        id: GENERAL_MERCHANT_CONV_ID,
        type: "merchant_general",
        title: "General Merchant Discussion",
        lastMessagePreview: "",
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing();
    await db
      .insert(conversationParticipants)
      .values({
        conversationId: GENERAL_MERCHANT_CONV_ID,
        userId: actor.userId,
        roleInThread: actor.role,
        joinedAt: now,
      })
      .onConflictDoNothing();
  }

  if (actor.role === "admin") {
    const [allMerchants, allStores, existingThreads] = await Promise.all([
      db.select().from(merchants),
      db.select().from(stores),
      db.select().from(conversations).where(eq(conversations.type, "merchant_admin")),
    ]);
    const existingByMerchant = new Set(existingThreads.map((c) => c.merchantId).filter(Boolean));
    const storeMap = new Map(allStores.map((s) => [s.merchantId, s]));
    for (const m of allMerchants) {
      if (existingByMerchant.has(m.id)) continue;
      const storeName = storeMap.get(m.id)?.name || m.ownerName;
      await db
        .insert(conversations)
        .values({
          id: `conv-ma-${m.id}`,
          type: "merchant_admin",
          merchantId: m.id,
          title: storeName,
          lastMessagePreview: "",
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing();
    }
  } else if (actor.role === "merchant") {
    const owned = await db.select().from(merchants).where(eq(merchants.ownerUserId, actor.userId));
    for (const m of owned) {
      const st = await db.select().from(stores).where(eq(stores.merchantId, m.id)).limit(1);
      const cid = `conv-ma-${m.id}`;
      await db
        .insert(conversations)
        .values({
          id: cid,
          type: "merchant_admin",
          merchantId: m.id,
          title: st[0]?.name || m.ownerName,
          lastMessagePreview: "",
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing();
      await db
        .insert(conversationParticipants)
        .values({
          conversationId: cid,
          userId: actor.userId,
          roleInThread: "merchant",
          joinedAt: now,
        })
        .onConflictDoNothing();
    }
  }
}

function ensureMerchantAdminAndGeneralThreadsMock(actor: AuthenticatedActor) {
  const mockDb = getMockDb();
  const now = new Date().toISOString();
  if (actor.role === "admin" || actor.role === "merchant") {
    if (!mockDb.conversations.some((c) => c.id === GENERAL_MERCHANT_CONV_ID)) {
      mockDb.conversations.push({
        id: GENERAL_MERCHANT_CONV_ID,
        type: "merchant_general",
        merchant_id: null,
        customer_user_id: null,
        product_id: null,
        order_id: null,
        title: "General Merchant Discussion",
        last_message_at: null,
        last_message_preview: "",
        created_at: now,
        updated_at: now,
      });
    }
    if (
      !mockDb.conversation_participants.some(
        (p) => p.conversation_id === GENERAL_MERCHANT_CONV_ID && p.user_id === actor.userId,
      )
    ) {
      mockDb.conversation_participants.push({
        conversation_id: GENERAL_MERCHANT_CONV_ID,
        user_id: actor.userId,
        role_in_thread: actor.role,
        last_read_at: null,
        joined_at: now,
      });
    }
  }

  if (actor.role === "admin") {
    for (const m of mockDb.merchants) {
      if (
        !mockDb.conversations.some((c) => c.type === "merchant_admin" && c.merchant_id === m.id)
      ) {
        const st = mockDb.stores.find((s) => s.merchant_id === m.id);
        mockDb.conversations.push({
          id: `conv-ma-${m.id}`,
          type: "merchant_admin",
          merchant_id: m.id,
          customer_user_id: null,
          product_id: null,
          order_id: null,
          title: st?.name || m.owner_name,
          last_message_at: null,
          last_message_preview: "",
          created_at: now,
          updated_at: now,
        });
      }
    }
  } else if (actor.role === "merchant") {
    for (const m of mockDb.merchants.filter((x) => x.owner_user_id === actor.userId)) {
      const cid = `conv-ma-${m.id}`;
      if (
        !mockDb.conversations.some((c) => c.type === "merchant_admin" && c.merchant_id === m.id)
      ) {
        const st = mockDb.stores.find((s) => s.merchant_id === m.id);
        mockDb.conversations.push({
          id: cid,
          type: "merchant_admin",
          merchant_id: m.id,
          customer_user_id: null,
          product_id: null,
          order_id: null,
          title: st?.name || m.owner_name,
          last_message_at: null,
          last_message_preview: "",
          created_at: now,
          updated_at: now,
        });
      }
    }
  }
}

export async function bootstrapMessagingForUser(actor: AuthenticatedActor): Promise<
  ServiceResult<{
    conversations: ConversationSummary[];
    totalUnread: number;
  }>
> {
  if (isPgStoreEnabled()) {
    await ensurePgSeeded();
    await ensureMerchantAdminAndGeneralThreadsPg(actor);

    const [allConvs, allMerchants, allStores, allUsers, allProds] = await Promise.all([
      db.select().from(conversations),
      db.select().from(merchants),
      db.select().from(stores),
      db.select({ id: users.id, displayName: users.displayName }).from(users),
      db.select({ id: products.id, name: products.name, image: products.image }).from(products),
    ]);

    const merchantMap = new Map(allMerchants.map((m) => [m.id, m]));
    const storeMap = new Map(allStores.map((s) => [s.merchantId, s]));
    const userMap = new Map(allUsers.map((u) => [u.id, u]));
    const prodMap = new Map(allProds.map((p) => [p.id, p]));

    const visibleConvs: (typeof conversations.$inferSelect)[] = [];
    for (const c of allConvs) {
      const acc = await checkConversationAccessPg(actor, c);
      if (acc.allowed) visibleConvs.push(c);
    }

    const visibleIds = visibleConvs.map((c) => c.id);
    const visibleOrderIds = Array.from(
      new Set(visibleConvs.map((c) => c.orderId).filter(Boolean) as string[]),
    );
    const unreadByConv = new Map<string, number>();
    const lastRoleByConv = new Map<string, { role: string; at: string }>();

    if (visibleIds.length > 0) {
      const convMessages = await db
        .select({
          id: messages.id,
          conversationId: messages.conversationId,
          senderUserId: messages.senderUserId,
          senderRole: messages.senderRole,
          createdAt: messages.createdAt,
        })
        .from(messages)
        .where(inArray(messages.conversationId, visibleIds));

      const myReads = await db
        .select({ messageId: messageReads.messageId })
        .from(messageReads)
        .where(eq(messageReads.userId, actor.userId));
      const readSet = new Set(myReads.map((r) => r.messageId));

      for (const msg of convMessages) {
        const prev = lastRoleByConv.get(msg.conversationId);
        if (!prev || msg.createdAt.localeCompare(prev.at) >= 0) {
          lastRoleByConv.set(msg.conversationId, { role: msg.senderRole, at: msg.createdAt });
        }
        if (msg.senderUserId === actor.userId) continue;
        if (readSet.has(msg.id)) continue;
        unreadByConv.set(msg.conversationId, (unreadByConv.get(msg.conversationId) ?? 0) + 1);
      }
    }

    const orderMap = new Map<string, typeof orders.$inferSelect>();
    const orderItemsByOrder = new Map<string, Array<typeof orderItems.$inferSelect>>();
    if (visibleOrderIds.length > 0) {
      const [ordRows, oiRows] = await Promise.all([
        db.select().from(orders).where(inArray(orders.id, visibleOrderIds)),
        db.select().from(orderItems).where(inArray(orderItems.orderId, visibleOrderIds)),
      ]);
      for (const o of ordRows) orderMap.set(o.id, o);
      for (const oi of oiRows) {
        const list = orderItemsByOrder.get(oi.orderId) ?? [];
        list.push(oi);
        orderItemsByOrder.set(oi.orderId, list);
      }
    }

    const summaries: ConversationSummary[] = visibleConvs
      .map((c) => {
        const m = c.merchantId ? merchantMap.get(c.merchantId) : undefined;
        const st = c.merchantId ? storeMap.get(c.merchantId) : undefined;
        const cu = c.customerUserId ? userMap.get(c.customerUserId) : undefined;
        const prod = c.productId ? prodMap.get(c.productId) : undefined;
        const ord = c.orderId ? orderMap.get(c.orderId) : undefined;
        const ordItems = c.orderId ? (orderItemsByOrder.get(c.orderId) ?? []) : [];
        const primaryItem = ordItems[0];
        const primaryProd = primaryItem ? prodMap.get(primaryItem.productId) : undefined;
        const unreadCount = unreadByConv.get(c.id) ?? 0;

        let merchantName = st?.name || m?.ownerName || null;
        if (!merchantName && ordItems.length > 0) {
          const storeNames = Array.from(
            new Set(
              ordItems
                .map((oi) => storeMap.get(oi.merchantId)?.name || oi.merchantName)
                .filter(Boolean),
            ),
          );
          if (storeNames.length === 1) merchantName = storeNames[0]!;
          else if (storeNames.length > 1) {
            merchantName = `${storeNames[0]} (+${storeNames.length - 1})`;
          }
        }

        const productName =
          prod?.name ??
          (primaryItem
            ? ordItems.length > 1
              ? `${primaryItem.name} (+${ordItems.length - 1})`
              : primaryItem.name
            : null);
        const productImage =
          prod?.image ??
          primaryItem?.image ??
          primaryProd?.image ??
          (c.type === "merchant_admin" ? (st?.logo ?? null) : null);
        const customerName = cu?.displayName ?? ord?.customer?.name ?? null;
        const lastMsgMeta = lastRoleByConv.get(c.id);
        const conversationStatus: ConversationSummary["conversationStatus"] = !lastMsgMeta
          ? "open"
          : lastMsgMeta.role === "customer"
            ? "awaiting_reply"
            : "replied";

        return {
          id: c.id,
          type: c.type as ConversationType,
          title:
            c.type === "merchant_admin"
              ? merchantName || c.title || "Merchant"
              : c.type === "merchant_general"
                ? "General Merchant Discussion"
                : c.type === "customer_complaint"
                  ? customerName ||
                    c.title ||
                    (c.orderId ? `Order ${c.orderId} Support` : "Customer Support")
                  : c.title || (prod ? prod.name : "Product Inquiry"),
          merchantId: c.merchantId ?? primaryItem?.merchantId ?? null,
          merchantName,
          merchantReviewStatus:
            (m?.reviewStatus as "pending" | "approved" | "rejected" | undefined) ?? null,
          merchantAccountStatus: (m?.status as "active" | "suspended" | undefined) ?? null,
          customerUserId: c.customerUserId ?? null,
          customerName,
          productId: c.productId ?? primaryItem?.productId ?? null,
          productName,
          productImage,
          orderId: c.orderId ?? null,
          orderStatus: ord?.status ?? null,
          orderTotal: ord?.total ?? null,
          orderItemCount: ord ? ordItems.length : null,
          conversationStatus,
          lastMessageAt: c.lastMessageAt ?? null,
          lastMessagePreview: c.lastMessagePreview ?? "",
          unreadCount,
          createdAt: c.createdAt,
          updatedAt: c.updatedAt,
        };
      })
      .sort((a, b) => {
        if (a.unreadCount !== b.unreadCount) return b.unreadCount - a.unreadCount;
        const ta = a.lastMessageAt ?? "";
        const tb = b.lastMessageAt ?? "";
        if (ta !== tb) return tb.localeCompare(ta);
        return a.title.localeCompare(b.title);
      });

    const totalUnread = summaries.reduce((s, c) => s + c.unreadCount, 0);
    return { ok: true, data: { conversations: summaries, totalUnread } };
  }

  // Mock Store implementation
  const mockDb = getMockDb();
  ensureMerchantAdminAndGeneralThreadsMock(actor);
  const readSet = new Set(
    mockDb.message_reads.filter((r) => r.user_id === actor.userId).map((r) => r.message_id),
  );
  const summaries: ConversationSummary[] = mockDb.conversations
    .filter((c) => checkConversationAccessMock(actor, c).allowed)
    .map((c) => {
      const m = c.merchant_id ? mockDb.merchants.find((x) => x.id === c.merchant_id) : undefined;
      const st = c.merchant_id
        ? mockDb.stores.find((x) => x.merchant_id === c.merchant_id)
        : undefined;
      const cu = c.customer_user_id
        ? mockDb.users.find((x) => x.id === c.customer_user_id)
        : undefined;
      const prod = c.product_id ? mockDb.products.find((x) => x.id === c.product_id) : undefined;
      const ord = c.order_id ? mockDb.orders.find((x) => x.id === c.order_id) : undefined;
      const ordItems = c.order_id
        ? mockDb.order_items.filter((x) => x.order_id === c.order_id)
        : [];
      const primaryItem = ordItems[0];
      const primaryProd = primaryItem
        ? mockDb.products.find((x) => x.id === primaryItem.product_id)
        : undefined;
      const convMsgs = mockDb.messages
        .filter((msg) => msg.conversation_id === c.id)
        .sort((a, b) => a.created_at.localeCompare(b.created_at));
      const unreadCount = convMsgs.filter(
        (msg) => msg.sender_user_id !== actor.userId && !readSet.has(msg.id),
      ).length;
      const lastMsg = convMsgs[convMsgs.length - 1];
      const conversationStatus: ConversationSummary["conversationStatus"] = !lastMsg
        ? "open"
        : lastMsg.sender_role === "customer"
          ? "awaiting_reply"
          : "replied";

      let merchantName = st?.name || m?.owner_name || null;
      if (!merchantName && ordItems.length > 0) {
        const storeNames = Array.from(
          new Set(
            ordItems
              .map(
                (oi) =>
                  mockDb.stores.find((s) => s.merchant_id === oi.merchant_id)?.name ||
                  oi.merchant_name,
              )
              .filter(Boolean),
          ),
        );
        if (storeNames.length === 1) merchantName = storeNames[0]!;
        else if (storeNames.length > 1) {
          merchantName = `${storeNames[0]} (+${storeNames.length - 1})`;
        }
      }
      const productName =
        prod?.name ??
        (primaryItem
          ? ordItems.length > 1
            ? `${primaryItem.name} (+${ordItems.length - 1})`
            : primaryItem.name
          : null);
      const productImage =
        prod?.image ??
        primaryItem?.image ??
        primaryProd?.image ??
        (c.type === "merchant_admin" ? (st?.logo ?? null) : null);
      const customerName = cu?.display_name ?? ord?.customer?.name ?? null;

      return {
        id: c.id,
        type: c.type,
        title:
          c.type === "merchant_admin"
            ? merchantName || c.title || "Merchant"
            : c.type === "merchant_general"
              ? "General Merchant Discussion"
              : c.type === "customer_complaint"
                ? customerName ||
                  c.title ||
                  (c.order_id ? `Order ${c.order_id} Support` : "Customer Support")
                : c.title || (prod ? prod.name : "Product Inquiry"),
        merchantId: c.merchant_id ?? primaryItem?.merchant_id ?? null,
        merchantName,
        merchantReviewStatus:
          (m?.review_status as "pending" | "approved" | "rejected" | undefined) ?? null,
        merchantAccountStatus: (m?.status as "active" | "suspended" | undefined) ?? null,
        customerUserId: c.customer_user_id,
        customerName,
        productId: c.product_id ?? primaryItem?.product_id ?? null,
        productName,
        productImage,
        orderId: c.order_id,
        orderStatus: ord?.status ?? null,
        orderTotal: ord?.total ?? null,
        orderItemCount: ord ? ordItems.length : null,
        conversationStatus,
        lastMessageAt: c.last_message_at,
        lastMessagePreview: c.last_message_preview,
        unreadCount,
        createdAt: c.created_at,
        updatedAt: c.updated_at,
      };
    })
    .sort((a, b) => {
      if (a.unreadCount !== b.unreadCount) return b.unreadCount - a.unreadCount;
      const ta = a.lastMessageAt ?? "";
      const tb = b.lastMessageAt ?? "";
      if (ta !== tb) return tb.localeCompare(ta);
      return a.title.localeCompare(b.title);
    });

  return {
    ok: true,
    data: {
      conversations: summaries,
      totalUnread: summaries.reduce((s, c) => s + c.unreadCount, 0),
    },
  };
}

export async function openOrGetConversationForUser(
  actor: AuthenticatedActor,
  input: {
    type: ConversationType;
    merchantId?: string;
    productId?: string;
    orderId?: string;
  },
): Promise<ServiceResult<ConversationSummary>> {
  const now = new Date().toISOString();

  if (input.type === "merchant_general") {
    if (actor.role === "customer") {
      return {
        ok: false,
        status: 403,
        error: "General Merchant Discussion is restricted to merchants and administrators.",
      };
    }
    const boot = await bootstrapMessagingForUser(actor);
    if (!boot.ok) return boot;
    const found = boot.data.conversations.find((c) => c.type === "merchant_general");
    if (!found) return { ok: false, status: 404, error: "Discussion thread unavailable." };
    return { ok: true, data: found };
  }

  if (input.type === "merchant_admin") {
    if (actor.role === "customer") {
      return { ok: false, status: 403, error: "Customers cannot open merchant-admin channels." };
    }
    if (isPgStoreEnabled()) {
      await ensurePgSeeded();
      let targetMerchant: typeof merchants.$inferSelect | undefined;
      if (actor.role === "admin") {
        if (!input.merchantId) {
          return { ok: false, status: 400, error: "merchantId is required." };
        }
        targetMerchant = (
          await db.select().from(merchants).where(eq(merchants.id, input.merchantId)).limit(1)
        )[0];
      } else {
        targetMerchant = (
          await db.select().from(merchants).where(eq(merchants.ownerUserId, actor.userId)).limit(1)
        )[0];
        if (input.merchantId && targetMerchant && input.merchantId !== targetMerchant.id) {
          return { ok: false, status: 403, error: "Cannot open another merchant's thread." };
        }
      }
      if (!targetMerchant) {
        return { ok: false, status: 404, error: "Merchant account not found." };
      }
      const existing = await db
        .select()
        .from(conversations)
        .where(
          and(
            eq(conversations.type, "merchant_admin"),
            eq(conversations.merchantId, targetMerchant.id),
          ),
        )
        .limit(1);
      const cid = existing[0]?.id ?? `conv-ma-${targetMerchant.id}`;
      if (!existing[0]) {
        const st = await db
          .select()
          .from(stores)
          .where(eq(stores.merchantId, targetMerchant.id))
          .limit(1);
        await db
          .insert(conversations)
          .values({
            id: cid,
            type: "merchant_admin",
            merchantId: targetMerchant.id,
            title: st[0]?.name || targetMerchant.ownerName,
            lastMessagePreview: "",
            createdAt: now,
            updatedAt: now,
          })
          .onConflictDoNothing();
      }
      await db
        .insert(conversationParticipants)
        .values({
          conversationId: cid,
          userId: actor.userId,
          roleInThread: actor.role,
          joinedAt: now,
        })
        .onConflictDoNothing();
      const boot = await bootstrapMessagingForUser(actor);
      if (!boot.ok) return boot;
      const summary = boot.data.conversations.find((c) => c.id === cid);
      if (!summary) return { ok: false, status: 404, error: "Conversation not found." };
      return { ok: true, data: summary };
    }

    // Mock
    const mockDb = getMockDb();
    const targetMerchant =
      actor.role === "admin"
        ? mockDb.merchants.find((m) => m.id === input.merchantId)
        : mockDb.merchants.find((m) => m.owner_user_id === actor.userId);
    if (!targetMerchant) return { ok: false, status: 404, error: "Merchant account not found." };
    if (actor.role !== "admin" && input.merchantId && input.merchantId !== targetMerchant.id) {
      return { ok: false, status: 403, error: "Cannot open another merchant's thread." };
    }
    const boot = await bootstrapMessagingForUser(actor);
    if (!boot.ok) return boot;
    const summary = boot.data.conversations.find(
      (c) => c.type === "merchant_admin" && c.merchantId === targetMerchant.id,
    );
    if (!summary) return { ok: false, status: 404, error: "Conversation not found." };
    return { ok: true, data: summary };
  }

  if (input.type === "customer_complaint") {
    if (actor.role === "merchant") {
      return {
        ok: false,
        status: 403,
        error: "Customer complaints are private between customers and administrators.",
      };
    }
    const orderId = (input.orderId ?? "").trim();
    if (!orderId) {
      return { ok: false, status: 400, error: "An order ID is required to file a complaint." };
    }

    if (isPgStoreEnabled()) {
      await ensurePgSeeded();
      const ordRows = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
      const ord = ordRows[0];
      if (!ord) return { ok: false, status: 404, error: "Order not found." };
      if (actor.role !== "admin" && ord.userId !== actor.userId) {
        return { ok: false, status: 403, error: "You can only complain about your own orders." };
      }
      if (!ord.userId) {
        return { ok: false, status: 400, error: "Order has no associated customer account." };
      }
      const existing = await db
        .select()
        .from(conversations)
        .where(
          and(
            eq(conversations.type, "customer_complaint"),
            eq(conversations.orderId, ord.id),
            eq(conversations.customerUserId, ord.userId),
          ),
        )
        .limit(1);
      const cid = existing[0]?.id ?? `conv-cc-${ord.id}`;
      if (!existing[0]) {
        await db
          .insert(conversations)
          .values({
            id: cid,
            type: "customer_complaint",
            customerUserId: ord.userId,
            orderId: ord.id,
            title: `Order ${ord.id} Complaint`,
            lastMessagePreview: "",
            createdAt: now,
            updatedAt: now,
          })
          .onConflictDoNothing();
      }
      await db
        .insert(conversationParticipants)
        .values({
          conversationId: cid,
          userId: ord.userId,
          roleInThread: "customer",
          joinedAt: now,
        })
        .onConflictDoNothing();
      const boot = await bootstrapMessagingForUser(actor);
      if (!boot.ok) return boot;
      const summary = boot.data.conversations.find((c) => c.id === cid);
      if (!summary) return { ok: false, status: 404, error: "Complaint conversation not found." };
      return { ok: true, data: summary };
    }

    const mockDb = getMockDb();
    const ord = mockDb.orders.find((o) => o.id === orderId);
    if (!ord) return { ok: false, status: 404, error: "Order not found." };
    if (actor.role !== "admin" && ord.user_id !== actor.userId) {
      return { ok: false, status: 403, error: "You can only complain about your own orders." };
    }
    let conv = mockDb.conversations.find(
      (c) => c.type === "customer_complaint" && c.order_id === ord.id,
    );
    if (!conv) {
      conv = {
        id: `conv-cc-${ord.id}`,
        type: "customer_complaint",
        merchant_id: null,
        customer_user_id: ord.user_id,
        product_id: null,
        order_id: ord.id,
        title: `Order ${ord.id} Complaint`,
        last_message_at: null,
        last_message_preview: "",
        created_at: now,
        updated_at: now,
      };
      mockDb.conversations.unshift(conv);
    }
    const boot = await bootstrapMessagingForUser(actor);
    if (!boot.ok) return boot;
    const summary = boot.data.conversations.find((c) => c.id === conv!.id);
    if (!summary) return { ok: false, status: 404, error: "Conversation not found." };
    return { ok: true, data: summary };
  }

  if (input.type === "product_inquiry") {
    const productId = (input.productId ?? "").trim();
    if (!productId) {
      return { ok: false, status: 400, error: "productId is required." };
    }
    if (isPgStoreEnabled()) {
      await ensurePgSeeded();
      const prodRows = await db.select().from(products).where(eq(products.id, productId)).limit(1);
      const prod = prodRows[0];
      if (!prod || prod.status !== "active" || prod.approvalStatus !== "approved") {
        return { ok: false, status: 404, error: "Approved active product not found." };
      }
      const mRows = await db
        .select()
        .from(merchants)
        .where(eq(merchants.id, prod.merchantId))
        .limit(1);
      const merchant = mRows[0];
      if (!merchant) return { ok: false, status: 404, error: "Merchant not found." };
      if (merchant.ownerUserId === actor.userId) {
        return {
          ok: false,
          status: 400,
          error: "Merchants cannot open a customer inquiry on their own product.",
        };
      }
      const existing = await db
        .select()
        .from(conversations)
        .where(
          and(
            eq(conversations.type, "product_inquiry"),
            eq(conversations.productId, prod.id),
            eq(conversations.customerUserId, actor.userId),
          ),
        )
        .limit(1);
      const cid = existing[0]?.id ?? `conv-pi-${crypto.randomUUID().slice(0, 12)}`;
      if (!existing[0]) {
        await db.insert(conversations).values({
          id: cid,
          type: "product_inquiry",
          merchantId: prod.merchantId,
          customerUserId: actor.userId,
          productId: prod.id,
          title: prod.name,
          lastMessagePreview: "",
          createdAt: now,
          updatedAt: now,
        });
      }
      await db
        .insert(conversationParticipants)
        .values({
          conversationId: cid,
          userId: actor.userId,
          roleInThread: actor.role,
          joinedAt: now,
        })
        .onConflictDoNothing();
      if (merchant.ownerUserId) {
        await db
          .insert(conversationParticipants)
          .values({
            conversationId: cid,
            userId: merchant.ownerUserId,
            roleInThread: "merchant",
            joinedAt: now,
          })
          .onConflictDoNothing();
      }
      const boot = await bootstrapMessagingForUser(actor);
      if (!boot.ok) return boot;
      const summary = boot.data.conversations.find((c) => c.id === cid);
      if (!summary) return { ok: false, status: 404, error: "Conversation not found." };
      return { ok: true, data: summary };
    }

    const mockDb = getMockDb();
    const prod = mockDb.products.find((p) => p.id === productId);
    if (!prod || prod.status !== "active" || (prod.approval_status ?? "approved") !== "approved") {
      return { ok: false, status: 404, error: "Approved active product not found." };
    }
    const merchant = mockDb.merchants.find((m) => m.id === prod.merchant_id);
    if (!merchant) return { ok: false, status: 404, error: "Merchant not found." };
    if (merchant.owner_user_id === actor.userId) {
      return {
        ok: false,
        status: 400,
        error: "Merchants cannot open a customer inquiry on their own product.",
      };
    }
    let conv = mockDb.conversations.find(
      (c) =>
        c.type === "product_inquiry" &&
        c.product_id === prod.id &&
        c.customer_user_id === actor.userId,
    );
    if (!conv) {
      conv = {
        id: `conv-pi-${crypto.randomUUID().slice(0, 12)}`,
        type: "product_inquiry",
        merchant_id: prod.merchant_id,
        customer_user_id: actor.userId,
        product_id: prod.id,
        order_id: null,
        title: prod.name,
        last_message_at: null,
        last_message_preview: "",
        created_at: now,
        updated_at: now,
      };
      mockDb.conversations.unshift(conv);
    }
    const boot = await bootstrapMessagingForUser(actor);
    if (!boot.ok) return boot;
    const summary = boot.data.conversations.find((c) => c.id === conv!.id);
    if (!summary) return { ok: false, status: 404, error: "Conversation not found." };
    return { ok: true, data: summary };
  }

  return { ok: false, status: 400, error: "Invalid conversation type." };
}

export async function getConversationMessagesForUser(
  actor: AuthenticatedActor,
  conversationId: string,
): Promise<ServiceResult<{ conversation: ConversationSummary; messages: ChatMessage[] }>> {
  const boot = await bootstrapMessagingForUser(actor);
  if (!boot.ok) return boot;
  const summary = boot.data.conversations.find((c) => c.id === conversationId);
  if (!summary) {
    return { ok: false, status: 403, error: "You do not have access to this conversation." };
  }

  if (isPgStoreEnabled()) {
    const msgRows = await db
      .select()
      .from(messages)
      .where(eq(messages.conversationId, conversationId))
      .orderBy(messages.createdAt);
    const msgIds = msgRows.map((m) => m.id);
    const readsByMsg = new Map<string, string[]>();
    if (msgIds.length > 0) {
      const readRows = await db
        .select()
        .from(messageReads)
        .where(inArray(messageReads.messageId, msgIds));
      for (const rr of readRows) {
        const list = readsByMsg.get(rr.messageId) ?? [];
        list.push(rr.userId);
        readsByMsg.set(rr.messageId, list);
      }
    }

    const dtoList: ChatMessage[] = msgRows.map((m) => {
      const readers = (readsByMsg.get(m.id) ?? []).filter((uid) => uid !== m.senderUserId);
      return {
        id: m.id,
        conversationId: m.conversationId,
        senderUserId: m.senderUserId,
        senderRole: m.senderRole,
        senderName: m.senderName,
        body: m.isHidden && actor.role !== "admin" ? "[Message hidden by moderator]" : m.body,
        isHidden: m.isHidden,
        moderationReason: actor.role === "admin" ? (m.moderationReason ?? null) : null,
        createdAt: m.createdAt,
        updatedAt: m.updatedAt,
        readByOtherCount: readers.length,
        readByUserIds: readers,
      };
    });
    return { ok: true, data: { conversation: summary, messages: dtoList } };
  }

  const mockDb = getMockDb();
  const msgRows = mockDb.messages
    .filter((m) => m.conversation_id === conversationId)
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
  const dtoList: ChatMessage[] = msgRows.map((m) => {
    const readers = mockDb.message_reads
      .filter((r) => r.message_id === m.id && r.user_id !== m.sender_user_id)
      .map((r) => r.user_id);
    return {
      id: m.id,
      conversationId: m.conversation_id,
      senderUserId: m.sender_user_id,
      senderRole: m.sender_role,
      senderName: m.sender_name,
      body: m.is_hidden && actor.role !== "admin" ? "[Message hidden by moderator]" : m.body,
      isHidden: m.is_hidden,
      moderationReason: actor.role === "admin" ? (m.moderation_reason ?? null) : null,
      createdAt: m.created_at,
      updatedAt: m.updated_at,
      readByOtherCount: readers.length,
      readByUserIds: readers,
    };
  });
  return { ok: true, data: { conversation: summary, messages: dtoList } };
}

async function resolveConversationAuthorizedUserIdsPg(
  conv: typeof conversations.$inferSelect,
): Promise<string[]> {
  const adminRoles = await db
    .select({ userId: userRoles.userId })
    .from(userRoles)
    .where(eq(userRoles.role, "admin"));
  const adminIds = adminRoles.map((r) => r.userId);

  if (conv.type === "merchant_general") {
    const merchantRoles = await db
      .select({ userId: userRoles.userId })
      .from(userRoles)
      .where(eq(userRoles.role, "merchant"));
    return Array.from(new Set([...adminIds, ...merchantRoles.map((r) => r.userId)]));
  }
  if (conv.type === "merchant_admin") {
    const m = conv.merchantId
      ? await db
          .select({ ownerUserId: merchants.ownerUserId })
          .from(merchants)
          .where(eq(merchants.id, conv.merchantId))
          .limit(1)
      : [];
    return Array.from(new Set([...adminIds, ...(m[0]?.ownerUserId ? [m[0].ownerUserId] : [])]));
  }
  if (conv.type === "customer_complaint") {
    return Array.from(
      new Set([...adminIds, ...(conv.customerUserId ? [conv.customerUserId] : [])]),
    );
  }
  if (conv.type === "product_inquiry") {
    const m = conv.merchantId
      ? await db
          .select({ ownerUserId: merchants.ownerUserId })
          .from(merchants)
          .where(eq(merchants.id, conv.merchantId))
          .limit(1)
      : [];
    return Array.from(
      new Set([
        ...adminIds,
        ...(conv.customerUserId ? [conv.customerUserId] : []),
        ...(m[0]?.ownerUserId ? [m[0].ownerUserId] : []),
      ]),
    );
  }
  return adminIds;
}

function resolveConversationAuthorizedUserIdsMock(conv: {
  type: ConversationType;
  merchant_id: string | null;
  customer_user_id: string | null;
}): string[] {
  const mockDb = getMockDb();
  const adminIds = mockDb.user_roles.filter((r) => r.role === "admin").map((r) => r.user_id);
  if (conv.type === "merchant_general") {
    const merchantIds = mockDb.user_roles
      .filter((r) => r.role === "merchant")
      .map((r) => r.user_id);
    return Array.from(new Set([...adminIds, ...merchantIds]));
  }
  if (conv.type === "merchant_admin") {
    const m = mockDb.merchants.find((x) => x.id === conv.merchant_id);
    return Array.from(new Set([...adminIds, ...(m?.owner_user_id ? [m.owner_user_id] : [])]));
  }
  if (conv.type === "customer_complaint") {
    return Array.from(
      new Set([...adminIds, ...(conv.customer_user_id ? [conv.customer_user_id] : [])]),
    );
  }
  if (conv.type === "product_inquiry") {
    const m = mockDb.merchants.find((x) => x.id === conv.merchant_id);
    return Array.from(
      new Set([
        ...adminIds,
        ...(conv.customer_user_id ? [conv.customer_user_id] : []),
        ...(m?.owner_user_id ? [m.owner_user_id] : []),
      ]),
    );
  }
  return adminIds;
}

export async function sendConversationMessageForUser(
  actor: AuthenticatedActor,
  conversationId: string,
  rawBody: string,
): Promise<ServiceResult<ChatMessage>> {
  if (actor.accountStatus !== "active") {
    return { ok: false, status: 403, error: "Your account is restricted from sending messages." };
  }
  if (actor.chatRestricted) {
    return {
      ok: false,
      status: 403,
      error: "Your messaging privileges have been restricted by an administrator.",
    };
  }
  const body = rawBody.trim();
  if (!body || body.length > 2000) {
    return {
      ok: false,
      status: 400,
      error: "Message must be between 1 and 2000 characters.",
    };
  }

  const now = new Date().toISOString();
  const preview = body.length > 120 ? `${body.slice(0, 117)}...` : body;

  if (isPgStoreEnabled()) {
    await ensurePgSeeded();
    const convRows = await db
      .select()
      .from(conversations)
      .where(eq(conversations.id, conversationId))
      .limit(1);
    const conv = convRows[0];
    if (!conv) return { ok: false, status: 404, error: "Conversation not found." };
    const acc = await checkConversationAccessPg(actor, conv);
    if (!acc.allowed) {
      return { ok: false, status: 403, error: acc.reason ?? "Forbidden" };
    }

    const msgId = crypto.randomUUID();
    await db.transaction(async (tx) => {
      await tx.insert(messages).values({
        id: msgId,
        conversationId,
        senderUserId: actor.userId,
        senderRole: actor.role,
        senderName: actor.displayName,
        body,
        isHidden: false,
        createdAt: now,
        updatedAt: now,
      });
      await tx
        .update(conversations)
        .set({ lastMessageAt: now, lastMessagePreview: preview, updatedAt: now })
        .where(eq(conversations.id, conversationId));
      await tx
        .insert(conversationParticipants)
        .values({
          conversationId,
          userId: actor.userId,
          roleInThread: actor.role,
          lastReadAt: now,
          joinedAt: now,
        })
        .onConflictDoUpdate({
          target: [conversationParticipants.conversationId, conversationParticipants.userId],
          set: { lastReadAt: now },
        });
      await tx
        .insert(messageReads)
        .values({ messageId: msgId, userId: actor.userId, readAt: now })
        .onConflictDoNothing();
    });

    const dto: ChatMessage = {
      id: msgId,
      conversationId,
      senderUserId: actor.userId,
      senderRole: actor.role,
      senderName: actor.displayName,
      body,
      isHidden: false,
      moderationReason: null,
      createdAt: now,
      updatedAt: now,
      readByOtherCount: 0,
      readByUserIds: [],
    };

    const recipients = (await resolveConversationAuthorizedUserIdsPg(conv)).filter(
      (uid) => uid !== actor.userId,
    );
    publishToUsers(recipients, "message:new", {
      conversationId,
      type: conv.type,
      message: dto,
    });
    if (conv.type !== "merchant_general") {
      for (const rid of recipients) {
        const prefRow = await db
          .select({ preferences: profiles.preferences })
          .from(profiles)
          .where(eq(profiles.id, rid))
          .limit(1);
        const prefs = parsePreferences(prefRow[0]?.preferences);
        if (!prefs.inAppMessages) continue;
        await createInAppNotification({
          userId: rid,
          type: "new_message",
          title: `New message from ${actor.displayName}`,
          body: preview,
          link: `/messages?conversation=${encodeURIComponent(conversationId)}`,
          metadata: { conversationId, type: conv.type },
          dedupeKey: `msg:${msgId}:${rid}`,
        });
      }
    }

    return { ok: true, data: dto };
  }

  const mockDb = getMockDb();
  const conv = mockDb.conversations.find((c) => c.id === conversationId);
  if (!conv) return { ok: false, status: 404, error: "Conversation not found." };
  const acc = checkConversationAccessMock(actor, conv);
  if (!acc.allowed) return { ok: false, status: 403, error: acc.reason ?? "Forbidden" };

  const msgId = crypto.randomUUID();
  mockDb.messages.push({
    id: msgId,
    conversation_id: conversationId,
    sender_user_id: actor.userId,
    sender_role: actor.role,
    sender_name: actor.displayName,
    body,
    is_hidden: false,
    moderated_at: null,
    moderated_by: null,
    moderation_reason: null,
    created_at: now,
    updated_at: now,
  });
  conv.last_message_at = now;
  conv.last_message_preview = preview;
  conv.updated_at = now;
  mockDb.message_reads.push({ message_id: msgId, user_id: actor.userId, read_at: now });

  const dto: ChatMessage = {
    id: msgId,
    conversationId,
    senderUserId: actor.userId,
    senderRole: actor.role,
    senderName: actor.displayName,
    body,
    isHidden: false,
    moderationReason: null,
    createdAt: now,
    updatedAt: now,
    readByOtherCount: 0,
    readByUserIds: [],
  };
  const recipients = resolveConversationAuthorizedUserIdsMock(conv).filter(
    (uid) => uid !== actor.userId,
  );
  publishToUsers(recipients, "message:new", { conversationId, type: conv.type, message: dto });
  if (conv.type !== "merchant_general") {
    for (const rid of recipients) {
      const prof = mockDb.profiles.find((p) => p.id === rid);
      if (!parsePreferences(prof?.preferences).inAppMessages) continue;
      await createInAppNotification({
        userId: rid,
        type: "new_message",
        title: `New message from ${actor.displayName}`,
        body: preview,
        link: `/messages?conversation=${encodeURIComponent(conversationId)}`,
        metadata: { conversationId, type: conv.type },
        dedupeKey: `msg:${msgId}:${rid}`,
      });
    }
  }

  return { ok: true, data: dto };
}

export async function markConversationReadForUser(
  actor: AuthenticatedActor,
  conversationId: string,
): Promise<ServiceResult<{ markedCount: number }>> {
  const now = new Date().toISOString();

  if (isPgStoreEnabled()) {
    await ensurePgSeeded();
    const convRows = await db
      .select()
      .from(conversations)
      .where(eq(conversations.id, conversationId))
      .limit(1);
    const conv = convRows[0];
    if (!conv) return { ok: false, status: 404, error: "Conversation not found." };
    const acc = await checkConversationAccessPg(actor, conv);
    if (!acc.allowed) return { ok: false, status: 403, error: acc.reason ?? "Forbidden" };

    const msgRows = await db
      .select({ id: messages.id, senderUserId: messages.senderUserId })
      .from(messages)
      .where(eq(messages.conversationId, conversationId));
    const existingReads = await db
      .select({ messageId: messageReads.messageId })
      .from(messageReads)
      .where(eq(messageReads.userId, actor.userId));
    const alreadyRead = new Set(existingReads.map((r) => r.messageId));
    const toMark = msgRows.filter((m) => m.senderUserId !== actor.userId && !alreadyRead.has(m.id));

    if (toMark.length > 0) {
      await db
        .insert(messageReads)
        .values(toMark.map((m) => ({ messageId: m.id, userId: actor.userId, readAt: now })))
        .onConflictDoNothing();
    }
    await db
      .insert(conversationParticipants)
      .values({
        conversationId,
        userId: actor.userId,
        roleInThread: actor.role,
        lastReadAt: now,
        joinedAt: now,
      })
      .onConflictDoUpdate({
        target: [conversationParticipants.conversationId, conversationParticipants.userId],
        set: { lastReadAt: now },
      });

    if (toMark.length > 0) {
      const recipients = await resolveConversationAuthorizedUserIdsPg(conv);
      publishToUsers(recipients, "message:read", {
        conversationId,
        readerUserId: actor.userId,
        messageIds: toMark.map((m) => m.id),
      });
    }
    return { ok: true, data: { markedCount: toMark.length } };
  }

  const mockDb = getMockDb();
  const conv = mockDb.conversations.find((c) => c.id === conversationId);
  if (!conv) return { ok: false, status: 404, error: "Conversation not found." };
  const acc = checkConversationAccessMock(actor, conv);
  if (!acc.allowed) return { ok: false, status: 403, error: acc.reason ?? "Forbidden" };

  const already = new Set(
    mockDb.message_reads.filter((r) => r.user_id === actor.userId).map((r) => r.message_id),
  );
  const toMark = mockDb.messages.filter(
    (m) =>
      m.conversation_id === conversationId &&
      m.sender_user_id !== actor.userId &&
      !already.has(m.id),
  );
  for (const m of toMark) {
    mockDb.message_reads.push({ message_id: m.id, user_id: actor.userId, read_at: now });
  }
  if (toMark.length > 0) {
    const recipients = resolveConversationAuthorizedUserIdsMock(conv);
    publishToUsers(recipients, "message:read", {
      conversationId,
      readerUserId: actor.userId,
      messageIds: toMark.map((m) => m.id),
    });
  }
  return { ok: true, data: { markedCount: toMark.length } };
}

// ============================================================================
// ADMIN MERCHANT SALES STATISTICS
// ============================================================================

export async function getAdminMerchantSalesStats(
  actor: AuthenticatedActor,
): Promise<ServiceResult<MerchantSalesStat[]>> {
  if (actor.role !== "admin") {
    return { ok: false, status: 403, error: "Administrator access required." };
  }

  if (isPgStoreEnabled()) {
    await ensurePgSeeded();
    const [allMerchants, allStores, allProducts, allOrders, allItems, allUsers] = await Promise.all(
      [
        db.select().from(merchants),
        db.select().from(stores),
        db.select().from(products),
        db.select().from(orders),
        db.select().from(orderItems),
        db.select().from(users),
      ],
    );

    const storeMap = new Map(allStores.map((s) => [s.merchantId, s]));
    const orderMap = new Map(allOrders.map((o) => [o.id, o]));
    const userMap = new Map(allUsers.map((u) => [u.id, u]));

    const prodStats = new Map<
      string,
      { total: number; approved: number; pending: number; rejected: number }
    >();
    for (const p of allProducts) {
      const cur = prodStats.get(p.merchantId) ?? { total: 0, approved: 0, pending: 0, rejected: 0 };
      cur.total += 1;
      if (p.approvalStatus === "approved") cur.approved += 1;
      else if (p.approvalStatus === "pending") cur.pending += 1;
      else if (p.approvalStatus === "rejected") cur.rejected += 1;
      prodStats.set(p.merchantId, cur);
    }

    const salesStats = new Map<
      string,
      {
        unitsSold: number;
        unitsDelivered: number;
        completedOrderIds: Set<string>;
        totalRevenue: number;
      }
    >();
    for (const oi of allItems) {
      const ord = orderMap.get(oi.orderId);
      if (ord?.status === "cancelled") continue;
      if (oi.status === "pending" || oi.status === "rejected" || oi.status === "cancelled") {
        continue;
      }
      const cur = salesStats.get(oi.merchantId) ?? {
        unitsSold: 0,
        unitsDelivered: 0,
        completedOrderIds: new Set<string>(),
        totalRevenue: 0,
      };
      cur.unitsSold += Number(oi.quantity ?? 0);
      cur.totalRevenue += Number(oi.price ?? 0) * Number(oi.quantity ?? 0);
      if (oi.status === "delivered" || ord?.status === "delivered") {
        cur.unitsDelivered += Number(oi.quantity ?? 0);
        cur.completedOrderIds.add(oi.orderId);
      }
      salesStats.set(oi.merchantId, cur);
    }

    const list: MerchantSalesStat[] = allMerchants.map((m) => {
      const st = storeMap.get(m.id);
      const owner = m.ownerUserId ? userMap.get(m.ownerUserId) : undefined;
      const ps = prodStats.get(m.id) ?? { total: 0, approved: 0, pending: 0, rejected: 0 };
      const ss = salesStats.get(m.id);
      return {
        merchantId: m.id,
        storeName: st?.name || m.ownerName,
        ownerName: m.ownerName,
        ownerUserId: m.ownerUserId ?? null,
        email: m.email,
        reviewStatus: m.reviewStatus as "pending" | "approved" | "rejected",
        accountStatus: m.status as "active" | "suspended",
        userAccountStatus:
          (owner?.accountStatus as "active" | "suspended" | "banned" | undefined) ?? "active",
        chatRestricted: Boolean(owner?.chatRestricted),
        totalProducts: ps.total,
        approvedProducts: ps.approved,
        pendingProducts: ps.pending,
        rejectedProducts: ps.rejected,
        unitsSold: ss?.unitsSold ?? 0,
        unitsDelivered: ss?.unitsDelivered ?? 0,
        completedOrders: ss?.completedOrderIds.size ?? 0,
        totalRevenue: Math.round((ss?.totalRevenue ?? 0) * 100) / 100,
        joinedAt: m.joinedAt,
      };
    });
    return { ok: true, data: list };
  }

  const mockDb = getMockDb();
  const orderMap = new Map(mockDb.orders.map((o) => [o.id, o]));
  const list: MerchantSalesStat[] = mockDb.merchants.map((m) => {
    const st = mockDb.stores.find((s) => s.merchant_id === m.id);
    const mod = m.owner_user_id ? mockDb.userModeration.get(m.owner_user_id) : undefined;
    const mProds = mockDb.products.filter((p) => p.merchant_id === m.id);
    let unitsSold = 0;
    let unitsDelivered = 0;
    let totalRevenue = 0;
    const completedIds = new Set<string>();
    for (const oi of mockDb.order_items.filter((x) => x.merchant_id === m.id)) {
      const ord = orderMap.get(oi.order_id);
      if (ord?.status === "cancelled") continue;
      if (oi.status === "pending" || oi.status === "rejected" || oi.status === "cancelled") {
        continue;
      }
      unitsSold += oi.quantity;
      totalRevenue += oi.price * oi.quantity;
      if (oi.status === "delivered" || ord?.status === "delivered") {
        unitsDelivered += oi.quantity;
        completedIds.add(oi.order_id);
      }
    }
    return {
      merchantId: m.id,
      storeName: st?.name || m.owner_name,
      ownerName: m.owner_name,
      ownerUserId: m.owner_user_id ?? null,
      email: m.email,
      reviewStatus: m.review_status as "pending" | "approved" | "rejected",
      accountStatus: m.status as "active" | "suspended",
      userAccountStatus: mod?.account_status ?? "active",
      chatRestricted: Boolean(mod?.chat_restricted),
      totalProducts: mProds.length,
      approvedProducts: mProds.filter((p) => (p.approval_status ?? "approved") === "approved")
        .length,
      pendingProducts: mProds.filter((p) => p.approval_status === "pending").length,
      rejectedProducts: mProds.filter((p) => p.approval_status === "rejected").length,
      unitsSold,
      unitsDelivered,
      completedOrders: completedIds.size,
      totalRevenue: Math.round(totalRevenue * 100) / 100,
      joinedAt: m.joined_at,
    };
  });
  return { ok: true, data: list };
}

// ============================================================================
// MODERATION REPORTS, USER SUSPENSION / BANNING & AUDIT LOG
// ============================================================================

export async function submitModerationReportForUser(
  actor: AuthenticatedActor,
  input: {
    targetUserId?: string;
    conversationId?: string;
    messageId?: string;
    reason: string;
    details?: string;
  },
): Promise<ServiceResult<{ id: string }>> {
  if (actor.accountStatus !== "active") {
    return { ok: false, status: 403, error: "Restricted accounts cannot submit reports." };
  }
  const reason = input.reason.trim();
  const details = (input.details ?? "").trim().slice(0, 1000);
  if (reason.length < 3 || reason.length > 200) {
    return { ok: false, status: 400, error: "Report reason must be 3-200 characters." };
  }
  const now = new Date().toISOString();
  const id = crypto.randomUUID();

  if (isPgStoreEnabled()) {
    await ensurePgSeeded();
    let targetUserId = input.targetUserId?.trim() || null;
    const conversationId = input.conversationId?.trim() || null;
    const messageId = input.messageId?.trim() || null;

    if (conversationId) {
      const conv = (
        await db.select().from(conversations).where(eq(conversations.id, conversationId)).limit(1)
      )[0];
      if (!conv) return { ok: false, status: 404, error: "Conversation not found." };
      const acc = await checkConversationAccessPg(actor, conv);
      if (!acc.allowed) return { ok: false, status: 403, error: "Forbidden" };
    }
    if (messageId) {
      const msg = (await db.select().from(messages).where(eq(messages.id, messageId)).limit(1))[0];
      if (!msg) return { ok: false, status: 404, error: "Message not found." };
      if (!targetUserId) targetUserId = msg.senderUserId;
    }

    await db.insert(moderationReports).values({
      id,
      reporterUserId: actor.userId,
      targetUserId,
      conversationId,
      messageId,
      reason,
      details,
      status: "pending",
      createdAt: now,
    });

    const admins = await db
      .select({ userId: userRoles.userId })
      .from(userRoles)
      .where(eq(userRoles.role, "admin"));
    for (const a of admins) {
      await createInAppNotification({
        userId: a.userId,
        type: "moderation_report",
        title: "New moderation report submitted",
        body: `${actor.displayName} reported: ${reason}`,
        link: "/admin/users",
        metadata: { reportId: id, conversationId, messageId },
        dedupeKey: `report:${id}:${a.userId}`,
      });
    }
    publishToRoles(["admin"], "moderation:updated", { reportId: id });
    return { ok: true, data: { id } };
  }

  const mockDb = getMockDb();
  let targetUserId = input.targetUserId?.trim() || null;
  const conversationId = input.conversationId?.trim() || null;
  const messageId = input.messageId?.trim() || null;
  if (conversationId) {
    const conv = mockDb.conversations.find((c) => c.id === conversationId);
    if (!conv || !checkConversationAccessMock(actor, conv).allowed) {
      return { ok: false, status: 403, error: "Forbidden" };
    }
  }
  if (messageId) {
    const msg = mockDb.messages.find((m) => m.id === messageId);
    if (!msg) return { ok: false, status: 404, error: "Message not found." };
    if (!targetUserId) targetUserId = msg.sender_user_id;
  }
  mockDb.moderation_reports.unshift({
    id,
    reporter_user_id: actor.userId,
    target_user_id: targetUserId,
    conversation_id: conversationId,
    message_id: messageId,
    reason,
    details,
    status: "pending",
    created_at: now,
    resolved_at: null,
    resolved_by: null,
  });
  for (const a of mockDb.user_roles.filter((r) => r.role === "admin")) {
    await createInAppNotification({
      userId: a.user_id,
      type: "moderation_report",
      title: "New moderation report submitted",
      body: `${actor.displayName} reported: ${reason}`,
      link: "/admin/users",
      metadata: { reportId: id, conversationId, messageId },
      dedupeKey: `report:${id}:${a.user_id}`,
    });
  }
  publishToRoles(["admin"], "moderation:updated", { reportId: id });
  return { ok: true, data: { id } };
}

export async function getAdminModerationOverview(actor: AuthenticatedActor): Promise<
  ServiceResult<{
    users: Array<{
      id: string;
      email: string;
      displayName: string;
      role: AppRole;
      accountStatus: "active" | "suspended" | "banned";
      suspendedUntil: string | null;
      banReason: string | null;
      chatRestricted: boolean;
      createdAt: string;
    }>;
    reports: ModerationReportItem[];
    actions: ModerationActionItem[];
  }>
> {
  if (actor.role !== "admin") {
    return { ok: false, status: 403, error: "Administrator access required." };
  }

  if (isPgStoreEnabled()) {
    await ensurePgSeeded();
    const [allUsers, allRoles, allReports, allActions, allConvs, allMsgs] = await Promise.all([
      db.select().from(users).orderBy(desc(users.createdAt)),
      db.select().from(userRoles),
      db.select().from(moderationReports).orderBy(desc(moderationReports.createdAt)),
      db.select().from(moderationActions).orderBy(desc(moderationActions.createdAt)).limit(100),
      db.select({ id: conversations.id, title: conversations.title }).from(conversations),
      db.select({ id: messages.id, body: messages.body }).from(messages),
    ]);

    const roleByUser = new Map<string, AppRole>();
    for (const r of allRoles) {
      const prev = roleByUser.get(r.userId);
      if (r.role === "admin" || (r.role === "merchant" && prev !== "admin") || !prev) {
        roleByUser.set(r.userId, r.role as AppRole);
      }
    }
    const userMap = new Map(allUsers.map((u) => [u.id, u]));
    const convMap = new Map(allConvs.map((c) => [c.id, c]));
    const msgMap = new Map(allMsgs.map((m) => [m.id, m]));

    return {
      ok: true,
      data: {
        users: allUsers.map((u) => ({
          id: u.id,
          email: u.email,
          displayName: u.displayName,
          role: roleByUser.get(u.id) ?? "customer",
          accountStatus:
            u.accountStatus === "banned" || u.accountStatus === "suspended"
              ? u.accountStatus
              : "active",
          suspendedUntil: u.suspendedUntil ?? null,
          banReason: u.banReason ?? null,
          chatRestricted: Boolean(u.chatRestricted),
          createdAt: u.createdAt,
        })),
        reports: allReports.map((r) => {
          const rep = userMap.get(r.reporterUserId);
          const tgt = r.targetUserId ? userMap.get(r.targetUserId) : undefined;
          return {
            id: r.id,
            reporterUserId: r.reporterUserId,
            reporterName: rep?.displayName ?? "User",
            reporterRole: roleByUser.get(r.reporterUserId) ?? "customer",
            targetUserId: r.targetUserId ?? null,
            targetName: tgt?.displayName ?? null,
            targetRole: r.targetUserId ? (roleByUser.get(r.targetUserId) ?? "customer") : null,
            targetAccountStatus:
              (tgt?.accountStatus as "active" | "suspended" | "banned" | undefined) ?? null,
            targetChatRestricted: Boolean(tgt?.chatRestricted),
            conversationId: r.conversationId ?? null,
            conversationTitle: r.conversationId
              ? (convMap.get(r.conversationId)?.title ?? null)
              : null,
            messageId: r.messageId ?? null,
            messageBody: r.messageId ? (msgMap.get(r.messageId)?.body ?? null) : null,
            reason: r.reason,
            details: r.details,
            status: r.status as "pending" | "reviewed" | "dismissed",
            createdAt: r.createdAt,
            resolvedAt: r.resolvedAt ?? null,
            resolvedBy: r.resolvedBy ?? null,
          };
        }),
        actions: allActions.map((a) => ({
          id: a.id,
          targetUserId: a.targetUserId ?? null,
          targetName: a.targetUserId ? (userMap.get(a.targetUserId)?.displayName ?? null) : null,
          merchantId: a.merchantId ?? null,
          conversationId: a.conversationId ?? null,
          messageId: a.messageId ?? null,
          reviewId: a.reviewId ?? null,
          reportId: a.reportId ?? null,
          actionType: a.actionType,
          reason: a.reason,
          durationHours: a.durationHours ?? null,
          expiresAt: a.expiresAt ?? null,
          actorAdminId: a.actorAdminId,
          actorAdminName: userMap.get(a.actorAdminId)?.displayName ?? null,
          createdAt: a.createdAt,
        })),
      },
    };
  }

  const mockDb = getMockDb();
  const userMap = new Map(mockDb.users.map((u) => [u.id, u]));
  return {
    ok: true,
    data: {
      users: mockDb.users.map((u) => {
        const mod = mockDb.userModeration.get(u.id);
        return {
          id: u.id,
          email: u.email,
          displayName: u.display_name,
          role: getUserRole(mockDb, u.id),
          accountStatus: mod?.account_status ?? "active",
          suspendedUntil: mod?.suspended_until ?? null,
          banReason: mod?.ban_reason ?? null,
          chatRestricted: Boolean(mod?.chat_restricted),
          createdAt: u.created_at,
        };
      }),
      reports: mockDb.moderation_reports.map((r) => {
        const rep = userMap.get(r.reporter_user_id);
        const tgt = r.target_user_id ? userMap.get(r.target_user_id) : undefined;
        const tgtMod = r.target_user_id ? mockDb.userModeration.get(r.target_user_id) : undefined;
        return {
          id: r.id,
          reporterUserId: r.reporter_user_id,
          reporterName: rep?.display_name ?? "User",
          reporterRole: getUserRole(mockDb, r.reporter_user_id),
          targetUserId: r.target_user_id,
          targetName: tgt?.display_name ?? null,
          targetRole: r.target_user_id ? getUserRole(mockDb, r.target_user_id) : null,
          targetAccountStatus: tgtMod?.account_status ?? (tgt ? "active" : null),
          targetChatRestricted: Boolean(tgtMod?.chat_restricted),
          conversationId: r.conversation_id,
          conversationTitle: r.conversation_id
            ? (mockDb.conversations.find((c) => c.id === r.conversation_id)?.title ?? null)
            : null,
          messageId: r.message_id,
          messageBody: r.message_id
            ? (mockDb.messages.find((m) => m.id === r.message_id)?.body ?? null)
            : null,
          reason: r.reason,
          details: r.details,
          status: r.status,
          createdAt: r.created_at,
          resolvedAt: r.resolved_at,
          resolvedBy: r.resolved_by,
        };
      }),
      actions: mockDb.moderation_actions.map((a) => ({
        id: a.id,
        targetUserId: a.target_user_id,
        targetName: a.target_user_id ? (userMap.get(a.target_user_id)?.display_name ?? null) : null,
        merchantId: a.merchant_id,
        conversationId: a.conversation_id,
        messageId: a.message_id,
        reviewId: a.review_id,
        reportId: a.report_id,
        actionType: a.action_type,
        reason: a.reason,
        durationHours: a.duration_hours,
        expiresAt: a.expires_at,
        actorAdminId: a.actor_admin_id,
        actorAdminName: userMap.get(a.actor_admin_id)?.display_name ?? null,
        createdAt: a.created_at,
      })),
    },
  };
}

export type AdminModerationActionType =
  | "suspend_user"
  | "ban_user"
  | "restrict_chat"
  | "lift_restriction"
  | "hide_message"
  | "unhide_message"
  | "dismiss_report"
  | "resolve_report";

export async function performAdminModerationAction(
  actor: AuthenticatedActor,
  input: {
    actionType: AdminModerationActionType;
    targetUserId?: string;
    messageId?: string;
    reportId?: string;
    reason?: string;
    durationHours?: number;
  },
): Promise<ServiceResult<{ ok: true }>> {
  if (actor.role !== "admin") {
    return { ok: false, status: 403, error: "Administrator access required." };
  }
  const targetUserId = input.targetUserId?.trim() || null;
  if (targetUserId && targetUserId === actor.userId && input.actionType !== "dismiss_report") {
    return {
      ok: false,
      status: 400,
      error: "You cannot apply moderation restrictions to yourself.",
    };
  }
  const reason = (input.reason ?? "").trim().slice(0, 500);
  const durationHours =
    typeof input.durationHours === "number" &&
    Number.isFinite(input.durationHours) &&
    input.durationHours > 0
      ? Math.round(input.durationHours)
      : null;
  const now = new Date().toISOString();
  const expiresAt = durationHours
    ? new Date(Date.now() + durationHours * 3600_000).toISOString()
    : null;

  if (isPgStoreEnabled()) {
    await ensurePgSeeded();

    if (
      (input.actionType === "suspend_user" ||
        input.actionType === "ban_user" ||
        input.actionType === "restrict_chat" ||
        input.actionType === "lift_restriction") &&
      !targetUserId
    ) {
      return { ok: false, status: 400, error: "targetUserId is required." };
    }

    if (input.actionType === "suspend_user" && targetUserId) {
      await db
        .update(users)
        .set({ accountStatus: "suspended", suspendedUntil: expiresAt, banReason: reason || null })
        .where(eq(users.id, targetUserId));
      await pgRevokeUserSessions(targetUserId);
    } else if (input.actionType === "ban_user" && targetUserId) {
      await db
        .update(users)
        .set({ accountStatus: "banned", suspendedUntil: null, banReason: reason || null })
        .where(eq(users.id, targetUserId));
      await pgRevokeUserSessions(targetUserId);
    } else if (input.actionType === "restrict_chat" && targetUserId) {
      await db.update(users).set({ chatRestricted: true }).where(eq(users.id, targetUserId));
      await createInAppNotification({
        userId: targetUserId,
        type: "moderation_notice",
        title: "Messaging restricted",
        body: reason
          ? `Your chat access was restricted: ${reason}`
          : "Your chat access was restricted by an administrator.",
        link: "/messages",
      });
    } else if (input.actionType === "lift_restriction" && targetUserId) {
      await db
        .update(users)
        .set({
          accountStatus: "active",
          suspendedUntil: null,
          banReason: null,
          chatRestricted: false,
        })
        .where(eq(users.id, targetUserId));
      await createInAppNotification({
        userId: targetUserId,
        type: "moderation_notice",
        title: "Account restrictions lifted",
        body: "Your Yosti Store account restrictions have been lifted.",
        link: "/profile",
      });
    } else if (
      (input.actionType === "hide_message" || input.actionType === "unhide_message") &&
      input.messageId
    ) {
      const [updatedMsg] = await db
        .update(messages)
        .set({
          isHidden: input.actionType === "hide_message",
          moderatedAt: now,
          moderatedBy: actor.userId,
          moderationReason: input.actionType === "hide_message" ? reason || null : null,
        })
        .where(eq(messages.id, input.messageId))
        .returning();
      if (!updatedMsg) return { ok: false, status: 404, error: "Message not found." };
      publishToAll("message:moderated", {
        conversationId: updatedMsg.conversationId,
        messageId: updatedMsg.id,
        isHidden: updatedMsg.isHidden,
      });
    }

    if (input.reportId) {
      const nextRepStatus = input.actionType === "dismiss_report" ? "dismissed" : "reviewed";
      await db
        .update(moderationReports)
        .set({ status: nextRepStatus, resolvedAt: now, resolvedBy: actor.userId })
        .where(eq(moderationReports.id, input.reportId));
    }

    await db.insert(moderationActions).values({
      id: crypto.randomUUID(),
      targetUserId,
      messageId: input.messageId ?? null,
      reportId: input.reportId ?? null,
      actionType: input.actionType,
      reason,
      durationHours,
      expiresAt,
      actorAdminId: actor.userId,
      createdAt: now,
    });

    if (targetUserId) {
      publishToUsers([targetUserId], "moderation:updated", {
        targetUserId,
        actionType: input.actionType,
      });
    }
    publishToRoles(["admin"], "moderation:updated", { actionType: input.actionType, targetUserId });
    return { ok: true, data: { ok: true } };
  }

  // Mock Store implementation
  const mockDb = getMockDb();
  if (
    (input.actionType === "suspend_user" ||
      input.actionType === "ban_user" ||
      input.actionType === "restrict_chat" ||
      input.actionType === "lift_restriction") &&
    !targetUserId
  ) {
    return { ok: false, status: 400, error: "targetUserId is required." };
  }
  if (targetUserId) {
    const cur = mockDb.userModeration.get(targetUserId) ?? {
      account_status: "active" as const,
      suspended_until: null,
      ban_reason: null,
      chat_restricted: false,
    };
    if (input.actionType === "suspend_user") {
      cur.account_status = "suspended";
      cur.suspended_until = expiresAt;
      cur.ban_reason = reason || null;
      revokeUserSessions(targetUserId);
    } else if (input.actionType === "ban_user") {
      cur.account_status = "banned";
      cur.suspended_until = null;
      cur.ban_reason = reason || null;
      revokeUserSessions(targetUserId);
    } else if (input.actionType === "restrict_chat") {
      cur.chat_restricted = true;
    } else if (input.actionType === "lift_restriction") {
      cur.account_status = "active";
      cur.suspended_until = null;
      cur.ban_reason = null;
      cur.chat_restricted = false;
    }
    mockDb.userModeration.set(targetUserId, cur);
  }
  if (
    (input.actionType === "hide_message" || input.actionType === "unhide_message") &&
    input.messageId
  ) {
    const msg = mockDb.messages.find((m) => m.id === input.messageId);
    if (!msg) return { ok: false, status: 404, error: "Message not found." };
    msg.is_hidden = input.actionType === "hide_message";
    msg.moderated_at = now;
    msg.moderated_by = actor.userId;
    msg.moderation_reason = msg.is_hidden ? reason || null : null;
    publishToAll("message:moderated", {
      conversationId: msg.conversation_id,
      messageId: msg.id,
      isHidden: msg.is_hidden,
    });
  }
  if (input.reportId) {
    const rep = mockDb.moderation_reports.find((r) => r.id === input.reportId);
    if (rep) {
      rep.status = input.actionType === "dismiss_report" ? "dismissed" : "reviewed";
      rep.resolved_at = now;
      rep.resolved_by = actor.userId;
    }
  }
  mockDb.moderation_actions.unshift({
    id: crypto.randomUUID(),
    target_user_id: targetUserId,
    merchant_id: null,
    conversation_id: null,
    message_id: input.messageId ?? null,
    review_id: null,
    report_id: input.reportId ?? null,
    action_type: input.actionType,
    reason,
    duration_hours: durationHours,
    expires_at: expiresAt,
    actor_admin_id: actor.userId,
    created_at: now,
  });
  if (targetUserId) {
    publishToUsers([targetUserId], "moderation:updated", {
      targetUserId,
      actionType: input.actionType,
    });
  }
  publishToRoles(["admin"], "moderation:updated", { actionType: input.actionType, targetUserId });
  return { ok: true, data: { ok: true } };
}

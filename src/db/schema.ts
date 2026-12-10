import { relations, sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const appKv = pgTable("app_kv", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

export const users = pgTable(
  "users",
  {
    id: text("id").primaryKey(),
    uid: text("uid").unique(),
    email: text("email").notNull().unique(),
    passwordHash: text("password_hash"),
    displayName: text("display_name").notNull(),
    emailVerified: boolean("email_verified").notNull().default(false),
    accountStatus: text("account_status").notNull().default("active"),
    suspendedUntil: text("suspended_until"),
    banReason: text("ban_reason"),
    chatRestricted: boolean("chat_restricted").notNull().default(false),
    createdAt: text("created_at").notNull(),
  },
  (t) => [
    index("idx_users_email").on(t.email),
    check("chk_users_account_status", sql`${t.accountStatus} IN ('active', 'suspended', 'banned')`),
  ],
);

export const sessions = pgTable(
  "sessions",
  {
    tokenHash: text("token_hash").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: bigint("expires_at", { mode: "number" }).notNull(),
    isRecovery: boolean("is_recovery").notNull().default(false),
    createdAt: text("created_at").notNull(),
  },
  (t) => [index("idx_sessions_user_id").on(t.userId)],
);

export const resetTokens = pgTable(
  "reset_tokens",
  {
    tokenHash: text("token_hash").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: bigint("expires_at", { mode: "number" }).notNull(),
    used: boolean("used").notNull().default(false),
    createdAt: text("created_at").notNull(),
  },
  (t) => [index("idx_reset_tokens_user_id").on(t.userId)],
);

export const profiles = pgTable("profiles", {
  id: text("id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  displayName: text("display_name").notNull(),
  email: text("email").notNull(),
  createdAt: text("created_at").notNull(),
  preferences: jsonb("preferences").$type<Record<string, unknown>>().notNull().default({}),
  preferredLanguage: text("preferred_language"),
});

export const userRoles = pgTable(
  "user_roles",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: text("role").notNull(),
  },
  (t) => [
    index("idx_user_roles_user_id").on(t.userId),
    uniqueIndex("uq_user_roles_user_role").on(t.userId, t.role),
    check("chk_user_roles_role", sql`${t.role} IN ('customer', 'merchant', 'admin')`),
  ],
);

export const categories = pgTable("categories", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  description: text("description").notNull(),
  image: text("image").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  active: boolean("active").notNull().default(true),
  createdAt: text("created_at").notNull(),
});

export const merchants = pgTable(
  "merchants",
  {
    id: text("id").primaryKey(),
    ownerUserId: text("owner_user_id").references(() => users.id, { onDelete: "set null" }),
    ownerName: text("owner_name").notNull(),
    email: text("email").notNull(),
    categories: jsonb("categories").$type<string[]>().notNull().default([]),
    status: text("status").notNull().default("suspended"),
    approved: boolean("approved").notNull().default(false),
    reviewStatus: text("review_status").notNull().default("pending"),
    reviewedAt: text("reviewed_at"),
    reviewRound: integer("review_round").notNull().default(0),
    joinedAt: text("joined_at").notNull(),
  },
  (t) => [
    index("idx_merchants_owner_user_id").on(t.ownerUserId),
    check("chk_merchants_status", sql`${t.status} IN ('active', 'suspended')`),
    check(
      "chk_merchants_review_status",
      sql`${t.reviewStatus} IN ('pending', 'approved', 'rejected')`,
    ),
  ],
);

export const stores = pgTable(
  "stores",
  {
    merchantId: text("merchant_id")
      .primaryKey()
      .references(() => merchants.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description").notNull(),
    logo: text("logo").notNull(),
    email: text("email").notNull(),
    phone: text("phone").notNull(),
    city: text("city").notNull(),
    status: text("status").notNull().default("suspended"),
    isMain: boolean("is_main").notNull().default(false),
  },
  (t) => [check("chk_stores_status", sql`${t.status} IN ('active', 'suspended')`)],
);

export const products = pgTable(
  "products",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    description: text("description").notNull(),
    price: doublePrecision("price").notNull(),
    originalPrice: doublePrecision("original_price"),
    category: text("category").notNull(),
    image: text("image").notNull(),
    images: jsonb("images").$type<string[]>().notNull().default([]),
    rating: doublePrecision("rating").notNull().default(0),
    reviewCount: integer("review_count").notNull().default(0),
    stock: integer("stock").notNull().default(0),
    sku: text("sku").notNull().unique(),
    merchantId: text("merchant_id")
      .notNull()
      .references(() => merchants.id, { onDelete: "cascade" }),
    featured: boolean("featured").notNull().default(false),
    tags: jsonb("tags").$type<string[]>().notNull().default([]),
    createdAt: text("created_at").notNull(),
    status: text("status").notNull().default("active"),
    approvalStatus: text("approval_status").notNull().default("approved"),
    approvalNote: text("approval_note"),
    submittedAt: text("submitted_at"),
    reviewedAt: text("reviewed_at"),
    reviewedBy: text("reviewed_by"),
    source: text("source").notNull().default("merchant"),
  },
  (t) => [
    index("idx_products_merchant_id").on(t.merchantId),
    index("idx_products_category").on(t.category),
    index("idx_products_status").on(t.status),
    index("idx_products_approval_status").on(t.approvalStatus),
    check("chk_products_price", sql`${t.price} > 0`),
    check("chk_products_stock", sql`${t.stock} >= 0`),
    check("chk_products_status", sql`${t.status} IN ('active', 'draft')`),
    check(
      "chk_products_approval_status",
      sql`${t.approvalStatus} IN ('pending', 'approved', 'rejected')`,
    ),
  ],
);

export const productReviews = pgTable(
  "product_reviews",
  {
    id: text("id").primaryKey(),
    productId: text("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    orderItemId: text("order_item_id").references(() => orderItems.id, { onDelete: "set null" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    authorName: text("author_name").notNull(),
    rating: integer("rating").notNull(),
    comment: text("comment").notNull().default(""),
    isHidden: boolean("is_hidden").notNull().default(false),
    moderatedAt: text("moderated_at"),
    moderatedBy: text("moderated_by"),
    moderationReason: text("moderation_reason"),
    createdAt: text("created_at").notNull(),
  },
  (t) => [
    uniqueIndex("uq_product_reviews_order_item_user").on(t.orderItemId, t.userId),
    index("idx_product_reviews_product_id").on(t.productId),
    index("idx_product_reviews_user_id").on(t.userId),
    check("chk_product_reviews_rating", sql`${t.rating} >= 1 AND ${t.rating} <= 5`),
  ],
);

export const orders = pgTable(
  "orders",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").references(() => users.id, { onDelete: "set null" }),
    idempotencyKey: text("idempotency_key").unique(),
    customer: jsonb("customer")
      .$type<{
        name: string;
        email: string;
        phone: string;
        address: string;
        city: string;
        notes?: string;
      }>()
      .notNull(),
    subtotal: doublePrecision("subtotal").notNull(),
    shipping: doublePrecision("shipping").notNull(),
    total: doublePrecision("total").notNull(),
    status: text("status").notNull().default("pending"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [
    index("idx_orders_user_id").on(t.userId),
    check(
      "chk_orders_status",
      sql`${t.status} IN ('pending', 'processing', 'shipped', 'delivered', 'cancelled')`,
    ),
  ],
);

export const orderItems = pgTable(
  "order_items",
  {
    id: text("id").primaryKey(),
    orderId: text("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    productId: text("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "restrict" }),
    name: text("name").notNull(),
    image: text("image").notNull(),
    price: doublePrecision("price").notNull(),
    quantity: integer("quantity").notNull(),
    merchantId: text("merchant_id")
      .notNull()
      .references(() => merchants.id, { onDelete: "restrict" }),
    merchantName: text("merchant_name").notNull(),
    status: text("status").notNull().default("pending"),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [
    index("idx_order_items_order_id").on(t.orderId),
    index("idx_order_items_merchant_id").on(t.merchantId),
    index("idx_order_items_product_id").on(t.productId),
    check("chk_order_items_qty", sql`${t.quantity} > 0`),
    check(
      "chk_order_items_status_v2",
      sql`${t.status} IN ('pending', 'approved', 'processing', 'shipped', 'delivered', 'rejected', 'cancelled')`,
    ),
  ],
);

export const orderEvents = pgTable(
  "order_events",
  {
    id: text("id").primaryKey(),
    orderId: text("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    orderItemId: text("order_item_id").references(() => orderItems.id, { onDelete: "cascade" }),
    status: text("status").notNull(),
    changedBy: text("changed_by"),
    createdAt: text("created_at").notNull(),
  },
  (t) => [index("idx_order_events_order_id").on(t.orderId)],
);

export const wishlists = pgTable(
  "wishlists",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    productId: text("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    addedAt: text("added_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.productId] })],
);

export const appSettings = pgTable("app_settings", {
  id: boolean("id").primaryKey().default(true),
  requireEmailConfirmation: boolean("require_email_confirmation").notNull().default(false),
  updatedAt: text("updated_at").notNull(),
  updatedBy: text("updated_by"),
});

export const merchantNotifications = pgTable(
  "merchant_notifications",
  {
    id: text("id").primaryKey(),
    merchantId: text("merchant_id")
      .notNull()
      .references(() => merchants.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    reviewRound: integer("review_round").notNull(),
    recipient: text("recipient").notNull(),
    status: text("status").notNull().default("pending"),
    error: text("error"),
    providerMessageId: text("provider_message_id"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [index("idx_merchant_notifications_merchant_id").on(t.merchantId)],
);

export const emailEvents = pgTable(
  "email_events",
  {
    id: text("id").primaryKey(),
    eventType: text("event_type").notNull(),
    recipient: text("recipient").notNull(),
    subject: text("subject").notNull(),
    status: text("status").notNull(),
    provider: text("provider").notNull(),
    providerMessageId: text("provider_message_id"),
    error: text("error"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [
    index("idx_email_events_recipient").on(t.recipient),
    index("idx_email_events_provider_msg").on(t.providerMessageId),
  ],
);

export const newsletterSubscribers = pgTable("newsletter_subscribers", {
  email: text("email").primaryKey(),
  subscribedAt: text("subscribed_at").notNull(),
});

export const uploadedImages = pgTable(
  "uploaded_images",
  {
    path: text("path").primaryKey(),
    ownerUserId: text("owner_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    mimeType: text("mime_type").notNull(),
    dataUrl: text("data_url").notNull(),
    byteLength: integer("byte_length").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (t) => [index("idx_uploaded_images_owner").on(t.ownerUserId)],
);

export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(),
  timestamps: jsonb("timestamps").$type<number[]>().notNull().default([]),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
});

export const notifications = pgTable(
  "notifications",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    link: text("link").notNull().default(""),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
    dedupeKey: text("dedupe_key"),
    isRead: boolean("is_read").notNull().default(false),
    isDismissed: boolean("is_dismissed").notNull().default(false),
    createdAt: text("created_at").notNull(),
    readAt: text("read_at"),
  },
  (t) => [
    uniqueIndex("uq_notifications_user_dedupe").on(t.userId, t.dedupeKey),
    index("idx_notifications_user_created").on(t.userId, t.createdAt),
  ],
);

export const conversations = pgTable(
  "conversations",
  {
    id: text("id").primaryKey(),
    type: text("type").notNull(),
    merchantId: text("merchant_id").references(() => merchants.id, { onDelete: "cascade" }),
    customerUserId: text("customer_user_id").references(() => users.id, { onDelete: "cascade" }),
    productId: text("product_id").references(() => products.id, { onDelete: "set null" }),
    orderId: text("order_id").references(() => orders.id, { onDelete: "set null" }),
    title: text("title").notNull().default(""),
    lastMessageAt: text("last_message_at"),
    lastMessagePreview: text("last_message_preview").notNull().default(""),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [
    index("idx_conversations_type").on(t.type),
    index("idx_conversations_merchant_id").on(t.merchantId),
    index("idx_conversations_customer_user_id").on(t.customerUserId),
    index("idx_conversations_order_id").on(t.orderId),
    index("idx_conversations_product_id").on(t.productId),
    index("idx_conversations_last_message_at").on(t.lastMessageAt),
    check(
      "chk_conversations_type",
      sql`${t.type} IN ('merchant_admin', 'merchant_general', 'customer_complaint', 'product_inquiry')`,
    ),
  ],
);

export const conversationParticipants = pgTable(
  "conversation_participants",
  {
    conversationId: text("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    roleInThread: text("role_in_thread").notNull(),
    lastReadAt: text("last_read_at"),
    joinedAt: text("joined_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.conversationId, t.userId] }),
    index("idx_conversation_participants_user_id").on(t.userId),
  ],
);

export const messages = pgTable(
  "messages",
  {
    id: text("id").primaryKey(),
    conversationId: text("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    senderUserId: text("sender_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    senderRole: text("sender_role").notNull(),
    senderName: text("sender_name").notNull(),
    body: text("body").notNull(),
    isHidden: boolean("is_hidden").notNull().default(false),
    moderatedAt: text("moderated_at"),
    moderatedBy: text("moderated_by"),
    moderationReason: text("moderation_reason"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [
    index("idx_messages_conversation_created").on(t.conversationId, t.createdAt),
    index("idx_messages_sender_user_id").on(t.senderUserId),
  ],
);

export const messageReads = pgTable(
  "message_reads",
  {
    messageId: text("message_id")
      .notNull()
      .references(() => messages.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    readAt: text("read_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.messageId, t.userId] }),
    index("idx_message_reads_user_id").on(t.userId),
  ],
);

export const moderationReports = pgTable(
  "moderation_reports",
  {
    id: text("id").primaryKey(),
    reporterUserId: text("reporter_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    targetUserId: text("target_user_id").references(() => users.id, { onDelete: "set null" }),
    conversationId: text("conversation_id").references(() => conversations.id, {
      onDelete: "set null",
    }),
    messageId: text("message_id").references(() => messages.id, { onDelete: "set null" }),
    reason: text("reason").notNull(),
    details: text("details").notNull().default(""),
    status: text("status").notNull().default("pending"),
    createdAt: text("created_at").notNull(),
    resolvedAt: text("resolved_at"),
    resolvedBy: text("resolved_by"),
  },
  (t) => [
    index("idx_moderation_reports_status").on(t.status),
    check(
      "chk_moderation_reports_status",
      sql`${t.status} IN ('pending', 'reviewed', 'dismissed')`,
    ),
  ],
);

export const moderationActions = pgTable(
  "moderation_actions",
  {
    id: text("id").primaryKey(),
    targetUserId: text("target_user_id").references(() => users.id, { onDelete: "set null" }),
    merchantId: text("merchant_id").references(() => merchants.id, { onDelete: "set null" }),
    conversationId: text("conversation_id").references(() => conversations.id, {
      onDelete: "set null",
    }),
    messageId: text("message_id").references(() => messages.id, { onDelete: "set null" }),
    reviewId: text("review_id").references(() => productReviews.id, { onDelete: "set null" }),
    reportId: text("report_id").references(() => moderationReports.id, { onDelete: "set null" }),
    actionType: text("action_type").notNull(),
    reason: text("reason").notNull().default(""),
    durationHours: integer("duration_hours"),
    expiresAt: text("expires_at"),
    actorAdminId: text("actor_admin_id").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (t) => [
    index("idx_moderation_actions_target_user").on(t.targetUserId),
    index("idx_moderation_actions_created").on(t.createdAt),
  ],
);

export const usersRelations = relations(users, ({ one, many }) => ({
  profile: one(profiles, { fields: [users.id], references: [profiles.id] }),
  roles: many(userRoles),
  sessions: many(sessions),
  merchants: many(merchants),
  orders: many(orders),
  wishlists: many(wishlists),
  reviews: many(productReviews),
  notifications: many(notifications),
}));

export const merchantsRelations = relations(merchants, ({ one, many }) => ({
  owner: one(users, { fields: [merchants.ownerUserId], references: [users.id] }),
  store: one(stores, { fields: [merchants.id], references: [stores.merchantId] }),
  products: many(products),
  notifications: many(merchantNotifications),
}));

export const productsRelations = relations(products, ({ one, many }) => ({
  merchant: one(merchants, { fields: [products.merchantId], references: [merchants.id] }),
  reviews: many(productReviews),
  orderItems: many(orderItems),
}));

export const ordersRelations = relations(orders, ({ one, many }) => ({
  user: one(users, { fields: [orders.userId], references: [users.id] }),
  items: many(orderItems),
  events: many(orderEvents),
}));

export const orderItemsRelations = relations(orderItems, ({ one }) => ({
  order: one(orders, { fields: [orderItems.orderId], references: [orders.id] }),
  product: one(products, { fields: [orderItems.productId], references: [products.id] }),
  merchant: one(merchants, { fields: [orderItems.merchantId], references: [merchants.id] }),
}));

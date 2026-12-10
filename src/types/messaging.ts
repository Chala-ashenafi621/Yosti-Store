export type ConversationType =
  "merchant_admin" | "merchant_general" | "customer_complaint" | "product_inquiry";

export interface ConversationSummary {
  id: string;
  type: ConversationType;
  title: string;
  merchantId: string | null;
  merchantName: string | null;
  merchantReviewStatus: "pending" | "approved" | "rejected" | null;
  merchantAccountStatus: "active" | "suspended" | null;
  customerUserId: string | null;
  customerName: string | null;
  productId: string | null;
  productName: string | null;
  productImage: string | null;
  orderId: string | null;
  orderStatus: string | null;
  orderTotal: number | null;
  orderItemCount: number | null;
  conversationStatus: "open" | "awaiting_reply" | "replied";
  lastMessageAt: string | null;
  lastMessagePreview: string;
  unreadCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  senderUserId: string;
  senderRole: string;
  senderName: string;
  body: string;
  isHidden: boolean;
  moderationReason?: string | null;
  createdAt: string;
  updatedAt: string;
  readByOtherCount: number;
  readByUserIds: string[];
}

export interface InAppNotification {
  id: string;
  userId: string;
  type: string;
  title: string;
  body: string;
  link: string;
  metadata: Record<string, unknown>;
  isRead: boolean;
  isDismissed: boolean;
  createdAt: string;
  readAt: string | null;
}

export interface NotificationPreferences {
  inAppProductUpdates: boolean;
  emailProductUpdates: boolean;
  inAppOrderUpdates: boolean;
  inAppMessages: boolean;
}

export interface MerchantSalesStat {
  merchantId: string;
  storeName: string;
  ownerName: string;
  ownerUserId: string | null;
  email?: string;
  reviewStatus: "pending" | "approved" | "rejected";
  accountStatus: "active" | "suspended";
  userAccountStatus?: "active" | "suspended" | "banned";
  chatRestricted?: boolean;
  totalProducts: number;
  approvedProducts: number;
  pendingProducts: number;
  rejectedProducts: number;
  unitsSold: number;
  unitsDelivered: number;
  completedOrders: number;
  totalRevenue: number;
  joinedAt: string;
}

export interface ModerationReportItem {
  id: string;
  reporterUserId: string;
  reporterName: string;
  reporterRole: string;
  targetUserId: string | null;
  targetName: string | null;
  targetRole: string | null;
  targetAccountStatus: "active" | "suspended" | "banned" | null;
  targetChatRestricted: boolean;
  conversationId: string | null;
  conversationTitle: string | null;
  messageId: string | null;
  messageBody: string | null;
  reason: string;
  details: string;
  status: "pending" | "reviewed" | "dismissed";
  createdAt: string;
  resolvedAt: string | null;
  resolvedBy: string | null;
}

export interface ModerationActionItem {
  id: string;
  targetUserId: string | null;
  targetName: string | null;
  merchantId: string | null;
  conversationId: string | null;
  messageId: string | null;
  reviewId: string | null;
  reportId: string | null;
  actionType: string;
  reason: string;
  durationHours: number | null;
  expiresAt: string | null;
  actorAdminId: string;
  actorAdminName: string | null;
  createdAt: string;
}

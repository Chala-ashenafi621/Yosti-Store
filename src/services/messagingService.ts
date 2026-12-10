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

type ApiEnvelope<T> = { ok: true; data: T } | { ok: false; error: string };

async function apiJson<T>(url: string, init?: RequestInit): Promise<ApiEnvelope<T>> {
  try {
    const res = await fetch(url, {
      credentials: "same-origin",
      headers: {
        "content-type": "application/json",
        ...(init?.headers ?? {}),
      },
      ...init,
    });
    const parsed = (await res.json().catch(() => null)) as ApiEnvelope<T> | null;
    if (!parsed) {
      return {
        ok: false,
        error: res.ok ? "Invalid server response." : `Request failed (${res.status})`,
      };
    }
    return parsed;
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Network request failed.",
    };
  }
}

export function fetchNotifications() {
  return apiJson<{
    notifications: InAppNotification[];
    unreadCount: number;
    preferences: NotificationPreferences;
  }>("/api/notifications");
}

export function markNotificationRead(id: string) {
  return apiJson<{ ok: true }>(`/api/notifications/${encodeURIComponent(id)}/read`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function markAllNotificationsRead() {
  return apiJson<{ ok: true }>("/api/notifications/read-all", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function dismissNotification(id: string) {
  return apiJson<{ ok: true }>(`/api/notifications/${encodeURIComponent(id)}/dismiss`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function updateNotificationPreferences(patch: Partial<NotificationPreferences>) {
  return apiJson<NotificationPreferences>("/api/notifications/preferences", {
    method: "PATCH",
    body: JSON.stringify(patch),
  });
}

export function fetchMessagingBootstrap() {
  return apiJson<{
    conversations: ConversationSummary[];
    totalUnread: number;
  }>("/api/messages/bootstrap");
}

export function openConversation(input: {
  type: ConversationType;
  merchantId?: string;
  productId?: string;
  orderId?: string;
}) {
  return apiJson<ConversationSummary>("/api/messages/conversations/open", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function fetchConversationMessages(conversationId: string) {
  return apiJson<{
    conversation: ConversationSummary;
    messages: ChatMessage[];
  }>(`/api/messages/conversations/${encodeURIComponent(conversationId)}`);
}

export function sendConversationMessage(conversationId: string, body: string) {
  return apiJson<ChatMessage>(
    `/api/messages/conversations/${encodeURIComponent(conversationId)}/messages`,
    {
      method: "POST",
      body: JSON.stringify({ body }),
    },
  );
}

export function markConversationRead(conversationId: string) {
  return apiJson<{ markedCount: number }>(
    `/api/messages/conversations/${encodeURIComponent(conversationId)}/read`,
    {
      method: "POST",
      body: JSON.stringify({}),
    },
  );
}

export function fetchMerchantSalesStats() {
  return apiJson<MerchantSalesStat[]>("/api/stats/merchants");
}

export function submitModerationReport(input: {
  targetUserId?: string;
  conversationId?: string;
  messageId?: string;
  reason: string;
  details?: string;
}) {
  return apiJson<{ id: string }>("/api/moderation/reports", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function fetchAdminModerationOverview() {
  return apiJson<{
    users: Array<{
      id: string;
      email: string;
      displayName: string;
      role: "customer" | "merchant" | "admin";
      accountStatus: "active" | "suspended" | "banned";
      suspendedUntil: string | null;
      banReason: string | null;
      chatRestricted: boolean;
      createdAt: string;
    }>;
    reports: ModerationReportItem[];
    actions: ModerationActionItem[];
  }>("/api/admin/moderation");
}

export function performAdminModerationAction(input: {
  actionType:
    | "suspend_user"
    | "ban_user"
    | "restrict_chat"
    | "lift_restriction"
    | "hide_message"
    | "unhide_message"
    | "dismiss_report"
    | "resolve_report";
  targetUserId?: string;
  messageId?: string;
  reportId?: string;
  reason?: string;
  durationHours?: number;
}) {
  return apiJson<{ ok: true }>("/api/admin/moderation/action", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

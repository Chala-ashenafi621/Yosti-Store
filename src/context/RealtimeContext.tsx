import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useAuth } from "@/context/AuthContext";
import { useStore } from "@/context/StoreContext";
import * as msgApi from "@/services/messagingService";
import type {
  ConversationSummary,
  InAppNotification,
  NotificationPreferences,
} from "@/types/messaging";

type EventListenerFn = (event: string, data: unknown) => void;

interface RealtimeContextValue {
  ready: boolean;
  notifications: InAppNotification[];
  unreadNotificationCount: number;
  preferences: NotificationPreferences;
  conversations: ConversationSummary[];
  unreadMessageCount: number;
  unreadComplaintCount: number;
  refreshNotifications: () => Promise<void>;
  refreshMessaging: () => Promise<void>;
  markNotificationRead: (id: string) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
  dismissNotification: (id: string) => Promise<void>;
  updatePreferences: (patch: Partial<NotificationPreferences>) => Promise<boolean>;
  subscribeEvents: (fn: EventListenerFn) => () => void;
}

const DEFAULT_PREFS: NotificationPreferences = {
  inAppProductUpdates: true,
  emailProductUpdates: false,
  inAppOrderUpdates: true,
  inAppMessages: true,
};

const RealtimeCtx = createContext<RealtimeContextValue | null>(null);

export function RealtimeProvider({ children }: { children: ReactNode }) {
  const { user, ready: authReady } = useAuth();
  const { reload: reloadStore } = useStore();
  const [ready, setReady] = useState(false);
  const [notifications, setNotifications] = useState<InAppNotification[]>([]);
  const [preferences, setPreferences] = useState<NotificationPreferences>(DEFAULT_PREFS);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const listenersRef = useRef<Set<EventListenerFn>>(new Set());

  const refreshNotifications = useCallback(async () => {
    if (!user) {
      setNotifications([]);
      setPreferences(DEFAULT_PREFS);
      return;
    }
    const res = await msgApi.fetchNotifications();
    if (res.ok) {
      setNotifications(res.data.notifications);
      setPreferences(res.data.preferences);
    }
  }, [user]);

  const refreshMessaging = useCallback(async () => {
    if (!user) {
      setConversations([]);
      return;
    }
    const res = await msgApi.fetchMessagingBootstrap();
    if (res.ok) {
      setConversations(res.data.conversations);
    }
  }, [user]);

  useEffect(() => {
    if (!authReady) return;
    if (!user) {
      setNotifications([]);
      setConversations([]);
      setPreferences(DEFAULT_PREFS);
      setReady(true);
      return;
    }
    let cancelled = false;
    void Promise.all([refreshNotifications(), refreshMessaging()]).finally(() => {
      if (!cancelled) setReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, [authReady, user, refreshNotifications, refreshMessaging]);

  useEffect(() => {
    if (
      !authReady ||
      !user ||
      typeof window === "undefined" ||
      typeof EventSource === "undefined"
    ) {
      return;
    }

    const es = new EventSource("/api/events/stream", { withCredentials: true });

    const dispatch = (eventName: string, rawData: string) => {
      let parsed: unknown = null;
      try {
        parsed = JSON.parse(rawData);
      } catch {
        parsed = rawData;
      }
      for (const fn of listenersRef.current) {
        try {
          fn(eventName, parsed);
        } catch {
          /* ignore listener error */
        }
      }
    };

    const onMessageNew = (ev: MessageEvent<string>) => {
      void refreshMessaging();
      dispatch("message:new", ev.data);
    };
    const onMessageRead = (ev: MessageEvent<string>) => {
      void refreshMessaging();
      dispatch("message:read", ev.data);
    };
    const onMessageModerated = (ev: MessageEvent<string>) => {
      void refreshMessaging();
      dispatch("message:moderated", ev.data);
    };
    const onNotificationNew = (ev: MessageEvent<string>) => {
      void refreshNotifications();
      dispatch("notification:new", ev.data);
    };
    const onProductUpdated = (ev: MessageEvent<string>) => {
      void reloadStore();
      dispatch("product:updated", ev.data);
    };
    const onOrderUpdated = (ev: MessageEvent<string>) => {
      void reloadStore();
      void refreshNotifications();
      dispatch("order:updated", ev.data);
    };
    const onModerationUpdated = (ev: MessageEvent<string>) => {
      void refreshNotifications();
      dispatch("moderation:updated", ev.data);
    };

    es.addEventListener("message:new", onMessageNew);
    es.addEventListener("message:read", onMessageRead);
    es.addEventListener("message:moderated", onMessageModerated);
    es.addEventListener("notification:new", onNotificationNew);
    es.addEventListener("product:updated", onProductUpdated);
    es.addEventListener("order:updated", onOrderUpdated);
    es.addEventListener("moderation:updated", onModerationUpdated);

    return () => {
      es.close();
    };
  }, [authReady, user, refreshMessaging, refreshNotifications, reloadStore]);

  const markNotificationRead = useCallback(async (id: string) => {
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, isRead: true, readAt: new Date().toISOString() } : n)),
    );
    await msgApi.markNotificationRead(id);
  }, []);

  const markAllNotificationsRead = useCallback(async () => {
    const now = new Date().toISOString();
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true, readAt: n.readAt ?? now })));
    await msgApi.markAllNotificationsRead();
  }, []);

  const dismissNotification = useCallback(async (id: string) => {
    setNotifications((prev) => prev.filter((n) => n.id !== id));
    await msgApi.dismissNotification(id);
  }, []);

  const updatePreferences = useCallback(async (patch: Partial<NotificationPreferences>) => {
    const res = await msgApi.updateNotificationPreferences(patch);
    if (res.ok) {
      setPreferences(res.data);
      return true;
    }
    return false;
  }, []);

  const subscribeEvents = useCallback((fn: EventListenerFn) => {
    listenersRef.current.add(fn);
    return () => {
      listenersRef.current.delete(fn);
    };
  }, []);

  const unreadNotificationCount = useMemo(
    () => notifications.filter((n) => !n.isRead && !n.isDismissed).length,
    [notifications],
  );
  const unreadMessageCount = useMemo(
    () => conversations.reduce((sum, c) => sum + c.unreadCount, 0),
    [conversations],
  );
  const unreadComplaintCount = useMemo(
    () =>
      conversations
        .filter((c) => c.type === "customer_complaint")
        .reduce((sum, c) => sum + c.unreadCount, 0),
    [conversations],
  );

  return (
    <RealtimeCtx.Provider
      value={{
        ready,
        notifications,
        unreadNotificationCount,
        preferences,
        conversations,
        unreadMessageCount,
        unreadComplaintCount,
        refreshNotifications,
        refreshMessaging,
        markNotificationRead,
        markAllNotificationsRead,
        dismissNotification,
        updatePreferences,
        subscribeEvents,
      }}
    >
      {children}
    </RealtimeCtx.Provider>
  );
}

export function useRealtime() {
  const ctx = useContext(RealtimeCtx);
  if (!ctx) {
    throw new Error("useRealtime must be used inside RealtimeProvider");
  }
  return ctx;
}

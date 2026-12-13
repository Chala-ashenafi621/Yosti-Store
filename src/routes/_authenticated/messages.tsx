import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  Check,
  CheckCheck,
  Eye,
  EyeOff,
  Flag,
  Loader2,
  MessageSquare,
  MessageSquareWarning,
  Search,
  Send,
  ShieldAlert,
  Store,
  User,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/context/AuthContext";
import { useRealtime } from "@/context/RealtimeContext";
import {
  fetchConversationMessages,
  markConversationRead,
  openConversation,
  performAdminModerationAction,
  sendConversationMessage,
  submitModerationReport,
} from "@/services/messagingService";
import type { ChatMessage, ConversationSummary, ConversationType } from "@/types/messaging";
import { StatusPill } from "@/components/dashboard/DashboardShell";
import { ProductImage } from "@/components/products/ProductImage";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { useI18n } from "@/i18n/I18nProvider";
import { orderStatusLabel } from "@/i18n/helpers";
import { formatDate, formatPrice } from "@/utils/format";

type InboxTab = "all" | "complaints" | "merchants" | "inquiries";

const VALID_TABS = new Set<InboxTab>(["all", "complaints", "merchants", "inquiries"]);

export const Route = createFileRoute("/_authenticated/messages")({
  validateSearch: (search: Record<string, unknown>) => ({
    conversation: typeof search.conversation === "string" ? search.conversation : undefined,
    tab:
      typeof search.tab === "string" && VALID_TABS.has(search.tab as InboxTab)
        ? (search.tab as InboxTab)
        : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Messages — Yosti Store" },
      { name: "description", content: "Real-time secure messaging on Yosti Store." },
    ],
  }),
  component: MessagesPage,
});

function formatTime(iso: string) {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  } catch {
    return formatDate(iso);
  }
}

function formatListTimestamp(iso: string | null): string {
  if (!iso) return "";
  try {
    const d = new Date(iso);
    const now = new Date();
    const sameDay =
      d.getFullYear() === now.getFullYear() &&
      d.getMonth() === now.getMonth() &&
      d.getDate() === now.getDate();
    if (sameDay) {
      return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    }
    return d.toLocaleDateString([], { month: "short", day: "numeric" });
  } catch {
    return formatDate(iso);
  }
}

function dayKey(iso: string): string {
  try {
    return new Date(iso).toISOString().slice(0, 10);
  } catch {
    return iso.slice(0, 10);
  }
}

function MessagesPage() {
  const { conversation: queryConversation, tab: queryTab } = Route.useSearch();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { conversations, refreshMessaging, subscribeEvents } = useRealtime();
  const { t, tx } = useI18n();

  const [selectedId, setSelectedId] = useState<string | null>(queryConversation ?? null);
  const [activeTab, setActiveTab] = useState<InboxTab>(queryTab ?? "all");
  const [searchTerm, setSearchTerm] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [activeConv, setActiveConv] = useState<ConversationSummary | null>(null);
  const [loadingThread, setLoadingThread] = useState(false);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [mobileShowThread, setMobileShowThread] = useState(!!queryConversation);
  const [modBusyId, setModBusyId] = useState<string | null>(null);

  const [reportTarget, setReportTarget] = useState<ChatMessage | null>(null);
  const [reportReason, setReportReason] = useState("");
  const [reportDetails, setReportDetails] = useState("");
  const [reportBusy, setReportBusy] = useState(false);

  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    void refreshMessaging();
  }, [refreshMessaging]);

  useEffect(() => {
    if (queryTab) {
      setActiveTab(queryTab);
    }
  }, [queryTab]);

  useEffect(() => {
    if (queryConversation) {
      setSelectedId(queryConversation);
      setMobileShowThread(true);
    }
  }, [queryConversation]);

  const loadThread = useCallback(
    async (convId: string, markReadIfVisible: boolean) => {
      setLoadingThread(true);
      const res = await fetchConversationMessages(convId);
      setLoadingThread(false);
      if (!res.ok) {
        toast.error(tx(res.error));
        return;
      }
      setActiveConv(res.data.conversation);
      setMessages(res.data.messages);
      if (
        markReadIfVisible &&
        typeof document !== "undefined" &&
        document.visibilityState !== "hidden"
      ) {
        const readRes = await markConversationRead(convId);
        if (readRes.ok && readRes.data.markedCount > 0) {
          void refreshMessaging();
        }
      }
    },
    [refreshMessaging, tx],
  );

  useEffect(() => {
    if (!selectedId) {
      setActiveConv(null);
      setMessages([]);
      return;
    }
    void loadThread(selectedId, true);
  }, [selectedId, loadThread]);

  useEffect(() => {
    if (typeof document === "undefined") return;
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible" && selectedId) {
        void markConversationRead(selectedId).then((res) => {
          if (res.ok && res.data.markedCount > 0) void refreshMessaging();
        });
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  }, [selectedId, refreshMessaging]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, selectedId]);

  useEffect(() => {
    return subscribeEvents((eventName, payload) => {
      const data = (payload ?? {}) as {
        conversationId?: string;
        message?: { senderUserId?: string };
      };
      if (!selectedId || data.conversationId !== selectedId) return;
      if (
        eventName === "message:new" ||
        eventName === "message:read" ||
        eventName === "message:moderated"
      ) {
        const senderId = data.message?.senderUserId;
        const shouldMarkRead =
          eventName === "message:new" &&
          senderId !== user?.id &&
          typeof document !== "undefined" &&
          document.visibilityState !== "hidden";
        void loadThread(selectedId, shouldMarkRead);
      }
    });
  }, [subscribeEvents, selectedId, user?.id, loadThread]);

  const tabFiltered = useMemo(() => {
    if (user?.role !== "admin") return conversations;
    if (activeTab === "complaints") {
      return conversations.filter((c) => c.type === "customer_complaint");
    }
    if (activeTab === "merchants") {
      return conversations.filter(
        (c) => c.type === "merchant_admin" || c.type === "merchant_general",
      );
    }
    if (activeTab === "inquiries") {
      return conversations.filter((c) => c.type === "product_inquiry");
    }
    return conversations;
  }, [conversations, user?.role, activeTab]);

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return tabFiltered;
    return tabFiltered.filter((c) =>
      `${c.title} ${c.merchantName ?? ""} ${c.customerName ?? ""} ${c.productName ?? ""} ${c.orderId ?? ""} ${c.lastMessagePreview}`
        .toLowerCase()
        .includes(q),
    );
  }, [tabFiltered, searchTerm]);

  const groups = useMemo(() => {
    const byType = (type: ConversationType) => filtered.filter((c) => c.type === type);
    if (user?.role === "admin") {
      if (activeTab === "complaints") {
        return [
          {
            key: "customer_complaint",
            label: t("messaging.sectionComplaints"),
            items: byType("customer_complaint"),
          },
        ];
      }
      if (activeTab === "merchants") {
        return [
          {
            key: "merchant_admin",
            label: t("messaging.sectionMerchants"),
            items: byType("merchant_admin"),
          },
          {
            key: "merchant_general",
            label: t("messaging.sectionGeneralMerchants"),
            items: byType("merchant_general"),
          },
        ];
      }
      if (activeTab === "inquiries") {
        return [
          {
            key: "product_inquiry",
            label: t("messaging.sectionProductInquiries"),
            items: byType("product_inquiry"),
          },
        ];
      }
      return [
        {
          key: "customer_complaint",
          label: t("messaging.sectionComplaints"),
          items: byType("customer_complaint"),
        },
        {
          key: "merchant_admin",
          label: t("messaging.sectionMerchants"),
          items: byType("merchant_admin"),
        },
        {
          key: "merchant_general",
          label: t("messaging.sectionGeneralMerchants"),
          items: byType("merchant_general"),
        },
        {
          key: "product_inquiry",
          label: t("messaging.sectionProductInquiries"),
          items: byType("product_inquiry"),
        },
      ];
    }
    if (user?.role === "merchant") {
      return [
        {
          key: "merchant_admin",
          label: t("messaging.chatWithAdmin"),
          items: byType("merchant_admin"),
        },
        {
          key: "merchant_general",
          label: t("messaging.sectionGeneralMerchants"),
          items: byType("merchant_general"),
        },
        {
          key: "product_inquiry",
          label: t("messaging.sectionProductInquiries"),
          items: byType("product_inquiry"),
        },
      ];
    }
    return [
      {
        key: "customer_complaint",
        label: t("messaging.sectionComplaints"),
        items: byType("customer_complaint"),
      },
      {
        key: "product_inquiry",
        label: t("messaging.sectionProductInquiries"),
        items: byType("product_inquiry"),
      },
    ];
  }, [filtered, user?.role, activeTab, t]);

  const adminUnreadCounts = useMemo(() => {
    let all = 0;
    let complaints = 0;
    let merchants = 0;
    let inquiries = 0;
    for (const c of conversations) {
      all += c.unreadCount;
      if (c.type === "customer_complaint") complaints += c.unreadCount;
      else if (c.type === "merchant_admin" || c.type === "merchant_general")
        merchants += c.unreadCount;
      else if (c.type === "product_inquiry") inquiries += c.unreadCount;
    }
    return {
      all,
      complaints,
      merchants,
      inquiries,
      complaintCount: conversations.filter((c) => c.type === "customer_complaint").length,
    };
  }, [conversations]);

  const switchAdminTab = (next: InboxTab) => {
    setActiveTab(next);
    void navigate({
      to: "/messages",
      search: {
        ...(selectedId ? { conversation: selectedId } : {}),
        ...(next !== "all" ? { tab: next } : {}),
      } as never,
      replace: true,
    });
  };

  const selectConversation = (convId: string) => {
    setSelectedId(convId);
    setMobileShowThread(true);
    void navigate({
      to: "/messages",
      search: {
        conversation: convId,
        ...(activeTab !== "all" ? { tab: activeTab } : {}),
      } as never,
      replace: true,
    });
  };

  const handleBackToList = () => {
    setMobileShowThread(false);
    setSelectedId(null);
    void navigate({
      to: "/messages",
      search: (activeTab !== "all" ? { tab: activeTab } : {}) as never,
      replace: true,
    });
  };

  const ensureMerchantGeneral = async () => {
    const res = await openConversation({ type: "merchant_general" });
    if (res.ok) {
      await refreshMessaging();
      selectConversation(res.data.id);
    } else {
      toast.error(tx(res.error));
    }
  };

  const handleSend = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedId || !draft.trim() || sending || user?.chatRestricted) return;
    setSending(true);
    const res = await sendConversationMessage(selectedId, draft.trim());
    setSending(false);
    if (!res.ok) {
      toast.error(tx(res.error));
      return;
    }
    setDraft("");
    setMessages((prev) => [...prev, res.data]);
    void refreshMessaging();
  };

  const submitReport = async (e: FormEvent) => {
    e.preventDefault();
    if (!reportTarget || !reportReason.trim()) {
      toast.error(t("messaging.reportReasonRequired"));
      return;
    }
    setReportBusy(true);
    const res = await submitModerationReport({
      targetUserId: reportTarget.senderUserId,
      conversationId: reportTarget.conversationId,
      messageId: reportTarget.id,
      reason: reportReason.trim(),
      details: reportDetails.trim(),
    });
    setReportBusy(false);
    if (!res.ok) {
      toast.error(tx(res.error));
      return;
    }
    toast.success(t("messaging.reportSubmitted"));
    setReportTarget(null);
    setReportReason("");
    setReportDetails("");
  };

  const handleModerateMsg = async (
    msg: ChatMessage,
    actionType: "hide_message" | "unhide_message",
  ) => {
    setModBusyId(msg.id);
    const res = await performAdminModerationAction({
      actionType,
      messageId: msg.id,
    });
    setModBusyId(null);
    if (!res.ok) {
      toast.error(tx(res.error));
      return;
    }
    if (selectedId) await loadThread(selectedId, false);
  };

  const statusText = (s: ConversationSummary["conversationStatus"]) => {
    if (s === "awaiting_reply") return t("messaging.statusAwaitingReply");
    if (s === "replied") return t("messaging.statusReplied");
    return t("messaging.statusOpen");
  };

  const currentSummary = selectedId
    ? (conversations.find((c) => c.id === selectedId) ?? activeConv)
    : null;

  return (
    <div className="container-page py-6 sm:py-8">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold sm:text-3xl">
            {user?.role === "admin" && activeTab === "complaints"
              ? t("messaging.sectionComplaints")
              : t("messaging.messages")}
          </h1>
          <p className="text-sm text-muted-foreground">{t("messaging.subtitle")}</p>
        </div>
        {(user?.role === "admin" || user?.role === "merchant") && (
          <Button size="sm" variant="outline" onClick={() => void ensureMerchantGeneral()}>
            <Users className="mr-1.5 h-4 w-4" />
            {t("messaging.sectionGeneralMerchants")}
          </Button>
        )}
      </div>

      {user?.chatRestricted && (
        <div className="mb-4 flex items-center gap-3 rounded-2xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          <span>{t("messaging.chatRestrictedBanner")}</span>
        </div>
      )}

      <div className="grid h-[calc(100vh-12rem)] min-h-[540px] max-h-[820px] overflow-hidden rounded-3xl border bg-card shadow-card lg:grid-cols-[380px_1fr]">
        {/* Conversation list panel */}
        <aside
          className={cn(
            "flex min-h-0 flex-col border-r border-border/80 bg-background/40",
            mobileShowThread ? "hidden lg:flex" : "flex",
          )}
        >
          <div className="space-y-3 border-b p-3.5">
            {user?.role === "admin" && (
              <div
                role="tablist"
                aria-label={t("messaging.messages")}
                className="grid grid-cols-4 gap-1 rounded-xl bg-muted/70 p-1"
              >
                {(
                  [
                    { key: "all", label: t("messaging.tabAll"), unread: adminUnreadCounts.all },
                    {
                      key: "complaints",
                      label: t("messaging.tabComplaints"),
                      unread: adminUnreadCounts.complaints,
                    },
                    {
                      key: "merchants",
                      label: t("messaging.tabMerchants"),
                      unread: adminUnreadCounts.merchants,
                    },
                    {
                      key: "inquiries",
                      label: t("messaging.tabInquiries"),
                      unread: adminUnreadCounts.inquiries,
                    },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    aria-selected={activeTab === tab.key}
                    onClick={() => switchAdminTab(tab.key)}
                    className={cn(
                      "flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium whitespace-nowrap transition",
                      activeTab === tab.key
                        ? "bg-card text-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <span className="truncate">{tab.label}</span>
                    {tab.unread > 0 && (
                      <span className="tabular-nums inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-bold text-white">
                        {tab.unread > 99 ? "99+" : tab.unread}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}

            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                aria-label={t("messaging.searchConversations")}
                placeholder={
                  user?.role === "admin"
                    ? t("messaging.searchComplaintsPlaceholder")
                    : t("messaging.searchConversations")
                }
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-9"
              />
            </div>
          </div>

          <div className="flex-1 space-y-4 overflow-y-auto p-2.5">
            {groups.every((g) => g.items.length === 0) ? (
              <div className="px-4 py-12 text-center text-sm text-muted-foreground">
                <MessageSquare className="mx-auto mb-2 h-8 w-8 opacity-40" />
                <p>{t("messaging.noConversations")}</p>
              </div>
            ) : (
              groups.map((group) =>
                group.items.length === 0 ? null : (
                  <div key={group.key}>
                    <p className="mb-1.5 px-2.5 text-[11px] font-semibold tracking-wide text-muted-foreground">
                      {group.label}
                    </p>
                    <div className="space-y-1.5">
                      {group.items.map((c) => {
                        const active = c.id === selectedId;
                        const isComplaint = c.type === "customer_complaint";
                        const primaryTitle = isComplaint ? c.customerName || c.title : c.title;
                        const timeLabel = formatListTimestamp(c.lastMessageAt ?? c.updatedAt);

                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => selectConversation(c.id)}
                            className={cn(
                              "flex w-full items-start gap-3 rounded-2xl border px-3 py-3 text-left transition",
                              active
                                ? "border-primary/40 bg-primary/10 text-foreground"
                                : "border-transparent hover:border-border/60 hover:bg-muted/60",
                            )}
                          >
                            {c.productImage ? (
                              <ProductImage
                                src={c.productImage}
                                alt={c.productName || primaryTitle}
                                className="h-12 w-12 shrink-0 rounded-xl border border-border/60"
                              />
                            ) : (
                              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-secondary text-primary">
                                {isComplaint ? (
                                  <MessageSquareWarning className="h-5 w-5" />
                                ) : c.type === "merchant_general" ? (
                                  <Users className="h-5 w-5" />
                                ) : c.type === "merchant_admin" ? (
                                  <Store className="h-5 w-5" />
                                ) : (
                                  <User className="h-5 w-5" />
                                )}
                              </div>
                            )}

                            <div className="min-w-0 flex-1">
                              <div className="flex items-baseline justify-between gap-2">
                                <p className="truncate text-sm font-semibold text-foreground">
                                  {primaryTitle}
                                </p>
                                {timeLabel && (
                                  <span className="tabular-nums shrink-0 text-[11px] text-muted-foreground">
                                    {timeLabel}
                                  </span>
                                )}
                              </div>

                              {isComplaint ? (
                                <div className="mt-0.5 space-y-0.5 text-xs text-muted-foreground">
                                  {c.merchantName && (
                                    <p className="truncate">
                                      <span className="font-medium text-foreground/80">
                                        {t("messaging.storeLabel")}:
                                      </span>{" "}
                                      {c.merchantName}
                                    </p>
                                  )}
                                  {c.productName && (
                                    <p className="truncate">
                                      <span className="font-medium text-foreground/80">
                                        {t("messaging.productLabel")}:
                                      </span>{" "}
                                      {c.productName}
                                    </p>
                                  )}
                                </div>
                              ) : (
                                <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground">
                                  {c.customerName && c.type === "product_inquiry" && (
                                    <span className="truncate font-medium text-foreground/80">
                                      {c.customerName}
                                    </span>
                                  )}
                                  {c.merchantName && c.type !== "merchant_admin" && (
                                    <span className="truncate">
                                      {c.customerName ? "· " : ""}
                                      {c.merchantName}
                                    </span>
                                  )}
                                  {c.productName && c.type !== "product_inquiry" && (
                                    <span className="truncate">· {c.productName}</span>
                                  )}
                                </div>
                              )}

                              <p className="mt-1 line-clamp-1 text-xs text-muted-foreground">
                                {c.lastMessagePreview || t("messaging.noMessagesYet")}
                              </p>

                              <div className="mt-1.5 flex items-center justify-between gap-2">
                                <div className="flex min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground">
                                  {c.type === "merchant_admin" && c.merchantReviewStatus ? (
                                    <StatusPill status={c.merchantReviewStatus} />
                                  ) : (
                                    <span
                                      className={cn(
                                        "truncate font-medium",
                                        c.conversationStatus === "awaiting_reply"
                                          ? "text-primary"
                                          : "text-muted-foreground",
                                      )}
                                    >
                                      {statusText(c.conversationStatus)}
                                    </span>
                                  )}
                                  {c.orderId && (
                                    <span className="tabular-nums truncate">
                                      · #{c.orderId}
                                      {c.orderStatus
                                        ? ` · ${orderStatusLabel(t, c.orderStatus)}`
                                        : ""}
                                    </span>
                                  )}
                                </div>

                                {c.unreadCount > 0 && (
                                  <span className="tabular-nums inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-destructive px-1.5 text-[11px] font-bold text-white">
                                    {c.unreadCount > 99 ? "99+" : c.unreadCount}
                                  </span>
                                )}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ),
              )
            )}
          </div>
        </aside>

        {/* Active thread panel */}
        <section
          className={cn(
            "flex min-h-0 flex-col bg-card",
            !mobileShowThread ? "hidden lg:flex" : "flex",
          )}
        >
          {!currentSummary ? (
            <div className="flex flex-1 flex-col items-center justify-center p-10 text-center text-muted-foreground">
              <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-primary/10 text-primary">
                <MessageSquare className="h-7 w-7" />
              </div>
              <p className="text-base font-semibold text-foreground">
                {t("messaging.selectConversation")}
              </p>
              <p className="mt-1 max-w-sm text-xs text-muted-foreground">
                {t("messaging.selectComplaintHint")}
              </p>
              {user?.role === "admin" && (
                <div className="mt-4 flex flex-wrap items-center justify-center gap-3 text-xs tabular-nums">
                  <span>
                    {t("messaging.openComplaintsCount", {
                      count: adminUnreadCounts.complaintCount,
                    })}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {t("messaging.unreadMessagesCount", {
                      count: adminUnreadCounts.all,
                    })}
                  </span>
                </div>
              )}
            </div>
          ) : (
            <>
              <header className="flex flex-wrap items-center justify-between gap-3 border-b bg-card px-4 py-3.5 sm:px-5">
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="shrink-0 gap-1.5 px-2.5"
                    aria-label={t("messaging.backToList")}
                    onClick={handleBackToList}
                  >
                    <ArrowLeft className="h-4 w-4" />
                    <span className="hidden sm:inline">{t("messaging.backToList")}</span>
                  </Button>

                  {currentSummary.productImage ? (
                    <ProductImage
                      src={currentSummary.productImage}
                      alt={currentSummary.productName || currentSummary.title}
                      className="h-10 w-10 shrink-0 rounded-xl border border-border/60"
                    />
                  ) : (
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-secondary text-primary">
                      {currentSummary.type === "customer_complaint" ? (
                        <MessageSquareWarning className="h-5 w-5" />
                      ) : (
                        <Store className="h-5 w-5" />
                      )}
                    </div>
                  )}

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="truncate text-base font-bold text-foreground">
                        {currentSummary.type === "customer_complaint"
                          ? currentSummary.customerName || currentSummary.title
                          : currentSummary.title}
                      </h2>
                      {currentSummary.merchantReviewStatus ? (
                        <StatusPill status={currentSummary.merchantReviewStatus} />
                      ) : (
                        <span className="text-xs font-medium text-primary">
                          {statusText(currentSummary.conversationStatus)}
                        </span>
                      )}
                    </div>

                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                      {currentSummary.merchantName && (
                        <span className="inline-flex items-center gap-1 truncate">
                          <Store className="h-3 w-3 shrink-0" />
                          <span>
                            {t("messaging.storeLabel")}: {currentSummary.merchantName}
                          </span>
                        </span>
                      )}
                      {currentSummary.productName && (
                        <span className="truncate">
                          · {t("messaging.productLabel")}: {currentSummary.productName}
                        </span>
                      )}
                      {currentSummary.orderId && (
                        <span className="tabular-nums truncate">
                          · {t("shop.orderLabel")} #{currentSummary.orderId}
                          {currentSummary.orderStatus
                            ? ` (${orderStatusLabel(t, currentSummary.orderStatus)})`
                            : ""}
                          {currentSummary.orderTotal != null
                            ? ` · ${formatPrice(currentSummary.orderTotal)}`
                            : ""}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  {currentSummary.orderId && (
                    <Button asChild size="sm" variant="outline">
                      {user?.role === "admin" ? (
                        <Link to="/admin/orders">{t("messaging.viewOrder")}</Link>
                      ) : (
                        <Link to="/orders/$id" params={{ id: currentSummary.orderId }}>
                          {t("messaging.viewOrder")}
                        </Link>
                      )}
                    </Button>
                  )}
                  {currentSummary.productId && (
                    <Button asChild size="sm" variant="outline">
                      <Link to="/product/$id" params={{ id: currentSummary.productId }}>
                        {t("shop.viewDetails")}
                      </Link>
                    </Button>
                  )}
                </div>
              </header>

              <div className="flex-1 space-y-3 overflow-y-auto bg-muted/20 p-4 dark:bg-background/30 sm:p-5">
                {loadingThread && messages.length === 0 ? (
                  <div className="flex items-center justify-center py-12 text-sm text-muted-foreground">
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    {t("common.loading")}
                  </div>
                ) : messages.length === 0 ? (
                  <p className="py-12 text-center text-sm text-muted-foreground">
                    {t("messaging.startConversationPrompt")}
                  </p>
                ) : (
                  messages.map((m, idx) => {
                    const isMine = m.senderUserId === user?.id;
                    const prev = idx > 0 ? messages[idx - 1] : undefined;
                    const showDateDivider = !prev || dayKey(prev.createdAt) !== dayKey(m.createdAt);

                    return (
                      <div key={m.id}>
                        {showDateDivider && (
                          <div className="my-3 flex justify-center">
                            <span className="rounded-full bg-muted px-3 py-0.5 text-[11px] font-medium text-muted-foreground">
                              {formatDate(m.createdAt)}
                            </span>
                          </div>
                        )}
                        <div className={cn("flex flex-col", isMine ? "items-end" : "items-start")}>
                          <div
                            className={cn(
                              "group max-w-[85%] px-4 py-2.5 text-sm shadow-xs sm:max-w-[75%]",
                              m.isHidden
                                ? "rounded-2xl border border-dashed bg-muted/40 text-muted-foreground italic"
                                : isMine
                                  ? "rounded-2xl rounded-br-sm bg-primary text-primary-foreground"
                                  : "rounded-2xl rounded-bl-sm border bg-card text-foreground",
                            )}
                          >
                            <div className="mb-1 flex items-center justify-between gap-4 text-[11px] opacity-80">
                              <span className="font-semibold">
                                {m.senderName} ({m.senderRole})
                              </span>
                              <span className="tabular-nums shrink-0">
                                {formatTime(m.createdAt)}
                              </span>
                            </div>
                            <p className="whitespace-pre-wrap break-words leading-relaxed">
                              {m.isHidden && user?.role !== "admin"
                                ? t("messaging.hiddenMessagePlaceholder")
                                : m.body}
                            </p>
                            <div className="mt-1.5 flex items-center justify-end gap-2 text-[10px] opacity-80">
                              {isMine && (
                                <span className="inline-flex items-center gap-0.5">
                                  {m.readByOtherCount > 0 ? (
                                    <>
                                      <CheckCheck className="h-3 w-3" />
                                      {t("messaging.seen")}
                                    </>
                                  ) : (
                                    <>
                                      <Check className="h-3 w-3" />
                                      {t("messaging.sent")}
                                    </>
                                  )}
                                </span>
                              )}
                              {!isMine && (
                                <button
                                  type="button"
                                  aria-label={t("messaging.reportMessage")}
                                  onClick={() => setReportTarget(m)}
                                  className="inline-flex items-center gap-1 rounded px-1 py-0.5 hover:bg-muted/40"
                                >
                                  <Flag className="h-3 w-3" />
                                  <span>{t("messaging.reportButton")}</span>
                                </button>
                              )}
                              {user?.role === "admin" && (
                                <button
                                  type="button"
                                  disabled={modBusyId === m.id}
                                  onClick={() =>
                                    void handleModerateMsg(
                                      m,
                                      m.isHidden ? "unhide_message" : "hide_message",
                                    )
                                  }
                                  className="inline-flex items-center gap-1 rounded px-1 py-0.5 hover:bg-muted/40"
                                >
                                  {m.isHidden ? (
                                    <>
                                      <Eye className="h-3 w-3" />
                                      <span>{t("messaging.unhideMessage")}</span>
                                    </>
                                  ) : (
                                    <>
                                      <EyeOff className="h-3 w-3" />
                                      <span>{t("messaging.hideMessage")}</span>
                                    </>
                                  )}
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={bottomRef} />
              </div>

              <form
                onSubmit={handleSend}
                className="flex items-end gap-2 border-t bg-card p-3.5 sm:p-4"
              >
                <Textarea
                  rows={2}
                  maxLength={2000}
                  disabled={sending || !!user?.chatRestricted}
                  placeholder={
                    user?.chatRestricted
                      ? t("messaging.chatRestrictedBanner")
                      : t("messaging.typeMessagePlaceholder")
                  }
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      void handleSend(e);
                    }
                  }}
                  className="min-h-[44px] flex-1 resize-none"
                />
                <Button
                  type="submit"
                  size="icon"
                  className="h-11 w-11 shrink-0 rounded-full"
                  disabled={sending || !draft.trim() || !!user?.chatRestricted}
                  aria-label={t("messaging.sendButton")}
                >
                  {sending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )}
                </Button>
              </form>
            </>
          )}
        </section>
      </div>

      <Dialog open={!!reportTarget} onOpenChange={(o) => !o && setReportTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("messaging.reportTitle")}</DialogTitle>
            <DialogDescription>
              {reportTarget?.senderName} · {t("messaging.reportDesc")}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submitReport} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="report-reason">{t("messaging.reasonLabel")}</Label>
              <Input
                id="report-reason"
                maxLength={200}
                placeholder={t("messaging.reportReasonPlaceholder")}
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="report-details">{t("messaging.detailsOptional")}</Label>
              <Textarea
                id="report-details"
                rows={3}
                maxLength={1000}
                value={reportDetails}
                onChange={(e) => setReportDetails(e.target.value)}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setReportTarget(null)}>
                {t("common.cancel")}
              </Button>
              <Button type="submit" variant="destructive" disabled={reportBusy}>
                {reportBusy && <Loader2 className="h-4 w-4 animate-spin" />}
                {t("messaging.submitReport")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

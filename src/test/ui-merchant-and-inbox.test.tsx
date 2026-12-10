import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ConversationSummary, ChatMessage } from "@/types/messaging";
import { I18nProvider } from "@/i18n/I18nProvider";

const mocks = vi.hoisted(() => {
  const sampleConversations: ConversationSummary[] = [
    {
      id: "conv-cc-ORD-1042",
      type: "customer_complaint",
      title: "Abebe Kebede",
      merchantId: "m-yosti-electronics",
      merchantName: "Yosti Electronics",
      merchantReviewStatus: null,
      merchantAccountStatus: null,
      customerUserId: "cust-1",
      customerName: "Abebe Kebede",
      productId: "prod-1",
      productName: "Wireless Headphones Pro Extra Long Model Name",
      productImage: "/images/electronics-1.jpg",
      orderId: "ORD-1042",
      orderStatus: "processing",
      orderTotal: 3200,
      orderItemCount: 1,
      conversationStatus: "awaiting_reply",
      lastMessageAt: "2026-12-10T10:00:00.000Z",
      lastMessagePreview: "I have not received my order yet and courier did not call.",
      unreadCount: 2,
      createdAt: "2026-12-10T09:50:00.000Z",
      updatedAt: "2026-12-10T10:00:00.000Z",
    },
    {
      id: "conv-ma-m-1",
      type: "merchant_admin",
      title: "Addis Tech Store",
      merchantId: "m-1",
      merchantName: "Addis Tech Store",
      merchantReviewStatus: "approved",
      merchantAccountStatus: "active",
      customerUserId: null,
      customerName: null,
      productId: null,
      productName: null,
      productImage: "/images/electronics-2.jpg",
      orderId: null,
      orderStatus: null,
      orderTotal: null,
      orderItemCount: null,
      conversationStatus: "replied",
      lastMessageAt: "2026-12-10T08:00:00.000Z",
      lastMessagePreview: "Inventory restock completed.",
      unreadCount: 0,
      createdAt: "2026-12-09T08:00:00.000Z",
      updatedAt: "2026-12-10T08:00:00.000Z",
    },
  ];

  const sampleMessages: ChatMessage[] = [
    {
      id: "msg-1",
      conversationId: "conv-cc-ORD-1042",
      senderUserId: "cust-1",
      senderRole: "customer",
      senderName: "Abebe Kebede",
      body: "Full private complaint message: parcel delayed 3 days.",
      isHidden: false,
      createdAt: "2026-12-10T10:00:00.000Z",
      updatedAt: "2026-12-10T10:00:00.000Z",
      readByOtherCount: 0,
      readByUserIds: [],
    },
  ];

  return {
    sampleConversations,
    sampleMessages,
    navigateMock: vi.fn().mockResolvedValue(undefined),
    refreshMessagingMock: vi.fn().mockResolvedValue(undefined),
    fetchConversationMessagesMock: vi.fn().mockResolvedValue({
      ok: true,
      data: { conversation: sampleConversations[0], messages: sampleMessages },
    }),
    fetchProductReviewsMock: vi.fn().mockResolvedValue([]),
    markConversationReadMock: vi.fn().mockResolvedValue({ ok: true, data: { markedCount: 2 } }),
    sendConversationMessageMock: vi.fn().mockResolvedValue({
      ok: true,
      data: {
        id: "msg-2",
        conversationId: "conv-cc-ORD-1042",
        senderUserId: "admin-1",
        senderRole: "admin",
        senderName: "Yosti Admin",
        body: "Checking with courier right now.",
        isHidden: false,
        createdAt: "2026-12-10T10:05:00.000Z",
        updatedAt: "2026-12-10T10:05:00.000Z",
        readByOtherCount: 0,
        readByUserIds: [],
      },
    }),
    routeSearch: {} as Record<string, unknown>,
    routeParams: { id: "prod-1" } as Record<string, string>,
    authUser: {
      id: "admin-1",
      email: "chalaashenafi5@gmail.com",
      name: "Yosti Admin",
      role: "admin" as "admin" | "customer" | "merchant",
      merchantId: undefined as string | undefined,
      chatRestricted: false,
    },
  };
});

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (opts: { component: unknown }) => ({
    options: opts,
    useParams: () => mocks.routeParams,
    useSearch: () => mocks.routeSearch,
  }),
  Link: ({
    children,
    className,
    title,
    to,
  }: {
    children: React.ReactNode;
    className?: string;
    title?: string;
    to?: string;
  }) => (
    <a href={to ?? "#"} className={className} title={title}>
      {children}
    </a>
  ),
  useNavigate: () => mocks.navigateMock,
}));

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({ user: mocks.authUser }),
}));

vi.mock("@/context/RealtimeContext", () => ({
  useRealtime: () => ({
    conversations: mocks.sampleConversations,
    refreshMessaging: mocks.refreshMessagingMock,
    subscribeEvents: () => () => {},
  }),
}));

vi.mock("@/services/messagingService", () => ({
  fetchConversationMessages: (...args: unknown[]) => mocks.fetchConversationMessagesMock(...args),
  markConversationRead: (...args: unknown[]) => mocks.markConversationReadMock(...args),
  sendConversationMessage: (...args: unknown[]) => mocks.sendConversationMessageMock(...args),
  openConversation: vi.fn().mockResolvedValue({ ok: true, data: mocks.sampleConversations[0] }),
  performAdminModerationAction: vi.fn().mockResolvedValue({ ok: true, data: {} }),
  submitModerationReport: vi.fn().mockResolvedValue({ ok: true, data: {} }),
}));

vi.mock("@/context/StoreContext", () => ({
  useStore: () => ({
    ready: true,
    products: [
      {
        id: "prod-1",
        name: "Wireless Headphones Pro",
        description: "Studio wireless ANC headphones.",
        price: 3200,
        originalPrice: 3800,
        category: "electronics",
        image: "/images/electronics-1.jpg",
        images: ["/images/electronics-1.jpg"],
        rating: 4.8,
        reviewCount: 4,
        unitsSold: 12,
        unitsDelivered: 10,
        stock: 9,
        sku: "YS-HP-01",
        merchantId: "m-yosti-electronics",
        merchantName: "Yosti Electronics Mega Marketplace Store With Long Name",
        featured: true,
        tags: ["audio"],
        status: "active",
        approvalStatus: "approved",
        createdAt: "2026-12-01T00:00:00.000Z",
      },
    ],
    allProducts: [],
    orders: [],
    getStore: () => ({
      merchantId: "m-yosti-electronics",
      name: "Yosti Electronics Mega Marketplace Store With Long Name",
      description: "Electronics",
      logo: "/images/electronics-1.jpg",
      email: "shop@yosti.et",
      phone: "+251911000000",
      city: "Addis Ababa",
      status: "active",
    }),
    reload: vi.fn().mockResolvedValue(undefined),
  }),
}));

vi.mock("@/context/CartContext", () => ({
  useCart: () => ({ add: () => ({ ok: true }) }),
}));

vi.mock("@/context/WishlistContext", () => ({
  useWishlist: () => ({ has: () => false, toggle: () => true }),
}));

vi.mock("@/services/dataService", () => ({
  fetchProductReviews: (...args: unknown[]) => mocks.fetchProductReviewsMock(...args),
  moderateReviewRpc: vi.fn().mockResolvedValue({ ok: true }),
  submitProductReviewRpc: vi.fn().mockResolvedValue({ ok: true }),
}));

import { Route as MessagesRoute } from "@/routes/_authenticated/messages";
import { Route as ProductRoute } from "@/routes/_authenticated/product.$id";

describe("UI behavior: Product Detail merchant card & Telegram-style Admin Complaint Inbox", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.routeSearch = {};
    mocks.routeParams = { id: "prod-1" };
    Element.prototype.scrollIntoView = vi.fn();
  });

  afterEach(() => {
    cleanup();
  });

  it("renders Product Detail merchant card with clean responsive flex stacking and no overlapping button structure", async () => {
    const ProductComponent = ProductRoute.options.component as React.ComponentType;
    render(
      <I18nProvider>
        <ProductComponent />
      </I18nProvider>,
    );

    await waitFor(() => {
      expect(mocks.fetchProductReviewsMock).toHaveBeenCalledWith("prod-1");
    });

    const storeLink = screen.getByTitle("Yosti Electronics Mega Marketplace Store With Long Name");
    const msgButton = screen.getByRole("button", { name: /Message Merchant/i });
    const city = screen.getByText("Addis Ababa");

    expect(storeLink).toHaveClass("truncate");
    expect(city).toHaveClass("truncate");
    expect(msgButton).toHaveClass("shrink-0", "w-full", "sm:w-auto");

    const card = msgButton.parentElement;
    expect(card).toHaveClass(
      "flex",
      "flex-col",
      "sm:flex-row",
      "sm:items-center",
      "sm:justify-between",
    );
  });

  it("shows complaint summaries first without loading messages, opens chat on click, marks read, and navigates back cleanly", async () => {
    mocks.routeSearch = { tab: "complaints" };
    const MessagesComponent = MessagesRoute.options.component as React.ComponentType;
    render(
      <I18nProvider>
        <MessagesComponent />
      </I18nProvider>,
    );

    expect(screen.getByText("Abebe Kebede")).toBeInTheDocument();
    expect(screen.getByText(/Yosti Electronics/)).toBeInTheDocument();
    expect(screen.getByText(/Wireless Headphones Pro/)).toBeInTheDocument();
    expect(screen.getByText(/#ORD-1042/)).toBeInTheDocument();
    expect(
      screen.getByText("I have not received my order yet and courier did not call."),
    ).toBeInTheDocument();
    expect(screen.getByText("Needs reply")).toBeInTheDocument();

    // Full message history MUST NOT be displayed or marked read before Admin clicks a complaint
    expect(
      screen.queryByText("Full private complaint message: parcel delayed 3 days."),
    ).not.toBeInTheDocument();
    expect(mocks.fetchConversationMessagesMock).not.toHaveBeenCalled();
    expect(mocks.markConversationReadMock).not.toHaveBeenCalled();

    const searchInput = screen.getByPlaceholderText(/Search customer, store, product/i);
    fireEvent.change(searchInput, { target: { value: "Abebe" } });
    expect(screen.getByText("Abebe Kebede")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Abebe Kebede").closest("button")!);

    await waitFor(() => {
      expect(mocks.fetchConversationMessagesMock).toHaveBeenCalledWith("conv-cc-ORD-1042");
      expect(mocks.markConversationReadMock).toHaveBeenCalledWith("conv-cc-ORD-1042");
    });

    expect(
      await screen.findByText("Full private complaint message: parcel delayed 3 days."),
    ).toBeInTheDocument();

    const composer = screen.getByPlaceholderText(/Type a message/i);
    fireEvent.change(composer, { target: { value: "Checking with courier right now." } });
    fireEvent.click(screen.getByRole("button", { name: /Send/i }));

    await waitFor(() => {
      expect(mocks.sendConversationMessageMock).toHaveBeenCalledWith(
        "conv-cc-ORD-1042",
        "Checking with courier right now.",
      );
    });
    expect(await screen.findByText("Checking with courier right now.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Back to conversations/i }));
    await waitFor(() => {
      expect(
        screen.queryByText("Full private complaint message: parcel delayed 3 days."),
      ).not.toBeInTheDocument();
    });
    expect((searchInput as HTMLInputElement).value).toBe("Abebe");
  });
});

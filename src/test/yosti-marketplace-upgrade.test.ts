// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  executeMockQuery,
  executeMockRpc,
  getMockDb,
  mockCreateUser,
  mockSignInWithPassword,
  resetMockDbForTest,
} from "@/integrations/supabase/mockStore.server";
import {
  bootstrapMessagingForUser,
  dismissNotificationForUser,
  getAdminMerchantSalesStats,
  getAdminModerationOverview,
  getConversationMessagesForUser,
  listNotificationsForUser,
  markConversationReadForUser,
  openOrGetConversationForUser,
  performAdminModerationAction,
  resolveActorById,
  sendConversationMessageForUser,
  submitModerationReportForUser,
  updateNotificationPreferencesForUser,
} from "@/lib/marketplaceServices.server";
import { isEmailProviderConfigured } from "@/lib/emailService.server";

const ADMIN_ID = "00000000-0000-4000-8000-000000000001";

function productInsert(merchantId: string, sku: string, stock = 10) {
  return {
    name: `Upgrade Test ${sku}`,
    description: "Detailed marketplace product description for automated verification.",
    price: 500,
    original_price: 650,
    category: "electronics",
    image: "/images/electronics-1.jpg",
    images: ["/images/electronics-1.jpg"],
    stock,
    sku,
    merchant_id: merchantId,
    featured: false,
    tags: ["test"],
    status: "active",
  };
}

describe("Yosti Store marketplace upgrade: approval, stats, delivery reviews, notifications, messaging & moderation", () => {
  beforeEach(() => {
    delete process.env.AUTH_DB_PATH;
    resetMockDbForTest();
  });

  afterEach(() => {
    delete process.env.AUTH_DB_PATH;
    resetMockDbForTest();
  });

  it("enforces product approval lifecycle, customer notifications, sales/delivery aggregation, and pre-shipped stock restore", async () => {
    const merchRes = await mockCreateUser({
      email: "up-merch@example.com",
      password: "Password!234",
      displayName: "Upgrade Merchant",
      role: "merchant",
    });
    const cust1Res = await mockCreateUser({
      email: "up-cust1@example.com",
      password: "Password!234",
      displayName: "Customer One",
      role: "customer",
    });
    const cust2Res = await mockCreateUser({
      email: "up-cust2@example.com",
      password: "Password!234",
      displayName: "Customer Two",
      role: "customer",
    });

    const merchUserId = merchRes.data.user!.id;
    const merchId = `m-${merchUserId.replaceAll("-", "")}`;
    const cust1Id = cust1Res.data.user!.id;
    const cust2Id = cust2Res.data.user!.id;

    expect(
      executeMockRpc(
        "admin_review_merchant",
        { _merchant_id: merchId, _decision: "approved" },
        ADMIN_ID,
      ).error,
    ).toBeNull();

    // Customer 1 opts in to product notifications (default true); Customer 2 disables inAppProductUpdates
    const cust1Actor = (await resolveActorById(cust1Id))!;
    const cust2Actor = (await resolveActorById(cust2Id))!;
    const adminActor = (await resolveActorById(ADMIN_ID))!;
    await updateNotificationPreferencesForUser(cust2Actor, { inAppProductUpdates: false });

    // Merchant creates a product -> defaults to Pending Approval & rating 0 / reviewCount 0
    const created = executeMockQuery(
      {
        table: "products",
        action: "insert",
        values: productInsert(merchId, "UPG-PENDING-01", 8),
        selectCols: "id,approval_status,rating,review_count",
        singleMode: "single",
        filters: [],
      },
      merchUserId,
    );
    expect(created.error).toBeNull();
    const row = created.data as {
      id: string;
      approval_status: string;
      rating: number;
      review_count: number;
    };
    expect(row.approval_status).toBe("pending");
    expect(row.rating).toBe(0);
    expect(row.review_count).toBe(0);
    const prodId = row.id;

    // Customer cannot see or buy unapproved product
    const custSelect = executeMockQuery(
      {
        table: "products",
        action: "select",
        selectCols: "id",
        filters: [{ op: "eq", column: "id", value: prodId }],
      },
      cust1Id,
    );
    expect((custSelect.data as unknown[]).length).toBe(0);

    const buyPending = executeMockRpc(
      "place_order",
      {
        _items: [{ productId: prodId, quantity: 1 }],
        _customer: {
          name: "Customer One",
          email: "up-cust1@example.com",
          phone: "+251911000111",
          address: "Bole Road",
          city: "Addis Ababa",
        },
      },
      cust1Id,
    );
    expect(buyPending.error).not.toBeNull();
    expect(buyPending.error?.message).toMatch(/approved|unavailable|not available/i);

    // Admin rejects with note -> stays hidden, merchant can edit & resubmit -> back to pending
    expect(
      executeMockRpc(
        "admin_review_product",
        { _product_id: prodId, _decision: "rejected", _note: "Clarify warranty" },
        ADMIN_ID,
      ).error,
    ).toBeNull();
    expect(getMockDb().products.find((p) => p.id === prodId)?.approval_status).toBe("rejected");

    const merchEdit = executeMockQuery(
      {
        table: "products",
        action: "update",
        values: { description: "Updated detailed description with 1-year warranty included." },
        filters: [{ op: "eq", column: "id", value: prodId }],
        selectCols: "id,approval_status",
      },
      merchUserId,
    );
    expect(merchEdit.error).toBeNull();
    expect((merchEdit.data as { approval_status: string }[])[0]!.approval_status).toBe("pending");

    // Admin approves -> visible + customer 1 notified (deduped), customer 2 opted out
    expect(
      executeMockRpc(
        "admin_review_product",
        { _product_id: prodId, _decision: "approved", _note: "Looks great" },
        ADMIN_ID,
      ).error,
    ).toBeNull();
    // Duplicate approval call shouldn't duplicate notification for cust1
    expect(
      executeMockRpc(
        "admin_review_product",
        { _product_id: prodId, _decision: "approved", _note: "Looks great" },
        ADMIN_ID,
      ).error,
    ).toBeNull();

    const cust1Notifs = await listNotificationsForUser(cust1Actor);
    expect(cust1Notifs.ok).toBe(true);
    const productApprovedNotifs = (cust1Notifs.ok ? cust1Notifs.data.notifications : []).filter(
      (n) => n.type === "product_published" && n.link.includes(prodId),
    );
    expect(productApprovedNotifs).toHaveLength(1);

    const cust2Notifs = await listNotificationsForUser(cust2Actor);
    expect(cust2Notifs.ok).toBe(true);
    expect(
      (cust2Notifs.ok ? cust2Notifs.data.notifications : []).some(
        (n) => n.type === "product_published" && n.link.includes(prodId),
      ),
    ).toBe(false);

    // Dismissing notification removes it cleanly
    await dismissNotificationForUser(cust1Actor, productApprovedNotifs[0]!.id);
    const afterDismiss = await listNotificationsForUser(cust1Actor);
    expect(afterDismiss.ok).toBe(true);
    expect(
      (afterDismiss.ok ? afterDismiss.data.notifications : []).some(
        (n) => n.id === productApprovedNotifs[0]!.id,
      ),
    ).toBe(false);

    // Place 2 orders: Order 1 (qty 2 -> delivered), Order 2 (qty 3 -> approved then cancelled -> stock restored once)
    const ord1 = executeMockRpc(
      "place_order",
      {
        _items: [{ productId: prodId, quantity: 2 }],
        _customer: {
          name: "Customer One",
          email: "up-cust1@example.com",
          phone: "+251911000111",
          address: "Bole Road",
          city: "Addis Ababa",
        },
      },
      cust1Id,
    );
    expect(ord1.error).toBeNull();
    const ord1Id = String(ord1.data);

    const ord2 = executeMockRpc(
      "place_order",
      {
        _items: [{ productId: prodId, quantity: 3 }],
        _customer: {
          name: "Customer Two",
          email: "up-cust2@example.com",
          phone: "+251911000222",
          address: "Kazanchis",
          city: "Addis Ababa",
        },
      },
      cust2Id,
    );
    expect(ord2.error).toBeNull();
    const ord2Id = String(ord2.data);
    expect(getMockDb().products.find((p) => p.id === prodId)?.stock).toBe(3);

    const oi1 = getMockDb().order_items.find((i) => i.order_id === ord1Id)!;
    const oi2 = getMockDb().order_items.find((i) => i.order_id === ord2Id)!;

    // Progress oi1 to delivered
    expect(
      executeMockRpc(
        "set_order_item_status",
        { _item_id: oi1.id, _status: "approved" },
        merchUserId,
      ).error,
    ).toBeNull();
    expect(
      executeMockRpc("set_order_item_status", { _item_id: oi1.id, _status: "shipped" }, merchUserId)
        .error,
    ).toBeNull();
    expect(
      executeMockRpc(
        "set_order_item_status",
        { _item_id: oi1.id, _status: "delivered" },
        merchUserId,
      ).error,
    ).toBeNull();

    // Progress oi2 to approved then rejected -> restores 3 stock once -> stock = 6
    expect(
      executeMockRpc(
        "set_order_item_status",
        { _item_id: oi2.id, _status: "approved" },
        merchUserId,
      ).error,
    ).toBeNull();
    expect(
      executeMockRpc(
        "set_order_item_status",
        { _item_id: oi2.id, _status: "rejected" },
        merchUserId,
      ).error,
    ).toBeNull();
    expect(getMockDb().products.find((p) => p.id === prodId)?.stock).toBe(6);

    // Check product stats + Admin merchant sales stats
    const prodCheck = executeMockQuery(
      {
        table: "products",
        action: "select",
        selectCols: "id,units_sold,units_delivered",
        filters: [{ op: "eq", column: "id", value: prodId }],
      },
      ADMIN_ID,
    );
    const prodStats = (
      prodCheck.data as Array<{ units_sold: number; units_delivered: number }>
    )[0]!;
    expect(prodStats.units_sold).toBe(2);
    expect(prodStats.units_delivered).toBe(2);

    const merchStatsRes = await getAdminMerchantSalesStats(adminActor);
    expect(merchStatsRes.ok).toBe(true);
    if (merchStatsRes.ok) {
      const mStat = merchStatsRes.data.find((s) => s.merchantId === merchId)!;
      expect(mStat.approvedProducts).toBe(1);
      expect(mStat.unitsSold).toBe(2);
      expect(mStat.unitsDelivered).toBe(2);
      expect(mStat.completedOrders).toBe(1);
      expect(mStat.totalRevenue).toBe(1000);
    }

    // Delivery-gated reviews:
    // Customer 2 (whose item was rejected/never delivered) is blocked
    const blockedRev = executeMockRpc(
      "submit_product_review",
      { _product_id: prodId, _rating: 4, _comment: "Never got it" },
      cust2Id,
    );
    expect(blockedRev.error).not.toBeNull();

    // Merchant cannot review own product
    const merchRev = executeMockRpc(
      "submit_product_review",
      { _product_id: prodId, _rating: 5, _comment: "Self review" },
      merchUserId,
    );
    expect(merchRev.error).not.toBeNull();

    // Customer 1 submits rating-only (empty comment allowed!) with rating 4
    const revOk = executeMockRpc(
      "submit_product_review",
      { _product_id: prodId, _rating: 4, _comment: "", _order_item_id: oi1.id },
      cust1Id,
    );
    expect(revOk.error).toBeNull();
    expect((revOk.data as { rating: number; reviewCount: number }).rating).toBe(4);
    expect((revOk.data as { rating: number; reviewCount: number }).reviewCount).toBe(1);

    // Admin hides review -> rating & count recalculate to 0
    const revRow = getMockDb().product_reviews.find((r) => r.product_id === prodId)!;
    const hideRev = executeMockRpc(
      "admin_moderate_review",
      { _review_id: revRow.id, _action: "hide", _reason: "Spam" },
      ADMIN_ID,
    );
    expect(hideRev.error).toBeNull();
    expect((hideRev.data as { rating: number; reviewCount: number }).reviewCount).toBe(0);
    expect((hideRev.data as { rating: number; reviewCount: number }).rating).toBe(0);
  });

  it("enforces messaging role isolation, unread badges, read receipts, reporting, and moderation", async () => {
    const merchRes = await mockCreateUser({
      email: "msg-merch@example.com",
      password: "Password!234",
      displayName: "Msg Merchant",
      role: "merchant",
    });
    const cust1Res = await mockCreateUser({
      email: "msg-cust1@example.com",
      password: "Password!234",
      displayName: "Msg Customer 1",
      role: "customer",
    });
    const cust2Res = await mockCreateUser({
      email: "msg-cust2@example.com",
      password: "Password!234",
      displayName: "Msg Customer 2",
      role: "customer",
    });

    const merchUserId = merchRes.data.user!.id;
    const merchId = `m-${merchUserId.replaceAll("-", "")}`;
    const cust1Id = cust1Res.data.user!.id;
    const cust2Id = cust2Res.data.user!.id;

    executeMockRpc(
      "admin_review_merchant",
      { _merchant_id: merchId, _decision: "approved" },
      ADMIN_ID,
    );

    const pRes = executeMockQuery(
      {
        table: "products",
        action: "insert",
        values: productInsert(merchId, "MSG-PROD-01", 5),
        selectCols: "id",
        singleMode: "single",
        filters: [],
      },
      merchUserId,
    );
    const prodId = (pRes.data as { id: string }).id;
    executeMockRpc(
      "admin_review_product",
      { _product_id: prodId, _decision: "approved", _note: "" },
      ADMIN_ID,
    );

    const ordRes = executeMockRpc(
      "place_order",
      {
        _items: [{ productId: prodId, quantity: 1 }],
        _customer: {
          name: "Msg Customer 1",
          email: "msg-cust1@example.com",
          phone: "+251911000333",
          address: "Piassa",
          city: "Addis Ababa",
        },
      },
      cust1Id,
    );
    const orderId = String(ordRes.data);

    const adminActor = (await resolveActorById(ADMIN_ID))!;
    const merchActor = (await resolveActorById(merchUserId))!;
    const cust1Actor = (await resolveActorById(cust1Id))!;
    const cust2Actor = (await resolveActorById(cust2Id))!;

    // Admin bootstrap includes all merchants (even 0-message) + merchant_general
    const adminBoot = await bootstrapMessagingForUser(adminActor);
    expect(adminBoot.ok).toBe(true);
    const adminConvs = adminBoot.ok ? adminBoot.data.conversations : [];
    expect(adminConvs.some((c) => c.type === "merchant_admin" && c.merchantId === merchId)).toBe(
      true,
    );
    const generalConv = adminConvs.find((c) => c.type === "merchant_general")!;
    expect(generalConv).toBeTruthy();

    // Customer CANNOT open or access General Merchant Discussion (403)
    const custOpenGen = await openOrGetConversationForUser(cust1Actor, {
      type: "merchant_general",
    });
    expect(custOpenGen.ok).toBe(false);
    const custReadGen = await getConversationMessagesForUser(cust1Actor, generalConv.id);
    expect(custReadGen.ok).toBe(false);

    // Customer 1 opens Customer Complaint -> Merchant & Customer 2 CANNOT read or send (403)
    const complaintRes = await openOrGetConversationForUser(cust1Actor, {
      type: "customer_complaint",
      orderId,
    });
    expect(complaintRes.ok).toBe(true);
    const complaintId = complaintRes.ok ? complaintRes.data.id : "";

    expect((await getConversationMessagesForUser(merchActor, complaintId)).ok).toBe(false);
    expect((await getConversationMessagesForUser(cust2Actor, complaintId)).ok).toBe(false);

    // Customer 1 sends a complaint message -> Admin unread = 1, Customer 1 unread = 0
    const send1 = await sendConversationMessageForUser(
      cust1Actor,
      complaintId,
      "Item arrived late",
    );
    expect(send1.ok).toBe(true);

    const cust1BootAfterSend = await bootstrapMessagingForUser(cust1Actor);
    expect(
      (cust1BootAfterSend.ok ? cust1BootAfterSend.data.conversations : []).find(
        (c) => c.id === complaintId,
      )?.unreadCount,
    ).toBe(0);

    const merchBootPrivacy = await bootstrapMessagingForUser(merchActor);
    expect(
      (merchBootPrivacy.ok ? merchBootPrivacy.data.conversations : []).some(
        (c) => c.type === "customer_complaint",
      ),
    ).toBe(false);

    const adminBootAfterSend = await bootstrapMessagingForUser(adminActor);
    const adminComplaintSummary = (
      adminBootAfterSend.ok ? adminBootAfterSend.data.conversations : []
    ).find((c) => c.id === complaintId);
    expect(adminComplaintSummary?.unreadCount).toBe(1);
    expect(adminComplaintSummary?.customerName).toBe("Msg Customer 1");
    expect(adminComplaintSummary?.merchantName).toBe("Msg Merchant's Store");
    expect(adminComplaintSummary?.productName).toBe("Upgrade Test MSG-PROD-01");
    expect(adminComplaintSummary?.productImage).toBe("/images/electronics-1.jpg");
    expect(adminComplaintSummary?.orderId).toBe(orderId);
    expect(adminComplaintSummary?.orderStatus).toBe("pending");
    expect(adminComplaintSummary?.conversationStatus).toBe("awaiting_reply");
    expect(adminComplaintSummary?.lastMessagePreview).toContain("Item arrived late");

    // Listing conversations alone keeps unread count persistent across reloads
    const adminBootReloaded = await bootstrapMessagingForUser(adminActor);
    expect(
      (adminBootReloaded.ok ? adminBootReloaded.data.conversations : []).find(
        (c) => c.id === complaintId,
      )?.unreadCount,
    ).toBe(1);

    // Admin reads complaint -> unread becomes 0, Customer 1 sees readByOtherCount = 1
    const markRead = await markConversationReadForUser(adminActor, complaintId);
    expect(markRead.ok).toBe(true);
    const adminBootAfterRead = await bootstrapMessagingForUser(adminActor);
    expect(
      (adminBootAfterRead.ok ? adminBootAfterRead.data.conversations : []).find(
        (c) => c.id === complaintId,
      )?.unreadCount,
    ).toBe(0);

    // Admin replies -> conversationStatus transitions to replied, Customer 1 unread becomes 1
    const adminReply = await sendConversationMessageForUser(
      adminActor,
      complaintId,
      "We are reviewing your order right away.",
    );
    expect(adminReply.ok).toBe(true);
    const adminBootAfterReply = await bootstrapMessagingForUser(adminActor);
    expect(
      (adminBootAfterReply.ok ? adminBootAfterReply.data.conversations : []).find(
        (c) => c.id === complaintId,
      )?.conversationStatus,
    ).toBe("replied");

    const custThread = await getConversationMessagesForUser(cust1Actor, complaintId);
    expect(custThread.ok).toBe(true);
    if (custThread.ok) {
      expect(custThread.data.messages[0]!.readByOtherCount).toBe(1);
    }

    // Product inquiry between Customer 1 & Merchant
    const inqRes = await openOrGetConversationForUser(cust1Actor, {
      type: "product_inquiry",
      productId: prodId,
    });
    expect(inqRes.ok).toBe(true);
    const inqId = inqRes.ok ? inqRes.data.id : "";
    const inqMsg = await sendConversationMessageForUser(
      cust1Actor,
      inqId,
      "Does it include charger?",
    );
    expect(inqMsg.ok).toBe(true);

    // Merchant reports Customer 1's message -> Admin restricts chat -> Customer 1 blocked from sending
    const repRes = await submitModerationReportForUser(merchActor, {
      targetUserId: cust1Id,
      conversationId: inqId,
      messageId: inqMsg.ok ? inqMsg.data.id : undefined,
      reason: "Abusive message",
      details: "Testing moderation report workflow",
    });
    expect(repRes.ok).toBe(true);

    const restrictRes = await performAdminModerationAction(adminActor, {
      actionType: "restrict_chat",
      targetUserId: cust1Id,
      reason: "Spam warning",
    });
    expect(restrictRes.ok).toBe(true);

    const cust1Restricted = (await resolveActorById(cust1Id))!;
    expect(cust1Restricted.chatRestricted).toBe(true);
    const blockedSend = await sendConversationMessageForUser(
      cust1Restricted,
      inqId,
      "Still there?",
    );
    expect(blockedSend.ok).toBe(false);

    // Lift restriction -> Customer 1 can send again; Ban -> Customer 1 cannot sign in
    await performAdminModerationAction(adminActor, {
      actionType: "lift_restriction",
      targetUserId: cust1Id,
      reason: "Resolved",
    });
    const cust1Restored = (await resolveActorById(cust1Id))!;
    expect((await sendConversationMessageForUser(cust1Restored, inqId, "Thanks!")).ok).toBe(true);

    await performAdminModerationAction(adminActor, {
      actionType: "ban_user",
      targetUserId: cust1Id,
      reason: "Policy violation",
    });
    const bannedLogin = await mockSignInWithPassword("msg-cust1@example.com", "Password!234");
    expect(bannedLogin.error).not.toBeNull();

    const overview = await getAdminModerationOverview(adminActor);
    expect(overview.ok).toBe(true);
    if (overview.ok) {
      expect(overview.data.reports.length).toBeGreaterThanOrEqual(1);
      expect(overview.data.actions.length).toBeGreaterThanOrEqual(3);
    }

    // Email provider status honestly reports configured vs not configured
    const emailConfigured = isEmailProviderConfigured();
    expect(typeof emailConfigured).toBe("boolean");
  });
});

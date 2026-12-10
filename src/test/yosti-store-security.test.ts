// @vitest-environment node
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { dbFindUserByEmail } from "@/integrations/supabase/authDb.server";
import {
  createPasswordResetTokenForEmail,
  executeMockQuery,
  executeMockRpc,
  getMockDb,
  handleMockSupabaseRequest,
  mockCreateUser,
  mockSignInWithPassword,
  resetMockDbForTest,
  subscribeMockNewsletter,
  updateUserCredentialsById,
  verifyPasswordResetToken,
} from "@/integrations/supabase/mockStore.server";

const scryptAsync = promisify(crypto.scrypt);

const VALID_ITEM = (merchantId: string, sku: string, overrides?: Record<string, unknown>) => ({
  name: `Test Product ${sku}`,
  description: "Authentic high-quality marketplace product in Yosti Store.",
  price: 1200,
  original_price: 1500,
  category: "electronics",
  image: "/images/electronics-1.jpg",
  images: ["/images/electronics-1.jpg"],
  stock: 10,
  sku,
  merchant_id: merchantId,
  featured: false,
  tags: ["yosti", "verified"],
  status: "active",
  ...overrides,
});

describe("Yosti Store marketplace permissions and product/order workflows", () => {
  beforeEach(() => {
    delete process.env.AUTH_DB_PATH;
    resetMockDbForTest();
  });

  afterEach(() => {
    delete process.env.AUTH_DB_PATH;
    resetMockDbForTest();
  });

  it("enforces admin, merchant, pending/rejected/suspended, multi-merchant orders, stock updates, and ownership", async () => {
    const adminId = "00000000-0000-4000-8000-000000000001";
    const yostiMerchantId = "m-yosti-store";

    // Create Merchant A, Merchant B, Pending Merchant, Rejected Merchant, Suspended Merchant, Customer
    const merchA = await mockCreateUser({
      email: "mercha@example.com",
      password: "Password!234",
      displayName: "Merchant Alpha",
      role: "merchant",
    });
    const merchB = await mockCreateUser({
      email: "merchb@example.com",
      password: "Password!234",
      displayName: "Merchant Beta",
      role: "merchant",
    });
    const pend = await mockCreateUser({
      email: "pending@example.com",
      password: "Password!234",
      displayName: "Pending Merchant",
      role: "merchant",
    });
    const rej = await mockCreateUser({
      email: "rejected@example.com",
      password: "Password!234",
      displayName: "Rejected Merchant",
      role: "merchant",
    });
    const susp = await mockCreateUser({
      email: "suspended@example.com",
      password: "Password!234",
      displayName: "Suspended Merchant",
      role: "merchant",
    });
    const cust = await mockCreateUser({
      email: "cust@example.com",
      password: "Password!234",
      displayName: "Shopper One",
      role: "customer",
    });

    const merchAUserId = merchA.data.user!.id;
    const merchBUserId = merchB.data.user!.id;
    const pendUserId = pend.data.user!.id;
    const rejUserId = rej.data.user!.id;
    const suspUserId = susp.data.user!.id;
    const custUserId = cust.data.user!.id;

    const midA = `m-${merchAUserId.replaceAll("-", "")}`;
    const midB = `m-${merchBUserId.replaceAll("-", "")}`;
    const midPend = `m-${pendUserId.replaceAll("-", "")}`;
    const midRej = `m-${rejUserId.replaceAll("-", "")}`;
    const midSusp = `m-${suspUserId.replaceAll("-", "")}`;

    // Approve A, B, and Susp; reject Rej; then suspend Susp
    expect(
      executeMockRpc(
        "admin_review_merchant",
        { _merchant_id: midA, _decision: "approved" },
        adminId,
      ).error,
    ).toBeNull();
    expect(
      executeMockRpc(
        "admin_review_merchant",
        { _merchant_id: midB, _decision: "approved" },
        adminId,
      ).error,
    ).toBeNull();
    expect(
      executeMockRpc(
        "admin_review_merchant",
        { _merchant_id: midRej, _decision: "rejected" },
        adminId,
      ).error,
    ).toBeNull();
    expect(
      executeMockRpc(
        "admin_review_merchant",
        { _merchant_id: midSusp, _decision: "approved" },
        adminId,
      ).error,
    ).toBeNull();

    // 1. Admin creates, edits, and deletes a product
    const adminCreate = executeMockQuery(
      {
        table: "products",
        action: "insert",
        values: VALID_ITEM(yostiMerchantId, "ADM-YOSTI-01"),
        selectCols: "id,merchant_id",
        singleMode: "single",
        filters: [],
      },
      adminId,
    );
    expect(adminCreate.error).toBeNull();
    const adminProdId = (adminCreate.data as { id: string }).id;

    const adminEdit = executeMockQuery(
      {
        table: "products",
        action: "update",
        values: { price: 1450, stock: 7 },
        filters: [{ op: "eq", column: "id", value: adminProdId }],
        selectCols: "id,price,stock",
      },
      adminId,
    );
    expect(adminEdit.error).toBeNull();
    expect((adminEdit.data as { price: number; stock: number }[])[0]).toMatchObject({
      price: 1450,
      stock: 7,
    });

    const adminDel = executeMockQuery(
      {
        table: "products",
        action: "delete",
        filters: [{ op: "eq", column: "id", value: adminProdId }],
        selectCols: "id",
      },
      adminId,
    );
    expect(adminDel.error).toBeNull();
    expect((adminDel.data as { id: string }[]).length).toBe(1);

    // 2. Approved Merchant A creates a product (and spoofing Merchant B fails)
    const spoofCreate = executeMockQuery(
      {
        table: "products",
        action: "insert",
        values: VALID_ITEM(midB, "SPOOF-A-01"),
        selectCols: "id",
        filters: [],
      },
      merchAUserId,
    );
    expect(spoofCreate.error).not.toBeNull();

    const aCreate = executeMockQuery(
      {
        table: "products",
        action: "insert",
        values: VALID_ITEM("", "MERCHA-01", { stock: 5, price: 800, original_price: 950 }),
        selectCols: "id,merchant_id",
        singleMode: "single",
        filters: [],
      },
      merchAUserId,
    );
    expect(aCreate.error).toBeNull();
    expect((aCreate.data as { merchant_id: string }).merchant_id).toBe(midA);
    const prodAId = (aCreate.data as { id: string }).id;

    const bCreate = executeMockQuery(
      {
        table: "products",
        action: "insert",
        values: VALID_ITEM(midB, "MERCHB-01", { stock: 4, price: 600, original_price: 750 }),
        selectCols: "id,merchant_id",
        singleMode: "single",
        filters: [],
      },
      merchBUserId,
    );
    expect(bCreate.error).toBeNull();
    const prodBId = (bCreate.data as { id: string }).id;

    // Merchant-submitted products default to pending and are hidden from customers until approved
    const pendingBeforeApprove = executeMockQuery(
      {
        table: "products",
        action: "select",
        selectCols: "id,approval_status",
        filters: [{ op: "eq", column: "id", value: prodAId }],
      },
      custUserId,
    );
    expect((pendingBeforeApprove.data as unknown[]).length).toBe(0);

    // Admin approves Merchant A & B products
    expect(
      executeMockRpc(
        "admin_review_product",
        { _product_id: prodAId, _decision: "approved", _note: "" },
        adminId,
      ).error,
    ).toBeNull();
    expect(
      executeMockRpc(
        "admin_review_product",
        { _product_id: prodBId, _decision: "approved", _note: "" },
        adminId,
      ).error,
    ).toBeNull();

    // 3. Merchant A cannot edit or delete Merchant B's product, and cannot reassign own product owner
    const aEditB = executeMockQuery(
      {
        table: "products",
        action: "update",
        values: { price: 10 },
        filters: [{ op: "eq", column: "id", value: prodBId }],
        selectCols: "id",
      },
      merchAUserId,
    );
    expect((aEditB.data as unknown[]).length).toBe(0);

    const aDeleteB = executeMockQuery(
      {
        table: "products",
        action: "delete",
        filters: [{ op: "eq", column: "id", value: prodBId }],
        selectCols: "id",
      },
      merchAUserId,
    );
    expect((aDeleteB.data as unknown[]).length).toBe(0);

    const aStealOwn = executeMockQuery(
      {
        table: "products",
        action: "update",
        values: { merchant_id: midB },
        filters: [{ op: "eq", column: "id", value: prodAId }],
        selectCols: "id",
      },
      merchAUserId,
    );
    expect(aStealOwn.error).not.toBeNull();

    // 4 & 5 & 6. Pending, Rejected, and Suspended merchants cannot create, edit, delete, or sell
    const suspTempProd = executeMockQuery(
      {
        table: "products",
        action: "insert",
        values: VALID_ITEM(midSusp, "SUSP-01", { stock: 6 }),
        selectCols: "id",
        singleMode: "single",
        filters: [],
      },
      suspUserId,
    );
    expect(suspTempProd.error).toBeNull();
    const suspProdId = (suspTempProd.data as { id: string }).id;

    // Admin suspends Susp merchant
    executeMockQuery(
      {
        table: "merchants",
        action: "update",
        values: { status: "suspended" },
        filters: [{ op: "eq", column: "id", value: midSusp }],
      },
      adminId,
    );
    executeMockQuery(
      {
        table: "stores",
        action: "update",
        values: { status: "suspended" },
        filters: [{ op: "eq", column: "merchant_id", value: midSusp }],
      },
      adminId,
    );

    for (const [uid, mid] of [
      [pendUserId, midPend],
      [rejUserId, midRej],
      [suspUserId, midSusp],
    ] as const) {
      const blockedInsert = executeMockQuery(
        {
          table: "products",
          action: "insert",
          values: VALID_ITEM(mid, `BLK-${mid.slice(0, 6)}`),
          selectCols: "id",
          filters: [],
        },
        uid,
      );
      expect(blockedInsert.error).not.toBeNull();
    }

    const suspEdit = executeMockQuery(
      {
        table: "products",
        action: "update",
        values: { price: 999 },
        filters: [{ op: "eq", column: "id", value: suspProdId }],
        selectCols: "id",
      },
      suspUserId,
    );
    expect(suspEdit.error).not.toBeNull();

    const suspDel = executeMockQuery(
      {
        table: "products",
        action: "delete",
        filters: [{ op: "eq", column: "id", value: suspProdId }],
        selectCols: "id",
      },
      suspUserId,
    );
    expect(suspDel.error).not.toBeNull();

    const customerPayload = {
      name: "Abebe Shopper",
      email: "cust@example.com",
      phone: "+251911223344",
      address: "Bole Medhanialem 10",
      city: "Addis Ababa",
      notes: "",
    };

    const buySuspended = executeMockRpc(
      "place_order",
      {
        _items: [{ productId: suspProdId, quantity: 1 }],
        _customer: customerPayload,
      },
      custUserId,
    );
    expect(buySuspended.error).not.toBeNull();

    // 7. Admin sees all products across all merchants
    const adminList = executeMockQuery(
      { table: "products", action: "select", selectCols: "id", filters: [] },
      adminId,
    );
    expect((adminList.data as unknown[]).length).toBeGreaterThanOrEqual(102);

    // 8 & 11. Customer places multi-merchant order; insufficient stock rejected cleanly; stock decrements
    const overStock = executeMockRpc(
      "place_order",
      {
        _items: [
          { productId: prodAId, quantity: 2 },
          { productId: prodBId, quantity: 99 },
        ],
        _customer: customerPayload,
      },
      custUserId,
    );
    expect(overStock.error).not.toBeNull();
    // Verify prodA stock untouched on failed order
    expect(getMockDb().products.find((p) => p.id === prodAId)?.stock).toBe(5);

    const multiOrder = executeMockRpc(
      "place_order",
      {
        _items: [
          { productId: prodAId, quantity: 2 },
          { productId: prodBId, quantity: 1 },
        ],
        _customer: customerPayload,
      },
      custUserId,
    );
    expect(multiOrder.error).toBeNull();
    const orderId = String(multiOrder.data);
    expect(getMockDb().products.find((p) => p.id === prodAId)?.stock).toBe(3);
    expect(getMockDb().products.find((p) => p.id === prodBId)?.stock).toBe(3);

    // 9. Merchant A sees ONLY its own order_items in the multi-merchant order
    const merchAOrders = executeMockQuery(
      {
        table: "orders",
        action: "select",
        selectCols: "*, order_items(*)",
        filters: [{ op: "eq", column: "id", value: orderId }],
      },
      merchAUserId,
    );
    const merchAOrderRow = (
      merchAOrders.data as { order_items: { id: string; merchant_id: string }[] }[]
    )[0]!;
    expect(merchAOrderRow.order_items).toHaveLength(1);
    expect(merchAOrderRow.order_items[0]!.merchant_id).toBe(midA);

    // Merchant A cannot approve Merchant B's order item
    const bItemId = getMockDb().order_items.find(
      (i) => i.order_id === orderId && i.merchant_id === midB,
    )!.id;
    const crossApprove = executeMockRpc(
      "set_order_item_status",
      { _item_id: bItemId, _status: "approved" },
      merchAUserId,
    );
    expect(crossApprove.error).not.toBeNull();

    // 10. Admin can see all orders (with all items) and update order status + order_events logged
    const adminOrder = executeMockQuery(
      {
        table: "orders",
        action: "select",
        selectCols: "*, order_items(*)",
        filters: [{ op: "eq", column: "id", value: orderId }],
      },
      adminId,
    );
    expect((adminOrder.data as { order_items: unknown[] }[])[0]!.order_items).toHaveLength(2);
    expect(
      executeMockRpc("admin_set_order_status", { _order_id: orderId, _status: "shipped" }, adminId)
        .error,
    ).toBeNull();

    const events = executeMockQuery(
      {
        table: "order_events",
        action: "select",
        selectCols: "id,status",
        filters: [{ op: "eq", column: "order_id", value: orderId }],
      },
      custUserId,
    );
    expect((events.data as { status: string }[]).map((e) => e.status)).toContain("shipped");

    // 12. Product ownership remains correct after editing & purchasing
    expect(getMockDb().products.find((p) => p.id === prodAId)?.merchant_id).toBe(midA);
    expect(getMockDb().products.find((p) => p.id === prodBId)?.merchant_id).toBe(midB);

    // Storage permissions: customer blocked, cross-folder merchant upload blocked
    await updateUserCredentialsById(adminId, { password: "AdminPass!1234" });
    const custLogin = await mockSignInWithPassword("cust@example.com", "Password!234");
    const custToken = custLogin.data.session!.access_token;
    const custUploadRes = await handleMockSupabaseRequest(
      new Request("http://127.0.0.1:3000/__mock_supabase", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${custToken}`,
        },
        body: JSON.stringify({
          op: "storage.upload",
          path: `${custUserId}/test.png`,
          dataUrl: "data:image/png;base64,AAAA",
        }),
      }),
    );
    const custUploadJson = (await custUploadRes.json()) as { error: unknown };
    expect(custUploadJson.error).not.toBeNull();
  }, 20_000);

  it("verifies scrypt password hashes and normalizes emails consistently across setup and login", async () => {
    const adminId = "00000000-0000-4000-8000-000000000001";
    const merchantId = "00000000-0000-4000-8000-000000000002";

    await updateUserCredentialsById(adminId, {
      email: "  ChalaAshenafi5@GMAIL.com ",
      password: "TestAdmin!234",
    });
    await updateUserCredentialsById(merchantId, {
      email: " Yosti829@GMAIL.com ",
      password: "TestMerch!234",
    });

    const adminLoginRes = await handleMockSupabaseRequest(
      new Request("http://127.0.0.1:3000/__mock_supabase", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          op: "auth.signInWithPassword",
          email: "  CHALAASHENAFI5@gmail.com  ",
          password: "TestAdmin!234",
        }),
      }),
    );
    const adminLoginJson = (await adminLoginRes.json()) as {
      data: {
        user: { id: string; email: string } | null;
        session: { access_token: string } | null;
      };
      error: { message: string } | null;
    };
    expect(adminLoginJson.error).toBeNull();
    expect(adminLoginJson.data.user?.id).toBe(adminId);
    expect(adminLoginJson.data.user?.email).toBe("chalaashenafi5@gmail.com");
    expect(adminLoginJson.data.session?.access_token).toBeTruthy();

    const merchLoginRes = await handleMockSupabaseRequest(
      new Request("http://127.0.0.1:3000/__mock_supabase", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          op: "auth.signInWithPassword",
          email: "yosti829@gmail.com",
          password: "TestMerch!234",
        }),
      }),
    );
    const merchLoginJson = (await merchLoginRes.json()) as {
      data: {
        user: { id: string; email: string } | null;
        session: { access_token: string } | null;
      };
      error: { message: string } | null;
    };
    expect(merchLoginJson.error).toBeNull();
    expect(merchLoginJson.data.user?.id).toBe(merchantId);
    expect(merchLoginJson.data.user?.email).toBe("yosti829@gmail.com");

    const badLogin = await mockSignInWithPassword("chalaashenafi5@gmail.com", "WrongPass!999");
    expect(badLogin.error?.message).toBe("Invalid email or password.");
  }, 20_000);

  it("persists newsletter subscriptions and prevents duplicate subscriber entries", async () => {
    const first = subscribeMockNewsletter("  Shopper@YostiStore.com ");
    expect(first).toEqual({ ok: true, alreadySubscribed: false });

    const duplicate = subscribeMockNewsletter("shopper@yostistore.com");
    expect(duplicate).toEqual({ ok: true, alreadySubscribed: true });

    expect(getMockDb().newsletter_subscribers).toHaveLength(1);
    expect(getMockDb().newsletter_subscribers[0]?.email).toBe("shopper@yostistore.com");
  });

  it("persists bcrypt password hashes and sessions across database restarts without overwriting passwords", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "yosti-auth-persist-"));
    const dbPath = path.join(tmpDir, "yosti-test.db");

    try {
      process.env.AUTH_DB_PATH = dbPath;
      resetMockDbForTest();

      const chosenPassword = "Customer!Persist99";
      const created = await mockCreateUser({
        email: "persist-shopper@example.com",
        password: chosenPassword,
        displayName: "Persistent Shopper",
        role: "customer",
      });
      expect(created.error).toBeNull();
      const userId = created.data.user!.id;

      const storedAfterSignup = dbFindUserByEmail("persist-shopper@example.com");
      expect(storedAfterSignup?.password_hash).toBeTruthy();
      expect(storedAfterSignup?.password_hash).toMatch(/^\$2[aby]\$12\$/);
      expect(storedAfterSignup?.password_hash).not.toContain(chosenPassword);
      const originalHash = storedAfterSignup!.password_hash;

      // Duplicate signup must never overwrite existing password hash
      const dupSignup = await mockCreateUser({
        email: "PERSIST-SHOPPER@example.com",
        password: "Different!Password1",
        displayName: "Attacker",
        role: "customer",
      });
      expect(dupSignup.error?.message).toContain("already registered");
      expect(dbFindUserByEmail("persist-shopper@example.com")?.password_hash).toBe(originalHash);

      // Login via HTTP endpoint sets HttpOnly session cookie
      const loginRes = await handleMockSupabaseRequest(
        new Request("http://127.0.0.1:3000/__mock_supabase", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            op: "auth.signInWithPassword",
            email: "persist-shopper@example.com",
            password: chosenPassword,
          }),
        }),
      );
      const loginJson = (await loginRes.json()) as {
        data: { session: { access_token: string } | null };
        error: { message: string } | null;
      };
      expect(loginJson.error).toBeNull();
      expect(loginJson.data.session?.access_token).toBeTruthy();
      const cookiePair = (loginRes.headers.get("set-cookie") ?? "").split(";")[0]!;

      // Wrong password rejected cleanly and leaves hash intact
      const badRes = await handleMockSupabaseRequest(
        new Request("http://127.0.0.1:3000/__mock_supabase", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            op: "auth.signInWithPassword",
            email: "persist-shopper@example.com",
            password: "WrongPassword!1",
          }),
        }),
      );
      const badJson = (await badRes.json()) as { error: { message: string } | null };
      expect(badJson.error?.message).toBe("Invalid email or password.");
      expect(dbFindUserByEmail("persist-shopper@example.com")?.password_hash).toBe(originalHash);

      // Simulate full backend restart (clear in-memory cache & close SQLite handle)
      resetMockDbForTest();
      getMockDb();

      expect(dbFindUserByEmail("persist-shopper@example.com")?.password_hash).toBe(originalHash);

      // Existing cookie session still valid after backend restart (page refresh)
      const refreshRes = await handleMockSupabaseRequest(
        new Request("http://127.0.0.1:3000/__mock_supabase", {
          method: "POST",
          headers: { "content-type": "application/json", cookie: cookiePair },
          body: JSON.stringify({ op: "auth.getUser" }),
        }),
      );
      const refreshJson = (await refreshRes.json()) as {
        data: { user: { id: string; email: string } | null };
      };
      expect(refreshJson.data.user?.id).toBe(userId);

      // Log out, restart backend again, and log back in with exact original password
      await handleMockSupabaseRequest(
        new Request("http://127.0.0.1:3000/__mock_supabase", {
          method: "POST",
          headers: { "content-type": "application/json", cookie: cookiePair },
          body: JSON.stringify({ op: "auth.signOut" }),
        }),
      );
      resetMockDbForTest();
      const postRestartLogin = await mockSignInWithPassword(
        "persist-shopper@example.com",
        chosenPassword,
      );
      expect(postRestartLogin.error).toBeNull();
      expect(postRestartLogin.data.user?.id).toBe(userId);
      expect(dbFindUserByEmail("persist-shopper@example.com")?.password_hash).toBe(originalHash);

      // Explicit password change updates hash only on request and persists across restarts
      const changedPassword = "Updated!Password77";
      const token = postRestartLogin.data.session!.access_token;
      const updateRes = await handleMockSupabaseRequest(
        new Request("http://127.0.0.1:3000/__mock_supabase", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            op: "auth.updateUser",
            current_password: chosenPassword,
            password: changedPassword,
          }),
        }),
      );
      const updateJson = (await updateRes.json()) as { error: { message: string } | null };
      expect(updateJson.error).toBeNull();

      resetMockDbForTest();
      expect(
        (await mockSignInWithPassword("persist-shopper@example.com", chosenPassword)).error
          ?.message,
      ).toBe("Invalid email or password.");
      expect(
        (await mockSignInWithPassword("persist-shopper@example.com", changedPassword)).error,
      ).toBeNull();

      // Forgot password reset link updates hash only upon completing recovery
      const { rawToken } = createPasswordResetTokenForEmail("persist-shopper@example.com");
      expect(rawToken).toBeTruthy();
      const verified = verifyPasswordResetToken(rawToken!);
      expect(verified.error).toBeNull();
      // One-time reset token cannot be reused
      expect(verifyPasswordResetToken(rawToken!).error).not.toBeNull();

      const resetPassword = "Recovered!Pass88";
      const resetRes = await handleMockSupabaseRequest(
        new Request("http://127.0.0.1:3000/__mock_supabase", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${verified.data.session!.access_token}`,
          },
          body: JSON.stringify({ op: "auth.updateUser", password: resetPassword }),
        }),
      );
      expect(((await resetRes.json()) as { error: unknown }).error).toBeNull();

      resetMockDbForTest();
      expect(
        (await mockSignInWithPassword("persist-shopper@example.com", changedPassword)).error
          ?.message,
      ).toBe("Invalid email or password.");
      expect(
        (await mockSignInWithPassword("persist-shopper@example.com", resetPassword)).error,
      ).toBeNull();
    } finally {
      delete process.env.AUTH_DB_PATH;
      resetMockDbForTest();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }, 20_000);

  it("preserves and verifies pre-existing legacy scrypt hashes without resetting passwords", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "yosti-legacy-scrypt-"));
    const dbPath = path.join(tmpDir, "legacy.db");

    try {
      process.env.AUTH_DB_PATH = dbPath;
      resetMockDbForTest();
      getMockDb();

      // Simulate an existing legacy scrypt hash stored directly in the DB
      const salt = "legacyfixedsalt1234";
      const derived = (await scryptAsync("LegacyAdmin!123", salt, 64)) as Buffer;
      const legacyHash = `scrypt:${salt}:${derived.toString("hex")}`;

      const { getAuthDb } = await import("@/integrations/supabase/authDb.server");
      getAuthDb()
        .prepare("UPDATE users SET password_hash = ? WHERE email = ?")
        .run(legacyHash, "chalaashenafi5@gmail.com");

      resetMockDbForTest();
      const loginOk = await mockSignInWithPassword("chalaashenafi5@gmail.com", "LegacyAdmin!123");
      expect(loginOk.error).toBeNull();
      expect(loginOk.data.user?.email).toBe("chalaashenafi5@gmail.com");
      // Existing hash is never overwritten on login or restart
      expect(dbFindUserByEmail("chalaashenafi5@gmail.com")?.password_hash).toBe(legacyHash);
    } finally {
      delete process.env.AUTH_DB_PATH;
      resetMockDbForTest();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

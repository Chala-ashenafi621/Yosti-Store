import { sql } from "drizzle-orm";
import { createPool, db, isCloudSqlConfigured } from "@/db/index.ts";
import { ensurePgSeeded } from "@/db/pgStore.server.ts";
import {
  conversationParticipants,
  conversations,
  messages,
  notifications,
  orderEvents,
  orderItems,
  orders,
  productReviews,
  products,
  profiles,
  userRoles,
  users,
} from "@/db/schema.ts";

try {
  process.loadEnvFile?.();
} catch {
  // Ignore when .env does not exist.
}

const DEMO_CUSTOMER_1_ID = "00000000-0000-4000-8000-00000000d001";
const DEMO_CUSTOMER_2_ID = "00000000-0000-4000-8000-00000000d002";
const ADMIN_USER_ID = "00000000-0000-4000-8000-000000000001";
const MERCHANT_USER_ID = "00000000-0000-4000-8000-000000000002";

async function main() {
  if (!isCloudSqlConfigured()) {
    console.error(
      "PostgreSQL environment variables are not configured. Copy .env.example to .env and set SQL_HOST, SQL_USER, SQL_PASSWORD, and SQL_DB_NAME.",
    );
    process.exit(1);
  }

  const pool = createPool();
  try {
    const check = await pool.query<{ exists: boolean }>(
      `SELECT EXISTS (
        SELECT 1 FROM information_schema.tables
        WHERE table_schema = 'public' AND table_name = 'users'
      ) AS exists`,
    );
    if (!check.rows[0]?.exists) {
      console.error('Database tables do not exist yet. Run "npm run db:migrate" first.');
      process.exit(1);
    }

    // 1. Run built-in idempotent base seed (categories, merchants/stores, 100 products, app_settings)
    await ensurePgSeeded();

    // 2. Seed safe fictional local development activity (idempotent, zero real PII, zero hardcoded passwords)
    const now = "2026-01-15T10:00:00.000Z";
    const later = "2026-01-15T11:30:00.000Z";

    await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(72839105)`);

      // Fictional local demo customers (passwordHash is null so no hardcoded credentials exist;
      // register your own test accounts via /register or create admin via `npm run db:create-admin`).
      const demoCustomers = [
        {
          id: DEMO_CUSTOMER_1_ID,
          email: "demo.customer1@example.test",
          displayName: "Dawit Mekonnen (Demo)",
        },
        {
          id: DEMO_CUSTOMER_2_ID,
          email: "demo.customer2@example.test",
          displayName: "Tigist Haile (Demo)",
        },
      ];

      for (const c of demoCustomers) {
        await tx
          .insert(users)
          .values({
            id: c.id,
            email: c.email,
            passwordHash: null,
            displayName: c.displayName,
            emailVerified: true,
            createdAt: now,
          })
          .onConflictDoNothing();

        await tx
          .insert(profiles)
          .values({
            id: c.id,
            displayName: c.displayName,
            email: c.email,
            createdAt: now,
            preferences: {},
            preferredLanguage: "en",
          })
          .onConflictDoNothing();

        await tx
          .insert(userRoles)
          .values({
            id: `role-${c.id}`,
            userId: c.id,
            role: "customer",
          })
          .onConflictDoNothing();
      }

      // Pending product so Admin product approval queue has a ready-to-test sample
      const firstProducts = await tx
        .select({
          id: products.id,
          name: products.name,
          image: products.image,
          price: products.price,
          merchantId: products.merchantId,
        })
        .from(products)
        .limit(2);

      const sampleProd = firstProducts[0];
      await tx
        .insert(products)
        .values({
          id: "prod-demo-pending-1",
          name: "Smart Desk Lamp USB-C (Pending Demo)",
          description:
            "Sample pending product seeded for testing the Admin Product Approval queue in local development.",
          price: 2450,
          originalPrice: 2900,
          category: "electronics",
          image: sampleProd?.image ?? "/images/gaming-1.jpg",
          images: [sampleProd?.image ?? "/images/gaming-1.jpg"],
          rating: 0,
          reviewCount: 0,
          stock: 15,
          sku: "DEMO-PENDING-001",
          merchantId: "m-addis-tech",
          featured: false,
          tags: ["demo", "lighting"],
          createdAt: now,
          status: "active",
          approvalStatus: "pending",
          submittedAt: now,
          source: "merchant",
        })
        .onConflictDoNothing();

      if (sampleProd) {
        // Sample Orders
        await tx
          .insert(orders)
          .values({
            id: "ORD-DEMO-1001",
            userId: DEMO_CUSTOMER_1_ID,
            customer: {
              name: "Dawit Mekonnen (Demo)",
              email: "demo.customer1@example.test",
              phone: "+251 900 000 101",
              address: "Sample Street 10, Bole",
              city: "Addis Ababa",
              notes: "Demo delivered order",
            },
            subtotal: sampleProd.price,
            shipping: 0,
            total: sampleProd.price,
            status: "delivered",
            createdAt: now,
            updatedAt: later,
          })
          .onConflictDoNothing();

        await tx
          .insert(orderItems)
          .values({
            id: "oi-demo-1001-1",
            orderId: "ORD-DEMO-1001",
            productId: sampleProd.id,
            name: sampleProd.name,
            image: sampleProd.image,
            price: sampleProd.price,
            quantity: 1,
            merchantId: sampleProd.merchantId,
            merchantName: "Addis Tech Hub",
            status: "delivered",
            updatedAt: later,
          })
          .onConflictDoNothing();

        await tx
          .insert(orderEvents)
          .values({
            id: "oe-demo-1001-1",
            orderId: "ORD-DEMO-1001",
            orderItemId: "oi-demo-1001-1",
            status: "delivered",
            changedBy: ADMIN_USER_ID,
            createdAt: later,
          })
          .onConflictDoNothing();

        await tx
          .insert(orders)
          .values({
            id: "ORD-DEMO-1002",
            userId: DEMO_CUSTOMER_2_ID,
            customer: {
              name: "Tigist Haile (Demo)",
              email: "demo.customer2@example.test",
              phone: "+251 900 000 102",
              address: "Sample Avenue 24, Kazanchis",
              city: "Addis Ababa",
              notes: "Demo processing order for complaint testing",
            },
            subtotal: sampleProd.price,
            shipping: 150,
            total: sampleProd.price + 150,
            status: "processing",
            createdAt: now,
            updatedAt: now,
          })
          .onConflictDoNothing();

        await tx
          .insert(orderItems)
          .values({
            id: "oi-demo-1002-1",
            orderId: "ORD-DEMO-1002",
            productId: sampleProd.id,
            name: sampleProd.name,
            image: sampleProd.image,
            price: sampleProd.price,
            quantity: 1,
            merchantId: sampleProd.merchantId,
            merchantName: "Addis Tech Hub",
            status: "processing",
            updatedAt: now,
          })
          .onConflictDoNothing();

        // Sample Reviews
        await tx
          .insert(productReviews)
          .values({
            id: "rev-demo-1",
            productId: sampleProd.id,
            orderItemId: "oi-demo-1001-1",
            userId: DEMO_CUSTOMER_1_ID,
            authorName: "Dawit Mekonnen (Demo)",
            rating: 5,
            comment: "Great build quality and fast delivery in Addis Ababa.",
            isHidden: false,
            createdAt: later,
          })
          .onConflictDoNothing();

        // Sample Conversations (Inquiry, Customer Complaint, Merchant-Admin)
        await tx
          .insert(conversations)
          .values([
            {
              id: "conv-demo-inquiry-1",
              type: "product_inquiry",
              merchantId: sampleProd.merchantId,
              customerUserId: DEMO_CUSTOMER_1_ID,
              productId: sampleProd.id,
              title: sampleProd.name,
              lastMessageAt: now,
              lastMessagePreview: "Does this item include a local warranty?",
              createdAt: now,
              updatedAt: now,
            },
            {
              id: "conv-demo-complaint-1",
              type: "customer_complaint",
              merchantId: sampleProd.merchantId,
              customerUserId: DEMO_CUSTOMER_2_ID,
              productId: sampleProd.id,
              orderId: "ORD-DEMO-1002",
              title: "Order #ORD-DEMO-1002 delivery inquiry",
              lastMessageAt: later,
              lastMessagePreview: "Hello Admin, can you check the dispatch status of ORD-DEMO-1002?",
              createdAt: now,
              updatedAt: later,
            },
            {
              id: "conv-demo-merchant-admin-1",
              type: "merchant_admin",
              merchantId: "m-yosti-store",
              title: "Yosti Store — Merchant Support",
              lastMessageAt: now,
              lastMessagePreview: "Welcome to Yosti Store! Let us know if you need onboarding help.",
              createdAt: now,
              updatedAt: now,
            },
          ])
          .onConflictDoNothing();

        await tx
          .insert(conversationParticipants)
          .values([
            {
              conversationId: "conv-demo-inquiry-1",
              userId: DEMO_CUSTOMER_1_ID,
              roleInThread: "customer",
              lastReadAt: now,
              joinedAt: now,
            },
            {
              conversationId: "conv-demo-complaint-1",
              userId: DEMO_CUSTOMER_2_ID,
              roleInThread: "customer",
              lastReadAt: later,
              joinedAt: now,
            },
            {
              conversationId: "conv-demo-complaint-1",
              userId: ADMIN_USER_ID,
              roleInThread: "admin",
              lastReadAt: null,
              joinedAt: now,
            },
            {
              conversationId: "conv-demo-merchant-admin-1",
              userId: MERCHANT_USER_ID,
              roleInThread: "merchant",
              lastReadAt: now,
              joinedAt: now,
            },
            {
              conversationId: "conv-demo-merchant-admin-1",
              userId: ADMIN_USER_ID,
              roleInThread: "admin",
              lastReadAt: now,
              joinedAt: now,
            },
          ])
          .onConflictDoNothing();

        await tx
          .insert(messages)
          .values([
            {
              id: "msg-demo-1",
              conversationId: "conv-demo-inquiry-1",
              senderUserId: DEMO_CUSTOMER_1_ID,
              senderRole: "customer",
              senderName: "Dawit Mekonnen (Demo)",
              body: "Does this item include a local warranty?",
              createdAt: now,
              updatedAt: now,
            },
            {
              id: "msg-demo-2",
              conversationId: "conv-demo-complaint-1",
              senderUserId: DEMO_CUSTOMER_2_ID,
              senderRole: "customer",
              senderName: "Tigist Haile (Demo)",
              body: "Hello Admin, can you check the dispatch status of ORD-DEMO-1002?",
              createdAt: later,
              updatedAt: later,
            },
            {
              id: "msg-demo-3",
              conversationId: "conv-demo-merchant-admin-1",
              senderUserId: ADMIN_USER_ID,
              senderRole: "admin",
              senderName: "Chala Ashenafi",
              body: "Welcome to Yosti Store! Let us know if you need onboarding help.",
              createdAt: now,
              updatedAt: now,
            },
          ])
          .onConflictDoNothing();

        await tx
          .insert(notifications)
          .values([
            {
              id: "notif-demo-admin-pending-prod",
              userId: ADMIN_USER_ID,
              type: "product_submitted",
              title: "New product awaiting approval",
              body: "Addis Tech Hub submitted Smart Desk Lamp USB-C (Pending Demo) for review.",
              link: "/admin/products",
              metadata: { productId: "prod-demo-pending-1" },
              dedupeKey: "demo-seed-pending-prod",
              isRead: false,
              isDismissed: false,
              createdAt: now,
            },
            {
              id: "notif-demo-cust-order-1",
              userId: DEMO_CUSTOMER_1_ID,
              type: "order_status",
              title: "Order ORD-DEMO-1001 delivered",
              body: "Your demo order ORD-DEMO-1001 has been marked as delivered.",
              link: "/orders/ORD-DEMO-1001",
              metadata: { orderId: "ORD-DEMO-1001" },
              dedupeKey: "demo-seed-order-delivered",
              isRead: false,
              isDismissed: false,
              createdAt: later,
            },
          ])
          .onConflictDoNothing();
      }
    });

    console.log("Development seed completed cleanly (categories, merchants, 100+ products, demo orders, reviews, conversations, notifications).");
    console.log('Next step: if you have not set an admin password yet, run "npm run db:create-admin" or use /forgot-password.');
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error("Seed failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});

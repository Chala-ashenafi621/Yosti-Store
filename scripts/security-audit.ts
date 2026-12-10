// Backend permission audit: creates throwaway test accounts, tries allowed and forbidden actions
// against the live database as each role, prints PASS/FAIL, then deletes everything it created.
// Run in the Lovable sandbox (needs SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, INITIAL_*_PASSWORD):
//   bun scripts/security-audit.ts
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
const URL_ = process.env.SUPABASE_URL!,
  SR = process.env.SUPABASE_SERVICE_ROLE_KEY!;
const PUB = "sb_publishable_3N20NSbadOj02UcdirrbRw_QBYdgq7U";
const admin = createClient(URL_, SR, { auth: { persistSession: false } });
const results: [string, string, string][] = [];
const rec = (area: string, name: string, pass: boolean, note = "") => {
  results.push([pass ? "PASS" : "FAIL", area, name + (note ? ` — ${note}` : "")]);
};
const tag = Date.now().toString(36);
const pw = "Audit" + tag + "9Z";
async function client(email: string, password = pw) {
  const c = createClient(URL_, PUB, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await c.auth.signInWithPassword({ email, password });
  if (error) throw new Error(email + ": " + error.message);
  return c;
}
async function mkUser(label: string, role: string) {
  const email = `audit-${label}-${tag}@storeifly-audit.test`;
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password: pw,
    email_confirm: true,
    user_metadata: { display_name: "Audit " + label, role },
  });
  if (error) throw error;
  return { id: data.user!.id, email, mid: "m-" + data.user!.id.replaceAll("-", "") };
}
const denied = (r: { error: unknown; data?: unknown }) =>
  !!r.error || (Array.isArray(r.data) && r.data.length === 0);
const created: string[] = [];
try {
  const fakeAdmin = await mkUser("fakeadmin", "admin");
  created.push(fakeAdmin.id);
  const { data: fr } = await admin.from("user_roles").select("role").eq("user_id", fakeAdmin.id);
  rec(
    "Admin",
    "Signing up with role=admin gives a customer account",
    JSON.stringify(fr) === '[{"role":"customer"}]',
    JSON.stringify(fr),
  );

  const cust = await mkUser("cust", "customer");
  created.push(cust.id);
  const cust2 = await mkUser("cust2", "customer");
  created.push(cust2.id);
  const pend = await mkUser("pending", "merchant");
  created.push(pend.id);
  const rej = await mkUser("reject", "merchant");
  created.push(rej.id);
  const b = await mkUser("merchb", "merchant");
  created.push(b.id);
  const { data: pm } = await admin
    .from("merchants")
    .select("review_status, approved, status")
    .eq("id", pend.id ? pend.mid : "");
  rec(
    "Merchant",
    "New merchant saved as Pending (not approved, suspended)",
    pm?.[0]?.review_status === "pending" &&
      pm[0].approved === false &&
      pm[0].status === "suspended",
    JSON.stringify(pm),
  );

  const A = await client("chalaashenafi5@gmail.com", process.env.INITIAL_ADMIN_PASSWORD!);
  const Y = await client("yosti829@gmail.com", process.env.INITIAL_MERCHANT_PASSWORD!);
  const C = await client(cust.email),
    C2 = await client(cust2.email),
    P = await client(pend.email),
    R = await client(rej.email),
    B = await client(b.email);
  const { data: ymid } = await Y.from("merchants")
    .select("id")
    .eq("owner_user_id", (await Y.auth.getUser()).data.user!.id)
    .single();

  // --- review flow via RPC (same call the server action makes)
  for (const [who, c] of [
    ["customer", C],
    ["pending merchant", P],
    ["approved merchant", Y],
  ] as const) {
    const r = await c.rpc("admin_review_merchant", {
      _merchant_id: pend.mid,
      _decision: "approved",
    });
    rec("Admin", `${who} cannot approve merchants`, !!r.error, r.error?.message);
    const r2 = await c.rpc("admin_review_merchant", { _merchant_id: b.mid, _decision: "rejected" });
    rec("Admin", `${who} cannot reject merchants`, !!r2.error, r2.error?.message);
    const r3 = await c
      .from("merchants")
      .update({ status: "suspended" })
      .eq("id", ymid!.id)
      .select("id");
    rec(
      "Admin",
      `${who} cannot suspend merchants`,
      denied(r3),
      r3.error?.message ?? `rows=${r3.data?.length}`,
    );
  }
  const ap1 = await A.rpc("admin_review_merchant", { _merchant_id: b.mid, _decision: "approved" });
  const ap2 = await A.rpc("admin_review_merchant", { _merchant_id: b.mid, _decision: "approved" });
  const { data: bm } = await admin
    .from("merchants")
    .select("review_status, approved, status")
    .eq("id", b.mid)
    .single();
  rec(
    "Review",
    "Admin approval sets Approved + active",
    !ap1.error && !!ap1.data && bm?.review_status === "approved" && bm.status === "active",
    JSON.stringify(bm),
  );
  rec(
    "Review",
    "Repeating approval changes nothing (no second notification)",
    !ap2.error && ap2.data === null,
  );
  const rj1 = await A.rpc("admin_review_merchant", {
    _merchant_id: rej.mid,
    _decision: "rejected",
  });
  const rj2 = await A.rpc("admin_review_merchant", {
    _merchant_id: rej.mid,
    _decision: "rejected",
  });
  const { data: rm } = await admin
    .from("merchants")
    .select("review_status, approved")
    .eq("id", rej.mid)
    .single();
  rec(
    "Review",
    "Admin rejection sets Rejected",
    !rj1.error && rm?.review_status === "rejected" && rm.approved === false,
    JSON.stringify(rm),
  );
  rec(
    "Review",
    "Repeating rejection changes nothing (no second notification)",
    !rj2.error && rj2.data === null,
  );
  const { count: nCount } = await admin
    .from("merchant_notifications")
    .select("id", { count: "exact", head: true })
    .in("merchant_id", [b.mid, rej.mid]);
  rec("Review", "Exactly one notification per decision", nCount === 2, `rows=${nCount}`);
  const nr = await C.from("merchant_notifications").select("id");
  rec("Review", "Non-admins cannot read the email log", denied(nr));

  // --- roles
  for (const [who, c, uid] of [
    ["customer", C, cust.id],
    ["merchant", Y, null],
  ] as const) {
    const me = uid ?? (await c.auth.getUser()).data.user!.id;
    const r1 = await c.from("user_roles").insert({ user_id: me, role: "admin" });
    const r2 = await c.from("user_roles").update({ role: "admin" }).eq("user_id", me).select("id");
    const r3 = await c.rpc("manage_user_role", { target_user: me, new_role: "admin" });
    rec(
      "Roles",
      `${who} cannot make themselves admin`,
      !!r1.error && denied(r2) && !!r3.error,
      [r1.error?.message, r3.error?.message].join(" / "),
    );
  }
  for (const [who, c, mid] of [
    ["pending merchant", P, pend.mid],
    ["rejected merchant", R, rej.mid],
  ] as const) {
    const r = await c
      .from("merchants")
      .update({ approved: true, review_status: "approved", status: "active" })
      .eq("id", mid)
      .select("id");
    rec(
      "Merchant",
      `${who} cannot mark themselves Approved`,
      denied(r),
      r.error?.message ?? `rows=${r.data?.length}`,
    );
    const s = await c
      .from("stores")
      .update({ status: "active", is_main: true })
      .eq("merchant_id", mid)
      .select("merchant_id");
    rec(
      "Merchant",
      `${who} cannot activate their store`,
      denied(s),
      s.error?.message ?? `rows=${s.data?.length}`,
    );
  }

  // --- sign-up settings
  for (const [who, c] of [
    ["customer", C],
    ["merchant", Y],
  ] as const) {
    const r = await c
      .from("app_settings")
      .update({ require_email_confirmation: true })
      .eq("id", true)
      .select("id");
    rec(
      "Settings",
      `${who} cannot change the email-confirmation setting`,
      denied(r),
      r.error?.message ?? `rows=${r.data?.length}`,
    );
  }
  const as = await A.from("app_settings").select("require_email_confirmation");
  rec("Settings", "Admin can read the email-confirmation setting", as.data?.length === 1);

  // --- products
  const prod = (mid: string, sku: string) => ({
    name: "Audit item " + sku,
    description: "Audit test product",
    price: 100,
    category: "books",
    image: "/images/books-1.jpg",
    sku,
    merchant_id: mid,
    stock: 5,
  });
  // suspended merchant: approve then suspend another test merchant
  const susp = await mkUser("susp", "merchant");
  created.push(susp.id);
  await A.rpc("admin_review_merchant", { _merchant_id: susp.mid, _decision: "approved" });
  await A.from("merchants").update({ status: "suspended" }).eq("id", susp.mid);
  await A.from("stores").update({ status: "suspended" }).eq("merchant_id", susp.mid);
  const S = await client(susp.email);
  for (const [who, c, mid] of [
    ["Pending", P, pend.mid],
    ["Rejected", R, rej.mid],
    ["Suspended", S, susp.mid],
  ] as const) {
    const r = await c
      .from("products")
      .insert(prod(mid, "AUD-" + who + tag))
      .select("id");
    rec("Merchant", `${who} merchant cannot add products`, !!r.error, r.error?.message);
  }
  const bp = await B.from("products")
    .insert(prod(b.mid, "AUD-B-" + tag))
    .select("id")
    .single();
  rec(
    "Merchant",
    "Approved merchant can add a product to its own store",
    !bp.error,
    bp.error?.message,
  );
  const steal = await B.from("products")
    .insert(prod(ymid!.id, "AUD-STEAL-" + tag))
    .select("id");
  rec(
    "Merchant",
    "Merchant cannot add products under another merchant",
    !!steal.error,
    steal.error?.message,
  );
  const { data: yProd } = await admin
    .from("products")
    .select("id, price")
    .eq("merchant_id", ymid!.id)
    .limit(1)
    .single();
  const e1 = await B.from("products").update({ price: 1 }).eq("id", yProd!.id).select("id");
  const e2 = await B.from("products").delete().eq("id", yProd!.id).select("id");
  rec(
    "Merchant",
    "Merchant cannot edit another merchant's products",
    denied(e1),
    e1.error?.message ?? `rows=${e1.data?.length}`,
  );
  rec(
    "Merchant",
    "Merchant cannot delete another merchant's products",
    denied(e2),
    e2.error?.message ?? `rows=${e2.data?.length}`,
  );
  const own = await B.from("products").update({ price: 120 }).eq("id", bp.data!.id).select("id");
  rec("Merchant", "Merchant can edit its own product", !own.error && own.data?.length === 1);
  const mv = await B.from("products")
    .update({ merchant_id: ymid!.id })
    .eq("id", bp.data!.id)
    .select("id");
  rec("Merchant", "Merchant cannot move a product to another owner", denied(mv), mv.error?.message);
  const adminEdit = await A.from("products")
    .update({ stock: 6 })
    .eq("id", bp.data!.id)
    .select("id");
  rec(
    "Admin",
    "Admin can edit any merchant's product",
    !adminEdit.error && adminEdit.data?.length === 1,
  );

  // --- customer product/order restrictions
  const ci = await C.from("products")
    .insert(prod(ymid!.id, "AUD-C-" + tag))
    .select("id");
  const cu = await C.from("products").update({ price: 1 }).eq("id", yProd!.id).select("id");
  rec(
    "Customer",
    "Customer cannot add or modify products",
    !!ci.error && denied(cu),
    ci.error?.message,
  );
  const order = await C.rpc("place_order", {
    _items: [{ productId: bp.data!.id, quantity: 1 }],
    _customer: {
      name: "Audit Cust",
      email: cust.email.replace(".test", ".com"),
      address: "Bole Road 12",
      city: "Addis Ababa",
      phone: "+251911000000",
      notes: "",
    },
  });
  rec("Orders", "Customer can place an order", !order.error, order.error?.message);
  const { data: item } = await admin
    .from("order_items")
    .select("id")
    .eq("order_id", order.data!)
    .single();
  const y1 = await Y.rpc("set_order_item_status", { _item_id: item!.id, _status: "approved" });
  rec(
    "Merchant",
    "Merchant cannot approve another merchant's order items",
    !!y1.error,
    y1.error?.message,
  );
  const c1 = await C.rpc("set_order_item_status", { _item_id: item!.id, _status: "approved" });
  const c2 = await C.rpc("admin_set_order_status", { _order_id: order.data!, _status: "shipped" });
  const c3 = await C.from("orders")
    .update({ status: "delivered" })
    .eq("id", order.data!)
    .select("id");
  rec(
    "Customer",
    "Customer cannot approve or change order status",
    !!c1.error && !!c2.error && denied(c3),
  );
  const b1 = await B.rpc("set_order_item_status", { _item_id: item!.id, _status: "approved" });
  rec("Merchant", "Merchant can approve its own order items", !b1.error, b1.error?.message);
  const o2 = await C2.from("orders").select("id").eq("id", order.data!);
  const p2 = await C2.from("profiles").select("id").eq("id", cust.id);
  const yo = await Y.from("orders").select("id").eq("id", order.data!);
  rec(
    "Customer",
    "Customer cannot view another customer's orders or profile",
    denied(o2) && denied(p2),
  );
  rec("Merchant", "Merchant cannot view orders without its items", denied(yo));
  const ao = await A.from("orders").select("id").eq("id", order.data!);
  rec("Admin", "Admin can view all orders", ao.data?.length === 1);

  // --- anonymous
  const anon = createClient(URL_, PUB, { auth: { persistSession: false } });
  for (const t of [
    "profiles",
    "orders",
    "order_items",
    "user_roles",
    "wishlists",
    "merchant_notifications",
    "order_events",
    "app_settings",
  ] as const) {
    const r = await anon.from(t).select("*").limit(1);
    rec(
      "Database",
      `Signed-out visitors cannot read ${t}`,
      denied(r),
      r.error?.message ?? `rows=${r.data?.length}`,
    );
  }
  const am = await anon.from("merchants").select("email").limit(1);
  rec(
    "Database",
    "Signed-out visitors cannot read merchant owner emails",
    denied(am),
    `rows=${am.data?.length}`,
  );
  // --- storage
  const up = await C.storage
    .from("product-images")
    .upload(`${cust.id}/x.txt`, new Blob(["x"]), { contentType: "text/plain" });
  rec("Storage", "Customers cannot upload product images", !!up.error, up.error?.message);
  const up2 = await B.storage.from("product-images").upload(`${ymid!.id}/x.txt`, new Blob(["x"]));
  rec(
    "Storage",
    "Merchants cannot upload into another user's folder",
    !!up2.error,
    up2.error?.message,
  );
} catch (e) {
  console.error("SCRIPT ERROR", e);
} finally {
  // cleanup test data
  const mids = created.map((id) => "m-" + id.replaceAll("-", ""));
  const { data: ois } = await admin
    .from("order_items")
    .select("order_id, product_id, quantity, status")
    .in("merchant_id", mids);
  const orderIds = [...new Set((ois ?? []).map((o) => o.order_id))];
  if (orderIds.length) {
    await admin.from("order_events").delete().in("order_id", orderIds);
    await admin.from("order_items").delete().in("order_id", orderIds);
    await admin.from("orders").delete().in("id", orderIds);
  }
  await admin.from("products").delete().in("merchant_id", mids);
  await admin.from("merchant_notifications").delete().in("merchant_id", mids);
  await admin.from("stores").delete().in("merchant_id", mids);
  await admin.from("merchants").delete().in("id", mids);
  for (const id of created) await admin.auth.admin.deleteUser(id);
  for (const r of results) console.log(r.join(" | "));
}

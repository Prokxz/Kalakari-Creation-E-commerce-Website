// Unit tests for the Supabase store against a fake fetch: request shapes, mapping and error handling.
const test = require("node:test");
const assert = require("node:assert/strict");
const { createSupabaseStore, toProduct, toProductRow } = require("../api/_lib/store-supabase");
const { productInput } = require("../api/_lib/validation");

const URL = "https://example.supabase.co";
const PRODUCT_ID = "11111111-1111-4111-8111-111111111111";
const ORDER_ID = "22222222-2222-4222-8222-222222222222";
const USER_ID = "33333333-3333-4333-8333-333333333333";

function fakeFetch(routes) {
  const calls = [];
  const impl = async (url, options) => {
    calls.push({ url, ...options, body: options.body && JSON.parse(options.body) });
    const path = url.replace(URL, "");
    const route = routes.find(([method, prefix]) => method === options.method && path.startsWith(prefix));
    if (!route) throw new Error(`Unexpected request ${options.method} ${path}`);
    const [status, body] = typeof route[2] === "function" ? route[2](path, options) : route.slice(2);
    return { ok: status < 400, status, text: async () => (body === undefined ? "" : JSON.stringify(body)) };
  };
  return { impl, calls };
}

const productRow = { id: PRODUCT_ID, slug: "bloom", name: "Bloom", category_id: "c1", categories: { name: "Preserved flowers" }, description: null, price: "1500.00", discount_price: "1200.00", stock: 3, colours: ["Rose"], sizes: [], sku: null, image_url: null, is_active: true, is_featured: false, customizable: true, made_to_order: false, created_at: "2026-12-07T00:00:00Z", updated_at: "2026-12-07T00:00:00Z" };

test("maps sale prices between the API and the database", () => {
  const product = toProduct(productRow);
  assert.equal(product.price, 1200);
  assert.equal(product.comparePrice, 1500);
  assert.equal(product.category, "Preserved flowers");
  const row = toProductRow(productInput({ name: "Bloom", category: "x", price: 1200, comparePrice: 1500, stock: 3 }), "c1");
  assert.equal(row.price, 1500);
  assert.equal(row.discount_price, 1200);
  const plain = toProductRow(productInput({ name: "Bloom", category: "x", price: 900, stock: 1 }), "c1");
  assert.equal(plain.price, 900);
  assert.equal(plain.discount_price, null);
});

test("refuses to start without Supabase configuration", () => {
  assert.throws(() => createSupabaseStore({ url: "", serviceKey: "" }), /not configured/);
});

test("logs in through Supabase Auth with the anon key and reads the admin role", async () => {
  const { impl, calls } = fakeFetch([
    ["POST", "/auth/v1/token", 200, { access_token: "jwt", expires_in: 3600, user: { id: USER_ID, email: "owner@example.com", created_at: "t" } }],
    ["GET", "/rest/v1/profiles", 200, [{ id: USER_ID, user_id: "KLCU-ABC", name: "Pari", role: "admin" }]],
  ]);
  const store = createSupabaseStore({ url: URL, serviceKey: "service", anonKey: "anon", fetchImpl: impl });
  const result = await store.login("Owner@Example.com", "secret-password");
  assert.equal(result.token, "jwt");
  assert.equal(result.user.role, "admin");
  assert.equal(result.user.userId, "KLCU-ABC");
  assert.equal(calls[0].headers.apikey, "anon");
  assert.deepEqual(calls[0].body, { email: "owner@example.com", password: "secret-password" });
  assert.equal(calls[1].headers.authorization, "Bearer service");
});

test("turns failed logins into 401s", async () => {
  const { impl } = fakeFetch([["POST", "/auth/v1/token", 400, { error: "invalid_grant" }]]);
  const store = createSupabaseStore({ url: URL, serviceKey: "service", anonKey: "anon", fetchImpl: impl });
  await assert.rejects(store.login("owner@example.com", "wrong"), (caught) => caught.status === 401);
  await assert.rejects(store.login("not-an-id", "wrong"), (caught) => caught.status === 401);
});

test("places orders through the place_order function and returns the stored order", async () => {
  const { impl, calls } = fakeFetch([
    ["POST", "/rest/v1/rpc/place_order", 200, ORDER_ID],
    ["GET", "/rest/v1/orders", 200, [{ id: ORDER_ID, order_number: "KLC-20261207-0001", customers: { name: "A", phone: "8770554290", email: null }, order_items: [{ product_id: PRODUCT_ID, product_name: "Bloom", quantity: 2, price: "1200.00", subtotal: "2400.00", customization: { giftMessage: "Hi" } }], subtotal: "2400.00", delivery_charge: "100.00", total: "2500.00", payment_method: "cod", payment_status: "pending", order_status: "Pending", shipping_name: "A", shipping_phone: "8770554290", shipping_address: "x", shipping_city: "Jabalpur", shipping_state: "MP", shipping_pincode: "483225", notes: null, created_at: "t" }]],
  ]);
  const store = createSupabaseStore({ url: URL, serviceKey: "service", fetchImpl: impl });
  const order = await store.placeOrder({ customer: { name: "A", phone: "8770554290", email: null }, shipping: {}, items: [{ productId: PRODUCT_ID, quantity: 2, customization: { giftMessage: "Hi" } }], paymentMethod: "cod", notes: null });
  assert.equal(order.total, 2500);
  assert.equal(order.items[0].price, 1200);
  assert.deepEqual(calls[0].body.p_payload.items, [{ product_id: PRODUCT_ID, quantity: 2, customization: { giftMessage: "Hi" } }]);
  assert.equal(calls[0].body.p_payload.total, undefined);
});

test("maps database errors to safe HTTP errors", async () => {
  const { impl } = fakeFetch([
    ["POST", "/rest/v1/rpc/place_order", 400, { code: "P0001", message: "Only 1 of Bloom left in stock." }],
    ["GET", "/rest/v1/categories", 500, { code: "XX000", message: "internal detail" }],
  ]);
  const store = createSupabaseStore({ url: URL, serviceKey: "service", fetchImpl: impl });
  const order = { customer: {}, shipping: {}, items: [{ productId: PRODUCT_ID, quantity: 2, customization: {} }], paymentMethod: "cod" };
  await assert.rejects(store.placeOrder(order), (caught) => caught.status === 400 && /left in stock/.test(caught.message));
  await assert.rejects(store.placeOrder({ ...order, items: [{ productId: "not-a-uuid", quantity: 1 }] }), (caught) => caught.status === 400);
  const errorLog = console.error;
  console.error = () => {};
  try {
    await assert.rejects(store.listCategories(), (caught) => caught.status === 502 && !/internal detail/.test(caught.message));
  } finally {
    console.error = errorLog;
  }
});

test("customer registration is disabled in V1", async () => {
  const store = createSupabaseStore({ url: URL, serviceKey: "service", fetchImpl: async () => { throw new Error("no network"); } });
  await assert.rejects(store.register({}), (caught) => caught.status === 403);
});

test("Vercel rewrites reach the right route", async () => {
  process.env.DATA_BACKEND = "json";
  process.env.KALAKARI_DATA_FILE = require("node:path").join(require("node:os").tmpdir(), `kalakari-rewrite-${process.pid}.json`);
  const { resetStore } = require("../api/_lib/store");
  resetStore();
  const vercelEntry = require("../api/index.js");
  let status;
  let body = "";
  const response = { writeHead: (code) => { status = code; return response; }, end: (chunk = "") => { body += chunk; } };
  await vercelEntry({ method: "GET", url: "/api/index?path=health", headers: {} }, response);
  assert.equal(status, 200);
  assert.deepEqual(JSON.parse(body), { ok: true, mode: "testing" });
  await require("node:fs/promises").rm(process.env.KALAKARI_DATA_FILE, { force: true });
});

const store = (routes) => {
  const fake = fakeFetch(routes);
  return { store: createSupabaseStore({ url: URL, serviceKey: "service", anonKey: "anon", fetchImpl: fake.impl }), calls: fake.calls };
};

test("refreshes sessions with the refresh token and returns the new one", async () => {
  const { store: supabase, calls } = store([
    ["POST", "/auth/v1/token?grant_type=refresh_token", 200, { access_token: "jwt2", refresh_token: "r2", expires_in: 3600, user: { id: USER_ID, email: "o@example.com" } }],
    ["GET", "/rest/v1/profiles", 200, [{ id: USER_ID, user_id: "KLCU-A", name: "Pari", role: "admin" }]],
  ]);
  const result = await supabase.refresh("r1");
  assert.deepEqual([result.token, result.refreshToken], ["jwt2", "r2"]);
  assert.deepEqual(calls[0].body, { refresh_token: "r1" });
  assert.equal(calls[0].headers.apikey, "anon");
  await assert.rejects(supabase.refresh(""), { status: 401 });
});

test("password reset sets the new password with the token from the email link", async () => {
  const { store: supabase, calls } = store([["PUT", "/auth/v1/user", 200, {}]]);
  assert.deepEqual(await supabase.confirmReset("recovery-jwt", "new-password-1"), { ok: true });
  assert.equal(calls[0].headers.authorization, "Bearer recovery-jwt");
  assert.deepEqual(calls[0].body, { password: "new-password-1" });
  const failing = store([["PUT", "/auth/v1/user", 401, { msg: "expired" }]]);
  await assert.rejects(failing.store.confirmReset("old", "new-password-1"), { status: 400 });
});

test("order lists filter and search with safe PostgREST queries", async () => {
  const { store: supabase, calls } = store([["GET", "/rest/v1/orders", 200, []]]);
  await supabase.listOrders({ status: "Pending", paymentStatus: "paid", q: "Meera),order_status.eq.x", limit: 20, offset: 40 });
  const url = decodeURIComponent(calls[0].url);
  assert.match(url, /order_status=eq\.Pending/);
  assert.match(url, /payment_status=eq\.paid/);
  // Brackets and commas are stripped, so search text cannot add its own PostgREST conditions.
  assert.match(url, /or=\(order_number\.ilike\.\*Meera\s+order status\.eq\.x\*,shipping_name\.ilike\.[^(),]*,shipping_phone\.ilike\.[^(),]*\)&/);
  assert.match(url, /limit=20&offset=40/);
});

test("order updates go through update_order with the admin's id", async () => {
  const historyRow = { id: ORDER_ID, order_number: "KLC-1", order_items: [], order_status_history: [{ status: "Confirmed", note: "ok", changed_by: USER_ID, created_at: "2026-12-10T10:00:00Z" }, { status: "Pending", note: null, changed_by: null, created_at: "2026-12-10T09:00:00Z" }], order_status: "Confirmed", payment_status: "pending" };
  const { store: supabase, calls } = store([
    ["POST", "/rest/v1/rpc/update_order", 200, ORDER_ID],
    ["GET", "/rest/v1/orders", 200, [historyRow]],
  ]);
  const order = await supabase.updateOrder(ORDER_ID, { status: "Confirmed", paymentStatus: null, note: "ok" }, { id: USER_ID });
  assert.deepEqual(calls[0].body, { p_order_id: ORDER_ID, p_status: "Confirmed", p_payment_status: null, p_note: "ok", p_actor: USER_ID });
  assert.deepEqual(order.history.map((entry) => entry.status), ["Pending", "Confirmed"]);
  assert.equal(await supabase.updateOrder("not-a-uuid", { status: "Confirmed" }, null), null);
});

test("checkout passes its retry reference to place_order", async () => {
  const { store: supabase, calls } = store([
    ["POST", "/rest/v1/rpc/place_order", 200, ORDER_ID],
    ["GET", "/rest/v1/orders", 200, [{ id: ORDER_ID, order_items: [] }]],
  ]);
  const reference = "44444444-4444-4444-8444-444444444444";
  await supabase.placeOrder({ customer: {}, shipping: {}, items: [{ productId: PRODUCT_ID, quantity: 1, customization: {} }], paymentMethod: "cod", notes: null, clientReference: reference });
  assert.equal(calls[0].body.p_payload.client_reference, reference);
});

test("settings are saved as one upsert keyed on the setting name", async () => {
  const { store: supabase, calls } = store([
    ["POST", "/rest/v1/settings?on_conflict=key", 201, undefined],
    ["GET", "/rest/v1/settings", 200, [{ key: "delivery_charge", value: 80 }, { key: "free_delivery_threshold", value: null }, { key: "upi_id", value: "shop@okaxis" }, { key: "low_stock_threshold", value: 2 }]],
  ]);
  const saved = await supabase.updateSettings({ deliveryCharge: 80, freeDeliveryThreshold: null, upiId: "shop@okaxis", lowStockThreshold: 2 });
  assert.deepEqual(saved, { deliveryCharge: 80, freeDeliveryThreshold: null, upiId: "shop@okaxis", lowStockThreshold: 2 });
  assert.match(calls[0].headers.prefer, /resolution=merge-duplicates/);
  assert.equal(calls[0].body.length, 4);
  assert.equal(calls[0].body.find((row) => row.key === "low_stock_threshold").is_public, false);
});

test("image uploads get a signed Supabase Storage URL in the product-images bucket", async () => {
  const { store: supabase, calls } = store([["POST", "/storage/v1/object/upload/sign/product-images/", 200, { url: "/object/upload/sign/product-images/products/x.webp?token=abc" }]]);
  const upload = await supabase.createUpload({ extension: "webp" });
  assert.match(calls[0].url, /\/storage\/v1\/object\/upload\/sign\/product-images\/products\/\d{4}-\d{2}\/[0-9a-f-]{36}\.webp$/);
  assert.equal(calls[0].headers.authorization, "Bearer service");
  assert.equal(upload.uploadUrl, `${URL}/storage/v1/object/upload/sign/product-images/products/x.webp?token=abc`);
  assert.match(upload.publicUrl, new RegExp(`^${URL}/storage/v1/object/public/product-images/products/\\d{4}-\\d{2}/[0-9a-f-]{36}\\.webp$`));
});

test("image uploads with a small copy sign two paths that share a name", async () => {
  const { store: supabase, calls } = store([
    ["POST", "/storage/v1/object/upload/sign/product-images/", 200, { url: "/object/upload/sign/product-images/a?token=1" }],
    ["POST", "/storage/v1/object/upload/sign/product-images/", 200, { url: "/object/upload/sign/product-images/b?token=2" }],
  ]);
  const upload = await supabase.createUpload({ extension: "webp", thumbnail: true });
  assert.equal(calls.length, 2);
  assert.equal(upload.thumbnail.publicUrl, upload.publicUrl.replace(/\.webp$/, "-sm.webp"));
  assert.match(calls[1].url, /-sm\.webp$/);
});

test("dashboard combines the SQL figures, low stock and recent orders", async () => {
  const { store: supabase, calls } = store([
    ["GET", "/rest/v1/settings", 200, [{ key: "low_stock_threshold", value: 4 }]],
    ["POST", "/rest/v1/rpc/admin_dashboard", 200, { totalOrders: 3, revenue: "2500.00" }],
    ["GET", "/rest/v1/products", 200, [{ id: PRODUCT_ID, name: "Bloom", slug: "bloom", stock: 1, is_active: true }]],
    ["GET", "/rest/v1/orders", 200, []],
  ]);
  const result = await supabase.dashboard();
  assert.deepEqual(result.stats, { totalOrders: 3, revenue: 2500 });
  assert.equal(result.lowStockThreshold, 4);
  assert.equal(result.lowStock[0].name, "Bloom");
  assert.ok(calls.some((call) => /made_to_order=eq\.false&stock=lte\.4/.test(call.url)));
});

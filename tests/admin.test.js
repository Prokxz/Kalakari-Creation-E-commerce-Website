// Admin panel API: categories, orders, customers, dashboard, settings and image uploads (JSON testing store).
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { startServer, ADMIN, ORDER_CONTACT } = require("./helpers");

let app;
let token;

test.before(async () => {
  app = await startServer();
  token = (await app.request("POST", "/api/auth/login", ADMIN)).body.token;
});

test.after(() => app.stop());

const product = (overrides = {}) => ({ name: "Admin Bloom", category: "Preserved flowers", price: 1000, stock: 5, ...overrides });
const order = (items, overrides = {}) => app.request("POST", "/api/orders", { ...ORDER_CONTACT, items, ...overrides });

test("admin routes need an admin session", async () => {
  for (const [method, route] of [
    ["GET", "/api/admin/dashboard"],
    ["GET", "/api/admin/settings"],
    ["PUT", "/api/admin/settings"],
    ["POST", "/api/admin/uploads"],
    ["GET", "/api/customers"],
    ["GET", "/api/orders/anything"],
    ["PATCH", "/api/orders/anything"],
    ["GET", "/api/categories?include=all"],
    ["POST", "/api/categories"],
    ["PUT", "/api/categories/preserved-flowers"],
  ]) {
    assert.equal((await app.request(method, route, method === "GET" ? undefined : {})).status, 401, `${method} ${route}`);
  }
});

test("categories can be added, renamed and hidden", async () => {
  const created = await app.request("POST", "/api/categories", { name: "Wedding gifting", description: "For the big day" }, token);
  assert.equal(created.status, 201);
  const id = created.body.category.id;
  assert.equal((await app.request("POST", "/api/categories", { name: "wedding gifting" }, token)).status, 409);
  assert.equal((await app.request("POST", "/api/categories", { name: " " }, token)).status, 400);

  const item = await app.request("POST", "/api/products", product({ name: "Mandap Box", category: "Wedding gifting" }), token);
  const renamed = await app.request("PUT", `/api/categories/${id}`, { name: "Wedding gifts", description: "", active: false }, token);
  assert.equal(renamed.status, 200);
  assert.equal(renamed.body.category.active, false);
  assert.ok(!(await app.request("GET", "/api/categories")).body.categories.some((category) => category.id === id));
  assert.ok((await app.request("GET", "/api/categories?include=all", undefined, token)).body.categories.some((category) => category.id === id));
  const after = await app.request("GET", `/api/products/${item.body.product.slug}`);
  assert.equal(after.body.product.category, "Wedding gifts");
  assert.equal((await app.request("PUT", "/api/categories/missing", { name: "Nope" }, token)).status, 404);
});

test("products accept a custom web address and refuse duplicates", async () => {
  const created = await app.request("POST", "/api/products", product({ name: "Slugged", slug: "my-custom-piece" }), token);
  assert.equal(created.body.product.slug, "my-custom-piece");
  assert.equal((await app.request("POST", "/api/products", product({ name: "Other", slug: "my-custom-piece" }), token)).status, 409);
  assert.equal((await app.request("POST", "/api/products", product({ name: "Bad", slug: "Not A Slug!" }), token)).status, 400);
  const renamed = await app.request("PUT", `/api/products/${created.body.product.id}`, product({ name: "Slugged", slug: "renamed-piece" }), token);
  assert.equal(renamed.body.product.slug, "renamed-piece");
});

test("settings are validated, saved and reach the storefront", async () => {
  const before = await app.request("GET", "/api/admin/settings", undefined, token);
  assert.deepEqual(before.body.settings, { deliveryCharge: 100, freeDeliveryThreshold: null, upiId: null, lowStockThreshold: 3 });
  for (const bad of [{ deliveryCharge: -1 }, { deliveryCharge: 50, freeDeliveryThreshold: 0 }, { deliveryCharge: 50, upiId: "not a upi" }, { deliveryCharge: 50, lowStockThreshold: 1.5 }]) {
    assert.equal((await app.request("PUT", "/api/admin/settings", bad, token)).status, 400, JSON.stringify(bad));
  }
  const saved = await app.request("PUT", "/api/admin/settings", { deliveryCharge: 80, freeDeliveryThreshold: 2000, upiId: "kalakari-test@okaxis", lowStockThreshold: 2 }, token);
  assert.equal(saved.status, 200);
  assert.deepEqual((await app.request("GET", "/api/settings")).body.settings, { deliveryCharge: 80, freeDeliveryThreshold: 2000, upiId: "kalakari-test@okaxis" });
  await app.request("PUT", "/api/admin/settings", { deliveryCharge: 100, freeDeliveryThreshold: "", upiId: "", lowStockThreshold: 3 }, token);
  assert.deepEqual((await app.request("GET", "/api/settings")).body.settings, { deliveryCharge: 100, freeDeliveryThreshold: null, upiId: null });
});

test("a retried checkout returns the same order and takes stock once", async () => {
  const created = await app.request("POST", "/api/products", product({ name: "Retry Bloom", stock: 4 }), token);
  const items = [{ productId: created.body.product.id, quantity: 1 }];
  const clientReference = crypto.randomUUID();
  const first = await order(items, { clientReference });
  const second = await order(items, { clientReference });
  assert.equal(first.status, 201);
  assert.equal(second.body.order.orderNumber, first.body.order.orderNumber);
  assert.equal((await app.request("GET", `/api/products/${created.body.product.slug}`)).body.product.stock, 3);
  assert.equal((await order(items, { clientReference: "not-a-uuid" })).status, 400);
});

test("orders can be listed, searched, opened and updated with history", async () => {
  const created = await app.request("POST", "/api/products", product({ name: "Status Bloom", stock: 5 }), token);
  const items = [{ productId: created.body.product.id, quantity: 2 }];
  const placed = await order(items, { customer: { name: "Meera Shah", phone: "9123456789" }, paymentMethod: "cod" });
  const { id, orderNumber } = placed.body.order;

  const list = await app.request("GET", "/api/orders?status=Pending", undefined, token);
  assert.ok(list.body.orders.some((item) => item.orderNumber === orderNumber));
  assert.deepEqual(Object.keys(list.body.orders[0]).sort(), ["createdAt", "customerName", "customerPhone", "id", "itemCount", "orderNumber", "paymentMethod", "paymentStatus", "status", "total"]);
  assert.equal((await app.request("GET", "/api/orders?q=meera", undefined, token)).body.orders[0].orderNumber, orderNumber);
  assert.equal((await app.request("GET", "/api/orders?q=91234", undefined, token)).body.orders.length, 1);
  assert.equal((await app.request("GET", "/api/orders?status=Lost", undefined, token)).status, 400);

  assert.equal((await app.request("GET", `/api/orders/${orderNumber}`, undefined, token)).body.order.id, id);
  assert.equal((await app.request("GET", "/api/orders/missing", undefined, token)).status, 404);

  const confirmed = await app.request("PATCH", `/api/orders/${id}`, { status: "Confirmed", note: "Called the customer" }, token);
  assert.equal(confirmed.status, 200);
  assert.equal(confirmed.body.order.status, "Confirmed");
  const paid = await app.request("PATCH", `/api/orders/${id}`, { paymentStatus: "paid" }, token);
  assert.equal(paid.body.order.paymentStatus, "paid");
  const history = paid.body.order.history.map((entry) => [entry.status, entry.note]);
  assert.deepEqual(history, [["Pending", null], ["Confirmed", "Called the customer"], ["Payment paid", null]]);
  assert.equal((await app.request("PATCH", `/api/orders/${id}`, { status: "Lost" }, token)).status, 400);
  assert.equal((await app.request("PATCH", `/api/orders/${id}`, {}, token)).status, 400);
});

test("cancelling an order puts its stock back, and cancelled orders stay cancelled", async () => {
  const created = await app.request("POST", "/api/products", product({ name: "Cancel Bloom", stock: 5 }), token);
  const slug = created.body.product.slug;
  const placed = await order([{ productId: created.body.product.id, quantity: 3 }]);
  assert.equal((await app.request("GET", `/api/products/${slug}`)).body.product.stock, 2);
  const cancelled = await app.request("PATCH", `/api/orders/${placed.body.order.id}`, { status: "Cancelled" }, token);
  assert.equal(cancelled.body.order.status, "Cancelled");
  assert.equal((await app.request("GET", `/api/products/${slug}`)).body.product.stock, 5);
  const reopen = await app.request("PATCH", `/api/orders/${placed.body.order.id}`, { status: "Pending" }, token);
  assert.equal(reopen.status, 400);
  assert.match(reopen.body.error.message, /cannot be reopened/);
});

test("dashboard and customers summarise orders", async () => {
  const created = await app.request("POST", "/api/products", product({ name: "Report Bloom", price: 500, stock: 2 }), token);
  await order([{ productId: created.body.product.id, quantity: 2 }], { customer: { name: "Asha Rao", phone: "9988776655" } });
  const dashboard = await app.request("GET", "/api/admin/dashboard", undefined, token);
  assert.equal(dashboard.status, 200);
  const { stats, lowStock, recentOrders } = dashboard.body;
  assert.ok(stats.totalOrders >= 1);
  assert.equal(stats.totalOrders, stats.openOrders + stats.completedOrders + stats.cancelledOrders);
  assert.ok(lowStock.some((item) => item.name === "Report Bloom" && item.stock === 0));
  assert.equal(recentOrders[0].customerName, "Asha Rao");
  assert.ok(recentOrders.length <= 5);

  const customers = await app.request("GET", "/api/customers?q=asha", undefined, token);
  assert.equal(customers.body.customers.length, 1);
  assert.deepEqual({ ...customers.body.customers[0], lastOrderAt: undefined, lastOrderNumber: undefined }, { id: "9988776655", name: "Asha Rao", phone: "9988776655", email: null, orders: 1, totalSpent: 1100, lastOrderAt: undefined, lastOrderNumber: undefined });
});

test("images upload through the API in testing mode and are served from /media", async () => {
  assert.equal((await app.request("POST", "/api/admin/uploads", { contentType: "image/gif", size: 10 }, token)).status, 400);
  assert.equal((await app.request("POST", "/api/admin/uploads", { contentType: "image/webp", size: 6 * 1024 * 1024 }, token)).status, 400);
  const upload = await app.request("POST", "/api/admin/uploads", { contentType: "image/webp", size: 4 }, token);
  assert.equal(upload.status, 201);
  assert.match(upload.body.publicUrl, /^\/media\/[0-9a-f-]{36}\.webp$/);
  const put = await fetch(`${app.baseUrl}${upload.body.uploadUrl}`, { method: "PUT", headers: { authorization: `Bearer ${token}` }, body: Buffer.from("RIFF") });
  assert.equal(put.status, 201);
  const served = await fetch(`${app.baseUrl}${upload.body.publicUrl}`);
  assert.equal(served.status, 200);
  assert.equal(served.headers.get("content-type"), "image/webp");
  const unauthenticated = await fetch(`${app.baseUrl}${upload.body.uploadUrl}`, { method: "PUT", body: Buffer.from("x") });
  assert.equal(unauthenticated.status, 401);
  assert.equal((await fetch(`${app.baseUrl}/api/admin/uploads/local/..%2f..%2fpackage.json`, { method: "PUT", headers: { authorization: `Bearer ${token}` }, body: "x" })).status, 400);
});

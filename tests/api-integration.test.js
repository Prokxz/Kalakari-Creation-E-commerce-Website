// End-to-end API contract. Runs against a local server by default.
// Set KALAKARI_API_URL (e.g. https://<staging>.vercel.app/api) plus KALAKARI_ADMIN_IDENTIFIER and
// KALAKARI_ADMIN_PASSWORD to smoke-test a deployed staging site. It leaves one test order behind.
const test = require("node:test");
const assert = require("node:assert/strict");
const { startServer, ADMIN, ORDER_CONTACT } = require("./helpers");

let app;
let apiUrl = process.env.KALAKARI_API_URL;
let token;
let productId;
const admin = { identifier: process.env.KALAKARI_ADMIN_IDENTIFIER || ADMIN.identifier, password: process.env.KALAKARI_ADMIN_PASSWORD || ADMIN.password };

async function request(route, options = {}) {
  const response = await fetch(`${apiUrl}${route}`, {
    ...options,
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
  });
  return { status: response.status, body: await response.json() };
}

test.before(async () => {
  if (!apiUrl) {
    app = await startServer();
    apiUrl = `${app.baseUrl}/api`;
  }
});

test.after(async () => {
  if (productId && token) await request(`/products/${productId}`, { method: "DELETE" });
  if (app) await app.stop();
});

test("API health endpoint responds", async () => {
  const result = await request("/health");
  assert.equal(result.status, 200);
  assert.equal(result.body.ok, true);
});

test("admin login returns a bearer token", async () => {
  const result = await request("/auth/login", { method: "POST", body: JSON.stringify(admin) });
  assert.equal(result.status, 200);
  assert.equal(typeof result.body.token, "string");
  assert.equal(result.body.user.role, "admin");
  token = result.body.token;
});

test("unauthorized product writes are rejected", async () => {
  const saved = token;
  token = undefined;
  const result = await request("/products", { method: "POST", body: JSON.stringify({ name: "Blocked", category: "Curated hampers", price: 1, stock: 1 }) });
  token = saved;
  assert.equal(result.status, 401);
});

test("admin can create and update a product with variants", async () => {
  const created = await request("/products", { method: "POST", body: JSON.stringify({ name: "Suite Bloom", category: "Preserved flowers", price: 1250, stock: 4, colours: ["Rose", "Ivory"], sizes: ["Small", "Large"] }) });
  assert.equal(created.status, 201);
  productId = created.body.product.id;
  assert.deepEqual(created.body.product.colours, ["Rose", "Ivory"]);
  const updated = await request(`/products/${productId}`, { method: "PUT", body: JSON.stringify({ ...created.body.product, price: 1300, stock: 6 }) });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.product.price, 1300);
});

test("orders use product price snapshots and server-side delivery", async () => {
  const settings = await request("/settings");
  const order = await request("/orders", { method: "POST", body: JSON.stringify({ ...ORDER_CONTACT, items: [{ productId, quantity: 2 }], paymentMethod: "cod" }) });
  assert.equal(order.status, 201);
  assert.equal(order.body.order.subtotal, 2600);
  assert.equal(order.body.order.deliveryCharge, settings.body.settings.deliveryCharge);
  assert.equal(order.body.order.total, 2600 + settings.body.settings.deliveryCharge);
  assert.equal(order.body.order.items[0].productName, "Suite Bloom");
  assert.equal(order.body.order.items[0].price, 1300);
});

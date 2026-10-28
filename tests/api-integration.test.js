const test = require("node:test");
const assert = require("node:assert/strict");

const API_URL = process.env.KALAKARI_API_URL || "http://127.0.0.1:4174/api";
let token;
let productId;

async function request(route, options = {}) {
  const response = await fetch(`${API_URL}${route}`, {
    ...options,
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
  });
  return { status: response.status, body: await response.json() };
}

test("API health endpoint reports testing mode", async () => {
  const result = await request("/health");
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, { ok: true, mode: "testing" });
});

test("admin login returns a bearer token", async () => {
  const result = await request("/auth/login", { method: "POST", body: JSON.stringify({ email: "owner@kalakari.test", password: "kalakari-test" }) });
  assert.equal(result.status, 200);
  assert.equal(typeof result.body.token, "string");
  token = result.body.token;
});

test("unauthorized product writes are rejected", async () => {
  const previousToken = token;
  token = undefined;
  const result = await request("/products", { method: "POST", body: JSON.stringify({ name: "Blocked", category: "Test", price: 1, stock: 1 }) });
  token = previousToken;
  assert.equal(result.status, 401);
});

test("product validation rejects invalid stock", async () => {
  const result = await request("/products", { method: "POST", body: JSON.stringify({ name: "Invalid", category: "Test", price: 1, stock: -1 }) });
  assert.equal(result.status, 400);
  assert.match(result.body.error.message, /stock/i);
});

test("admin can create and update a product with variants", async () => {
  const created = await request("/products", { method: "POST", body: JSON.stringify({ name: "Suite Bloom", category: "Testing", price: 1250, stock: 4, colours: ["Rose", "Ivory"], sizes: ["Small", "Large"], active: true }) });
  assert.equal(created.status, 201);
  productId = created.body.product.id;
  assert.deepEqual(created.body.product.colours, ["Rose", "Ivory"]);
  const updated = await request(`/products/${productId}`, { method: "PUT", body: JSON.stringify({ ...created.body.product, price: 1300, stock: 6 }) });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.product.price, 1300);
});

test("order calculation uses product price snapshots", async () => {
  const order = await request("/orders", { method: "POST", body: JSON.stringify({ customer: { name: "Suite Customer", phone: "8770554290" }, items: [{ productId, quantity: 2 }], deliveryCharge: 100 }) });
  assert.equal(order.status, 201);
  assert.equal(order.body.order.subtotal, 2600);
  assert.equal(order.body.order.total, 2700);
  assert.equal(order.body.order.items[0].productName, "Suite Bloom");
  assert.equal(order.body.order.items[0].price, 1300);
});

test.after(async () => {
  if (productId && token) await request(`/products/${productId}`, { method: "DELETE" });
});

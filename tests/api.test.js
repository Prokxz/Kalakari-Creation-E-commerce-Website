const test = require("node:test");
const assert = require("node:assert/strict");
const { startServer, ADMIN, ORDER_CONTACT } = require("./helpers");

let app;
let token;

test.before(async () => {
  app = await startServer();
  token = (await app.request("POST", "/api/auth/login", ADMIN)).body.token;
});

test.after(() => app.stop());

const product = (overrides = {}) => ({ name: "Test Bloom", category: "Preserved flowers", price: 1200, stock: 3, colours: ["Rose"], sizes: ["Medium"], ...overrides });

test("health reports the testing store", async () => {
  const result = await app.request("GET", "/api/health");
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, { ok: true, mode: "testing" });
});

test("requires valid admin credentials and protects writes", async () => {
  assert.equal((await app.request("POST", "/api/products", product())).status, 401);
  assert.equal((await app.request("POST", "/api/auth/login", { email: ADMIN.identifier, password: "wrong-password" })).status, 401);
  assert.equal(typeof token, "string");
});

test("rejects invalid products and unknown categories", async () => {
  const stock = await app.request("POST", "/api/products", product({ stock: -1 }), token);
  assert.equal(stock.status, 400);
  assert.match(stock.body.error.message, /stock/i);
  const category = await app.request("POST", "/api/products", product({ category: "Nonexistent" }), token);
  assert.equal(category.status, 400);
  assert.match(category.body.error.message, /Preserved flowers/);
  const compare = await app.request("POST", "/api/products", product({ comparePrice: 1000 }), token);
  assert.equal(compare.status, 400);
});

test("creates, updates and deletes a product with variants", async () => {
  const created = await app.request("POST", "/api/products", product(), token);
  assert.equal(created.status, 201);
  assert.deepEqual(created.body.product.colours, ["Rose"]);
  assert.equal(created.body.product.slug, "test-bloom");
  const id = created.body.product.id;
  const list = await app.request("GET", "/api/products");
  assert.ok(list.body.products.some((item) => item.id === id));
  const updated = await app.request("PUT", `/api/products/${id}`, product({ price: 1300 }), token);
  assert.equal(updated.status, 200);
  assert.equal(updated.body.product.price, 1300);
  assert.equal((await app.request("DELETE", `/api/products/${id}`, undefined, token)).status, 200);
  assert.equal((await app.request("DELETE", `/api/products/${id}`, undefined, token)).status, 404);
  assert.equal((await app.request("PUT", "/api/products/missing", product(), token)).status, 404);
});

test("hidden products are listed for admins only", async () => {
  const hidden = await app.request("POST", "/api/products", product({ name: "Hidden Bloom", active: false }), token);
  const publicList = await app.request("GET", "/api/products");
  assert.ok(!publicList.body.products.some((item) => item.id === hidden.body.product.id));
  assert.equal((await app.request("GET", "/api/products?include=all")).status, 401);
  const adminList = await app.request("GET", "/api/products?include=all", undefined, token);
  assert.ok(adminList.body.products.some((item) => item.id === hidden.body.product.id));
});

test("orders are priced on the server, snapshot products and reduce stock", async () => {
  const created = await app.request("POST", "/api/products", product({ name: "Order Bloom" }), token);
  const id = created.body.product.id;
  const order = await app.request("POST", "/api/orders", {
    ...ORDER_CONTACT,
    items: [{ productId: id, quantity: 2, price: 1, customization: { giftMessage: "Happy birthday", unknown: "dropped" } }],
    deliveryCharge: 0,
    total: 1,
  });
  assert.equal(order.status, 201);
  assert.equal(order.body.order.subtotal, 2400);
  assert.equal(order.body.order.deliveryCharge, 100);
  assert.equal(order.body.order.total, 2500);
  assert.equal(order.body.order.items[0].productName, "Order Bloom");
  assert.deepEqual(order.body.order.items[0].customization, { giftMessage: "Happy birthday" });
  assert.equal(order.body.order.customer.phone, "8770554290");
  assert.equal(order.body.order.paymentMethod, "cod");
  assert.match(order.body.order.orderNumber, /^KLC-\d{8}-0001$/);
  const after = await app.request("GET", "/api/products");
  assert.equal(after.body.products.find((item) => item.id === id).stock, 1);
  const tooMany = await app.request("POST", "/api/orders", { ...ORDER_CONTACT, items: [{ productId: id, quantity: 2 }] });
  assert.equal(tooMany.status, 400);
  assert.match(tooMany.body.error.message, /left in stock/);
});

test("made-to-order products can be ordered beyond stock", async () => {
  const created = await app.request("POST", "/api/products", product({ name: "Custom Letter", stock: 0, madeToOrder: true }), token);
  const order = await app.request("POST", "/api/orders", { ...ORDER_CONTACT, items: [{ productId: created.body.product.id, quantity: 3 }] });
  assert.equal(order.status, 201);
  assert.match(order.body.order.orderNumber, /-0002$/);
});

test("order validation rejects incomplete checkout details", async () => {
  const list = await app.request("GET", "/api/products");
  const items = [{ productId: list.body.products[0].id, quantity: 1 }];
  assert.equal((await app.request("POST", "/api/orders", { customer: { name: "No Phone" }, shipping: ORDER_CONTACT.shipping, items })).status, 400);
  assert.equal((await app.request("POST", "/api/orders", { ...ORDER_CONTACT, shipping: { ...ORDER_CONTACT.shipping, pincode: "123" }, items })).status, 400);
  assert.equal((await app.request("POST", "/api/orders", { ...ORDER_CONTACT, items: [] })).status, 400);
  assert.equal((await app.request("POST", "/api/orders", { ...ORDER_CONTACT, items, paymentMethod: "bitcoin" })).status, 400);
  assert.equal((await app.request("POST", "/api/orders", { ...ORDER_CONTACT, items: [{ productId: "missing", quantity: 1 }] })).status, 400);
});

test("order list requires an admin", async () => {
  assert.equal((await app.request("GET", "/api/orders")).status, 401);
  const orders = await app.request("GET", "/api/orders", undefined, token);
  assert.equal(orders.status, 200);
  assert.ok(orders.body.orders.length >= 2);
});

test("public settings and categories come from the store", async () => {
  const settings = await app.request("GET", "/api/settings");
  assert.deepEqual(settings.body.settings, { deliveryCharge: 100, freeDeliveryThreshold: null, upiId: null });
  const categories = await app.request("GET", "/api/categories");
  assert.deepEqual(categories.body.categories.map((item) => item.name), ["Preserved flowers", "Curated hampers", "Personalised keepsakes"]);
});

test("serves the frontend and blocks path traversal", async () => {
  const home = await app.request("GET", "/");
  assert.equal(home.status, 200);
  assert.match(home.body, /Kalakari Creation/);
  assert.equal((await app.request("GET", "/admin/")).status, 200);
  assert.equal((await app.request("GET", "/css/styles.css")).status, 200);
  const shop = await app.request("GET", "/shop");
  assert.equal(shop.status, 200);
  assert.match(shop.body, /js\/shop\.js/);
  assert.match((await app.request("GET", "/cart")).body, /js\/cart\.js/);
  assert.match((await app.request("GET", "/about")).body, /Our story/);
  assert.match((await app.request("GET", "/contact")).body, /Say hello/);
  const productPage = await app.request("GET", "/product/forever-bloom-box");
  assert.equal(productPage.status, 200);
  assert.match(productPage.body, /js\/product\.js/);
  assert.match((await app.request("GET", "/checkout")).body, /js\/checkout\.js/);
  assert.match((await app.request("GET", "/order-confirmed")).body, /js\/order\.js/);
  const missing = await app.request("GET", "/no-such-page");
  assert.equal(missing.status, 404);
  assert.match(missing.body, /This page wandered off/);
  assert.notEqual((await app.request("GET", "/..%2fpackage.json")).status, 200);
  assert.equal((await app.request("GET", "/api/unknown")).status, 404);
});

test("malformed JSON returns a 400 error", async () => {
  const response = await fetch(`${app.baseUrl}/api/orders`, { method: "POST", headers: { "content-type": "application/json" }, body: "{not json" });
  assert.equal(response.status, 400);
});

test("single products are found by slug or id, and hidden ones stay hidden", async () => {
  const created = await app.request("POST", "/api/products", product({ name: "Slug Bloom" }), token);
  const bySlug = await app.request("GET", `/api/products/${created.body.product.slug}`);
  assert.equal(bySlug.status, 200);
  assert.equal(bySlug.body.product.name, "Slug Bloom");
  assert.equal((await app.request("GET", `/api/products/${created.body.product.id}`)).status, 200);
  const hidden = await app.request("POST", "/api/products", product({ name: "Secret Bloom", active: false }), token);
  assert.equal((await app.request("GET", `/api/products/${hidden.body.product.slug}`)).status, 404);
  assert.equal((await app.request("GET", "/api/products/missing-piece")).status, 404);
  assert.equal((await app.request("GET", "/api/products/bad%20slug%3Cx%3E")).status, 404);
});

test("lines that share a product cannot oversell its stock together", async () => {
  const created = await app.request("POST", "/api/products", product({ name: "Shared Bloom", stock: 3 }), token);
  const id = created.body.product.id;
  const order = await app.request("POST", "/api/orders", {
    ...ORDER_CONTACT,
    items: [
      { productId: id, quantity: 2, customization: { giftMessage: "For Asha" } },
      { productId: id, quantity: 2, customization: { giftMessage: "For Meera" } },
    ],
  });
  assert.equal(order.status, 400);
  assert.match(order.body.error.message, /left in stock/);
  const after = await app.request("GET", `/api/products/${created.body.product.slug}`);
  assert.equal(after.body.product.stock, 3);
});

test("UPI orders are refused until a UPI ID is configured", async () => {
  const list = await app.request("GET", "/api/products");
  const items = [{ productId: list.body.products.find((item) => item.madeToOrder).id, quantity: 1 }];
  const refused = await app.request("POST", "/api/orders", { ...ORDER_CONTACT, items, paymentMethod: "upi" });
  assert.equal(refused.status, 400);
  assert.match(refused.body.error.message, /UPI payment is not available/);
  await app.setSettings({ upiId: "kalakari-test@okaxis" });
  assert.equal((await app.request("GET", "/api/settings")).body.settings.upiId, "kalakari-test@okaxis");
  const accepted = await app.request("POST", "/api/orders", { ...ORDER_CONTACT, items, paymentMethod: "upi" });
  assert.equal(accepted.status, 201);
  assert.equal(accepted.body.order.paymentMethod, "upi");
  assert.equal(accepted.body.order.paymentStatus, "pending");
  await app.setSettings({ upiId: null });
});

test("orders that fill in the hidden spam-trap field are refused", async () => {
  const items = [{ productId: "forever-bloom-box", quantity: 1, customization: { colour: "Rose", size: "Medium" } }];
  const trapped = await app.request("POST", "/api/orders", { ...ORDER_CONTACT, items, kc_check: "http://spam.example" });
  assert.equal(trapped.status, 400);
  assert.match(trapped.body.error.message, /could not be placed/);
  const normal = await app.request("POST", "/api/orders", { ...ORDER_CONTACT, items, kc_check: "" });
  assert.equal(normal.status, 201);
});

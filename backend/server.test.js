const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const http = require("node:http");
const path = require("node:path");
const { createServer } = require("./server");

const dataFile = path.join(__dirname, ".test-data.json");
let server;
let baseUrl;

function request(method, route, payload, token) {
  return new Promise((resolve, reject) => {
    const body = payload ? JSON.stringify(payload) : "";
    const request = http.request(`${baseUrl}${route}`, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) } }, (response) => {
      let raw = "";
      response.on("data", (chunk) => { raw += chunk; });
      response.on("end", () => resolve({ status: response.statusCode, body: JSON.parse(raw) }));
    });
    request.on("error", reject);
    request.end(body);
  });
}

test.before(async () => {
  process.env.KALAKARI_DATA_FILE = dataFile;
  await fs.rm(dataFile, { force: true });
  server = createServer().listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await fs.rm(dataFile, { force: true });
});

test("requires valid admin credentials and protects writes", async () => {
  assert.equal((await request("POST", "/api/products", { name: "Nope" })).status, 401);
  assert.equal((await request("POST", "/api/auth/login", { email: "owner@kalakari.test", password: "wrong" })).status, 401);
  const login = await request("POST", "/api/auth/login", { email: "owner@kalakari.test", password: "kalakari-test" });
  assert.equal(login.status, 200);
  assert.equal(typeof login.body.token, "string");
});

test("creates a product with variant properties and lists it", async () => {
  const login = await request("POST", "/api/auth/login", { email: "owner@kalakari.test", password: "kalakari-test" });
  const product = await request("POST", "/api/products", { name: "Test Bloom", category: "Flowers", price: 1200, stock: 3, colours: ["Rose"], sizes: ["Medium"] }, login.body.token);
  assert.equal(product.status, 201);
  assert.deepEqual(product.body.product.colours, ["Rose"]);
  const list = await request("GET", "/api/products");
  assert.equal(list.body.products[0].name, "Test Bloom");
});

test("calculates order totals and snapshots product data", async () => {
  const login = await request("POST", "/api/auth/login", { email: "owner@kalakari.test", password: "kalakari-test" });
  const list = await request("GET", "/api/products");
  const order = await request("POST", "/api/orders", { customer: { name: "Test Customer" }, items: [{ productId: list.body.products[0].id, quantity: 2 }], deliveryCharge: 100 }, login.body.token);
  assert.equal(order.status, 201);
  assert.equal(order.body.order.subtotal, 2400);
  assert.equal(order.body.order.total, 2500);
  assert.equal(order.body.order.items[0].productName, "Test Bloom");
});

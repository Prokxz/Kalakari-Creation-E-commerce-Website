const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const http = require("node:http");
const path = require("node:path");
const { createServer } = require("../backend/server");

const dataFile = path.join(__dirname, ".auth-test-data.json");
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

test("registers a user with a generated user ID", async () => {
  const result = await request("POST", "/api/auth/register", { name: "Test User", email: "test@example.com", password: "password-1" });
  assert.equal(result.status, 201);
  assert.match(result.body.user.userId, /^KLCU-/);
  assert.equal(result.body.user.email, "test@example.com");
  assert.equal(result.body.user.passwordHash, undefined);
});

test("logs in by user ID and exposes the current session", async () => {
  const registered = await request("POST", "/api/auth/register", { name: "Session User", email: "session@example.com", password: "password-2" });
  const login = await request("POST", "/api/auth/login", { identifier: registered.body.user.userId, password: "password-2" });
  assert.equal(login.status, 200);
  assert.equal(login.body.user.id, registered.body.user.id);
  const current = await request("GET", "/api/auth/me", undefined, login.body.token);
  assert.equal(current.status, 200);
  assert.equal(current.body.user.userId, registered.body.user.userId);
});

test("rejects invalid credentials and invalid passwords", async () => {
  const short = await request("POST", "/api/auth/register", { name: "Short", email: "short@example.com", password: "short" });
  assert.equal(short.status, 400);
  const invalid = await request("POST", "/api/auth/login", { identifier: "missing@example.com", password: "password-1" });
  assert.equal(invalid.status, 401);
});

test("logs out and invalidates the session token", async () => {
  const login = await request("POST", "/api/auth/login", { identifier: "owner@kalakari.test", password: "kalakari-test" });
  assert.equal((await request("POST", "/api/auth/logout", undefined, login.body.token)).status, 200);
  assert.equal((await request("GET", "/api/auth/me", undefined, login.body.token)).status, 401);
});

test("creates a reset token and accepts the new password", async () => {
  const requested = await request("POST", "/api/auth/reset/request", { identifier: "test@example.com" });
  assert.equal(requested.status, 200);
  assert.equal(typeof requested.body.resetToken, "string");
  const confirmed = await request("POST", "/api/auth/reset/confirm", { resetToken: requested.body.resetToken, password: "password-reset" });
  assert.equal(confirmed.status, 200);
  const login = await request("POST", "/api/auth/login", { identifier: "test@example.com", password: "password-reset" });
  assert.equal(login.status, 200);
});

test("customer sessions cannot access admin resources", async () => {
  const registered = await request("POST", "/api/auth/register", { name: "Customer", email: "customer@example.com", password: "password-3" });
  const login = await request("POST", "/api/auth/login", { identifier: registered.body.user.userId, password: "password-3" });
  const result = await request("POST", "/api/products", { name: "Blocked", category: "Test", price: 1, stock: 1 }, login.body.token);
  assert.equal(result.status, 403);
});

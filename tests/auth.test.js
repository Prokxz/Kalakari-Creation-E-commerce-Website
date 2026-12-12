const test = require("node:test");
const assert = require("node:assert/strict");
const { startServer, ADMIN } = require("./helpers");

let app;

test.before(async () => {
  app = await startServer();
});

test.after(() => app.stop());

test("registers a user with a generated user ID", async () => {
  const result = await app.request("POST", "/api/auth/register", { name: "Test User", email: "test@example.com", password: "password-1" });
  assert.equal(result.status, 201);
  assert.match(result.body.user.userId, /^KLCU-/);
  assert.equal(result.body.user.email, "test@example.com");
  assert.equal(result.body.user.passwordHash, undefined);
  assert.equal((await app.request("POST", "/api/auth/register", { name: "Again", email: "test@example.com", password: "password-1" })).status, 409);
});

test("logs in by user ID and exposes the current session", async () => {
  const registered = await app.request("POST", "/api/auth/register", { name: "Session User", email: "session@example.com", password: "password-2" });
  const login = await app.request("POST", "/api/auth/login", { identifier: registered.body.user.userId, password: "password-2" });
  assert.equal(login.status, 200);
  assert.equal(login.body.user.id, registered.body.user.id);
  const current = await app.request("GET", "/api/auth/me", undefined, login.body.token);
  assert.equal(current.status, 200);
  assert.equal(current.body.user.userId, registered.body.user.userId);
});

test("rejects invalid credentials and invalid passwords", async () => {
  assert.equal((await app.request("POST", "/api/auth/register", { name: "Short", email: "short@example.com", password: "short" })).status, 400);
  assert.equal((await app.request("POST", "/api/auth/login", { identifier: "missing@example.com", password: "password-1" })).status, 401);
  assert.equal((await app.request("POST", "/api/auth/login", { identifier: "", password: "" })).status, 401);
});

test("logs out and invalidates the session token", async () => {
  const login = await app.request("POST", "/api/auth/login", ADMIN);
  assert.equal(login.body.user.role, "admin");
  assert.equal((await app.request("POST", "/api/auth/logout", undefined, login.body.token)).status, 200);
  assert.equal((await app.request("GET", "/api/auth/me", undefined, login.body.token)).status, 401);
});

test("creates a reset token and accepts the new password", async () => {
  const requested = await app.request("POST", "/api/auth/reset/request", { identifier: "test@example.com" });
  assert.equal(requested.status, 200);
  assert.equal(typeof requested.body.resetToken, "string");
  const confirmed = await app.request("POST", "/api/auth/reset/confirm", { resetToken: requested.body.resetToken, password: "password-reset" });
  assert.equal(confirmed.status, 200);
  assert.equal((await app.request("POST", "/api/auth/reset/confirm", { resetToken: requested.body.resetToken, password: "password-again" })).status, 400);
  assert.equal((await app.request("POST", "/api/auth/login", { identifier: "test@example.com", password: "password-reset" })).status, 200);
});

test("customer sessions cannot access admin resources", async () => {
  const registered = await app.request("POST", "/api/auth/register", { name: "Customer", email: "customer@example.com", password: "password-3" });
  const login = await app.request("POST", "/api/auth/login", { identifier: registered.body.user.userId, password: "password-3" });
  const result = await app.request("POST", "/api/products", { name: "Blocked", category: "Curated hampers", price: 1, stock: 1 }, login.body.token);
  assert.equal(result.status, 403);
  assert.equal((await app.request("GET", "/api/orders", undefined, login.body.token)).status, 403);
});

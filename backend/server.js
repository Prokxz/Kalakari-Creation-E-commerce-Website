const http = require("node:http");
const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");

const PORT = Number(process.env.PORT || 4174);
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || "owner@kalakari.test";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "kalakari-test";
const tokens = new Map();

const seed = {
  categories: [
    { id: "preserved-flowers", name: "Preserved flowers", slug: "preserved-flowers", active: true },
    { id: "curated-hampers", name: "Curated hampers", slug: "curated-hampers", active: true },
    { id: "personalised-keepsakes", name: "Personalised keepsakes", slug: "personalised-keepsakes", active: true },
  ],
  users: [],
  resetTokens: [],
  products: [],
  orders: [],
};

async function readData() {
  const dataFile = process.env.KALAKARI_DATA_FILE || path.join(__dirname, "data.json");
  try {
    const data = JSON.parse(await fs.readFile(dataFile, "utf8"));
    if (!Array.isArray(data.users)) data.users = [];
    if (!Array.isArray(data.resetTokens)) data.resetTokens = [];
    return data;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    await writeData(seed);
    return structuredClone(seed);
  }
}

async function writeData(data) {
  const dataFile = process.env.KALAKARI_DATA_FILE || path.join(__dirname, "data.json");
  await fs.mkdir(path.dirname(dataFile), { recursive: true });
  await fs.writeFile(dataFile, `${JSON.stringify(data, null, 2)}\n`);
}

function send(response, status, body) {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8", "access-control-allow-origin": "*" });
  response.end(JSON.stringify(body));
}

function error(response, status, message) {
  send(response, status, { error: { message } });
}

function hashPassword(password, salt = crypto.randomBytes(16).toString("hex")) {
  return new Promise((resolve, reject) => crypto.scrypt(password, salt, 64, (caught, derivedKey) => caught ? reject(caught) : resolve(`${salt}:${derivedKey.toString("hex")}`)));
}

function passwordMatches(password, storedHash) {
  const [salt, expected] = String(storedHash).split(":");
  return new Promise((resolve, reject) => crypto.scrypt(password, salt, 64, (caught, derivedKey) => {
    if (caught) return reject(caught);
    resolve(expected && crypto.timingSafeEqual(Buffer.from(expected, "hex"), derivedKey));
  }));
}

function publicUser(user) {
  return { id: user.id, userId: user.userId, email: user.email, name: user.name, role: user.role, createdAt: user.createdAt };
}

async function ensureAdminUser(data) {
  let user = data.users.find((item) => item.email === ADMIN_EMAIL);
  if (!user) {
    user = { id: crypto.randomUUID(), userId: `KLCU-${Date.now().toString(36).toUpperCase()}`, email: ADMIN_EMAIL, name: "Kalakari Owner", role: "admin", passwordHash: await hashPassword(ADMIN_PASSWORD), createdAt: new Date().toISOString() };
    data.users.push(user);
    await writeData(data);
  }
  return user;
}

function validCredentials(input) {
  return typeof input.password === "string" && input.password.length >= 8;
}

async function body(request) {
  let raw = "";
  for await (const chunk of request) raw += chunk;
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error("Request body must be valid JSON.");
  }
}

function bearerToken(request) {
  const header = request.headers.authorization || "";
  return header.startsWith("Bearer ") ? header.slice(7) : "";
}

function requireSession(request, response) {
  const token = bearerToken(request);
  const userId = tokens.get(token);
  if (!userId) {
    error(response, 401, "Authentication is required.");
    return null;
  }
  return userId;
}

function requireAdmin(request, response, data) {
  const userId = requireSession(request, response);
  const user = userId && data.users.find((item) => item.id === userId);
  if (!user) return null;
  if (user.role !== "admin") {
    error(response, 403, "Admin access is required.");
    return null;
  }
  return user;
}

function validateProduct(input) {
  if (!input.name || !input.category) return "Product name and category are required.";
  if (!Number.isFinite(Number(input.price)) || Number(input.price) < 0) return "Product price must be a non-negative number.";
  if (!Number.isInteger(Number(input.stock)) || Number(input.stock) < 0) return "Product stock must be a non-negative whole number.";
  if (input.colours !== undefined && !Array.isArray(input.colours)) return "Colours must be an array.";
  if (input.sizes !== undefined && !Array.isArray(input.sizes)) return "Sizes must be an array.";
  return null;
}

function productRecord(input, id) {
  return {
    id,
    name: String(input.name).trim(),
    category: String(input.category).trim(),
    description: String(input.description || "").trim(),
    price: Number(input.price),
    comparePrice: input.comparePrice ? Number(input.comparePrice) : null,
    stock: Number(input.stock),
    colours: Array.isArray(input.colours) ? input.colours : [],
    sizes: Array.isArray(input.sizes) ? input.sizes : [],
    sku: String(input.sku || "").trim(),
    image: String(input.image || "").trim(),
    active: input.active !== false,
    featured: Boolean(input.featured),
    customizable: Boolean(input.customizable),
    madeToOrder: Boolean(input.madeToOrder),
    updatedAt: new Date().toISOString(),
  };
}

async function handler(request, response) {
  if (request.method === "OPTIONS") {
    response.writeHead(204, { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type, authorization", "access-control-allow-methods": "GET,POST,PUT,DELETE,OPTIONS" });
    response.end();
    return;
  }
  const url = new URL(request.url, `http://${request.headers.host}`);
  const parts = url.pathname.split("/").filter(Boolean);
  const data = await readData();

  if (request.method === "GET" && url.pathname === "/api/health") return send(response, 200, { ok: true, mode: "testing" });
  if (url.pathname === "/api/auth/register" && request.method === "POST") {
    const input = await body(request);
    if (!input.email || !input.name || !validCredentials(input)) return error(response, 400, "Name, email, and a password of at least 8 characters are required.");
    if (data.users.some((item) => item.email === String(input.email).trim().toLowerCase())) return error(response, 409, "An account with that email already exists.");
    const user = { id: crypto.randomUUID(), userId: `KLCU-${Date.now().toString(36).toUpperCase()}`, email: String(input.email).trim().toLowerCase(), name: String(input.name).trim(), role: "customer", passwordHash: await hashPassword(input.password), createdAt: new Date().toISOString() };
    data.users.push(user);
    await writeData(data);
    return send(response, 201, { user: publicUser(user) });
  }
  if (request.method === "POST" && url.pathname === "/api/auth/login") {
    const input = await body(request);
    const identifier = String(input.identifier || input.email || "").trim().toLowerCase();
    const user = data.users.find((item) => item.email === identifier || item.userId.toLowerCase() === identifier) || await ensureAdminUser(data);
    if (!user || (user.email !== identifier && user.userId.toLowerCase() !== identifier) || !(await passwordMatches(String(input.password || ""), user.passwordHash))) return error(response, 401, "Invalid user ID/email or password.");
    const token = crypto.randomBytes(24).toString("hex");
    tokens.set(token, user.id);
    return send(response, 200, { token, user: publicUser(user) });
  }
  if (request.method === "GET" && url.pathname === "/api/auth/me") {
    const userId = requireSession(request, response);
    if (!userId) return;
    const user = data.users.find((item) => item.id === userId);
    return user ? send(response, 200, { user: publicUser(user) }) : error(response, 401, "Session is no longer valid.");
  }
  if (request.method === "POST" && url.pathname === "/api/auth/logout") {
    const header = request.headers.authorization || "";
    if (header.startsWith("Bearer ")) tokens.delete(header.slice(7));
    return send(response, 200, { ok: true });
  }
  if (request.method === "POST" && url.pathname === "/api/auth/reset/request") {
    const input = await body(request);
    const identifier = String(input.identifier || input.email || "").trim().toLowerCase();
    const user = data.users.find((item) => item.email === identifier || item.userId.toLowerCase() === identifier);
    if (!user) return send(response, 200, { ok: true, message: "If the account exists, a reset token has been created." });
    const resetToken = crypto.randomBytes(24).toString("hex");
    data.resetTokens = data.resetTokens.filter((item) => item.userId !== user.id);
    data.resetTokens.push({ token: resetToken, userId: user.id, expiresAt: Date.now() + 15 * 60 * 1000 });
    await writeData(data);
    return send(response, 200, { ok: true, message: "Reset token created for testing.", resetToken });
  }
  if (request.method === "POST" && url.pathname === "/api/auth/reset/confirm") {
    const input = await body(request);
    const reset = data.resetTokens.find((item) => item.token === input.resetToken && item.expiresAt > Date.now());
    if (!reset || !validCredentials(input)) return error(response, 400, "A valid reset token and password of at least 8 characters are required.");
    const user = data.users.find((item) => item.id === reset.userId);
    if (!user) return error(response, 400, "Reset account is unavailable.");
    user.passwordHash = await hashPassword(input.password);
    data.resetTokens = data.resetTokens.filter((item) => item.token !== input.resetToken);
    await writeData(data);
    return send(response, 200, { ok: true });
  }

  const protectedRoute = (parts[1] === "products" && request.method !== "GET") || (parts[1] === "categories" && request.method !== "GET") || (parts[1] === "orders" && request.method === "GET");
  if (protectedRoute && !requireAdmin(request, response, data)) return;
  if (parts[1] === "products") {
    if (request.method === "GET") return send(response, 200, { products: data.products.filter((item) => item.active !== false) });
    if (request.method === "POST") {
      const input = await body(request);
      const validationError = validateProduct(input);
      if (validationError) return error(response, 400, validationError);
      const product = productRecord(input, `${input.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${Date.now()}`);
      data.products.push(product);
      await writeData(data);
      return send(response, 201, { product });
    }
    if (parts[2] && request.method === "PUT") {
      const index = data.products.findIndex((item) => item.id === parts[2]);
      if (index < 0) return error(response, 404, "Product not found.");
      const input = await body(request);
      const validationError = validateProduct(input);
      if (validationError) return error(response, 400, validationError);
      data.products[index] = productRecord(input, parts[2]);
      await writeData(data);
      return send(response, 200, { product: data.products[index] });
    }
    if (parts[2] && request.method === "DELETE") {
      const originalLength = data.products.length;
      data.products = data.products.filter((item) => item.id !== parts[2]);
      if (data.products.length === originalLength) return error(response, 404, "Product not found.");
      await writeData(data);
      return send(response, 200, { ok: true });
    }
  }
  if (parts[1] === "categories" && request.method === "GET") return send(response, 200, { categories: data.categories.filter((item) => item.active !== false) });
  if (parts[1] === "orders" && request.method === "GET") return send(response, 200, { orders: data.orders });
  if (parts[1] === "orders" && request.method === "POST") {
    const input = await body(request);
    if (!input.customer || !Array.isArray(input.items) || input.items.length === 0) return error(response, 400, "Customer and at least one order item are required.");
    const productsById = new Map(data.products.map((item) => [item.id, item]));
    const items = input.items.map((item) => {
      const product = productsById.get(item.productId);
      if (!product || product.active === false) throw new Error(`Product is unavailable: ${item.productId}`);
      const quantity = Number(item.quantity);
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > product.stock) throw new Error(`Invalid quantity for ${product.name}.`);
      return { productId: product.id, productName: product.name, quantity, price: product.price, subtotal: product.price * quantity };
    });
    const subtotal = items.reduce((total, item) => total + item.subtotal, 0);
    const order = { id: crypto.randomUUID(), orderNumber: `KLC-${new Date().toISOString().slice(0, 10).replaceAll("-", "")}-${String(data.orders.length + 1).padStart(4, "0")}`, customer: input.customer, items, subtotal, deliveryCharge: Number(input.deliveryCharge || 0), total: subtotal + Number(input.deliveryCharge || 0), paymentMethod: input.paymentMethod || "pending", paymentStatus: "pending", status: "Pending", createdAt: new Date().toISOString() };
    data.orders.push(order);
    await writeData(data);
    return send(response, 201, { order });
  }
  return error(response, 404, "Route not found.");
}

function createServer() {
  return http.createServer((request, response) => handler(request, response).catch((caught) => error(response, 400, caught.message)));
}

if (require.main === module) createServer().listen(PORT, () => console.log(`Kalakari testing API running at http://localhost:${PORT}`));
module.exports = { createServer, handler, validateProduct, seed };

// Local testing store: keeps data in a JSON file. Never used on Vercel or in production.
const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");
const { HttpError } = require("./http");
const { slugify, deliveryCharge, orderNumberDate } = require("./validation");
const reports = require("./reports");

const DEFAULT_FILE = path.join(__dirname, "..", "..", ".data", "kalakari.json");
// Images uploaded from the admin panel while testing locally; served at /media/ by scripts/dev-server.js.
/** Photos uploaded in testing mode sit in an "uploads" folder next to the data file (tests use a throwaway folder). */
const uploadDir = () => path.join(path.dirname(process.env.KALAKARI_DATA_FILE || DEFAULT_FILE), "uploads");

function seedData() {
  const now = new Date().toISOString();
  const category = (name, description) => ({ id: slugify(name), name, slug: slugify(name), description, active: true, createdAt: now });
  const product = (name, categoryName, price, stock, image, extra = {}) => ({
    id: slugify(name),
    slug: slugify(name),
    name,
    category: categoryName,
    categoryId: slugify(categoryName),
    description: "",
    price,
    comparePrice: null,
    stock,
    colours: [],
    sizes: [],
    sku: "",
    image,
    active: true,
    featured: false,
    customizable: false,
    madeToOrder: false,
    createdAt: now,
    updatedAt: now,
    ...extra,
  });
  return {
    categories: [
      category("Preserved flowers", "Wedding and occasion flowers, preserved to last."),
      category("Curated hampers", "Hand-packed hampers for every celebration."),
      category("Personalised keepsakes", "Made-to-order gifts with names and messages."),
    ],
    products: [
      product("Forever Bloom Box", "Preserved flowers", 1499, 8, "https://images.unsplash.com/photo-1526047932273-341f2a7631f9?auto=format&fit=crop&w=700&q=85", { featured: true, colours: ["Rose", "Ivory"], sizes: ["Medium"] }),
      product("The Celebration Hamper", "Curated hampers", 1999, 5, "https://images.unsplash.com/photo-1607344645866-009c320b63e0?auto=format&fit=crop&w=700&q=85", { colours: ["Natural"] }),
      product("The Petal Letter", "Personalised keepsakes", 899, 4, "https://images.unsplash.com/photo-1490750967868-88aa4486c946?auto=format&fit=crop&w=700&q=85", { customizable: true, madeToOrder: true, colours: ["Pink", "White"] }),
    ],
    // Placeholder values until the client confirms delivery rules (decision 2).
    settings: { deliveryCharge: 100, freeDeliveryThreshold: null, upiId: null, lowStockThreshold: 3 },
    users: [],
    resetTokens: [],
    orders: [],
  };
}

function publicUser(user) {
  return { id: user.id, userId: user.userId, email: user.email, name: user.name, role: user.role, createdAt: user.createdAt };
}

function hashPassword(password, salt = crypto.randomBytes(16).toString("hex")) {
  return new Promise((resolve, reject) => crypto.scrypt(password, salt, 64, (caught, key) => (caught ? reject(caught) : resolve(`${salt}:${key.toString("hex")}`))));
}

function passwordMatches(password, storedHash) {
  const [salt, expected] = String(storedHash).split(":");
  if (!salt || !expected) return Promise.resolve(false);
  return new Promise((resolve, reject) => crypto.scrypt(password, salt, 64, (caught, key) => {
    if (caught) return reject(caught);
    resolve(crypto.timingSafeEqual(Buffer.from(expected, "hex"), key));
  }));
}

function createJsonStore(options = {}) {
  if (process.env.VERCEL || process.env.NODE_ENV === "production") {
    throw new HttpError(503, "The JSON testing store cannot run in production. Configure Supabase.");
  }
  const file = () => options.file || process.env.KALAKARI_DATA_FILE || DEFAULT_FILE;
  const adminEmail = process.env.ADMIN_EMAIL || "owner@kalakari.test";
  const adminPassword = process.env.ADMIN_PASSWORD || "kalakari-test";
  const sessions = new Map();
  let queue = Promise.resolve();

  async function read() {
    try {
      const data = JSON.parse(await fs.readFile(file(), "utf8"));
      return { ...seedData(), ...data };
    } catch (caught) {
      if (caught.code !== "ENOENT") throw caught;
      const data = seedData();
      await write(data);
      return data;
    }
  }

  async function write(data) {
    await fs.mkdir(path.dirname(file()), { recursive: true });
    await fs.writeFile(file(), `${JSON.stringify(data, null, 2)}\n`);
  }

  // Serialise read-modify-write cycles so concurrent requests cannot lose updates.
  function transaction(work) {
    const run = queue.then(async () => {
      const data = await read();
      const result = await work(data);
      await write(data);
      return result;
    });
    queue = run.catch(() => {});
    return run;
  }

  async function ensureAdmin(data) {
    if (data.users.some((user) => user.email === adminEmail)) return;
    data.users.push({ id: crypto.randomUUID(), userId: `KLCU-${crypto.randomBytes(5).toString("hex").toUpperCase()}`, email: adminEmail, name: "Kalakari Owner", role: "admin", passwordHash: await hashPassword(adminPassword), createdAt: new Date().toISOString() });
  }

  function findUser(data, identifier) {
    const id = String(identifier || "").trim().toLowerCase();
    return data.users.find((user) => user.email === id || user.userId.toLowerCase() === id);
  }

  function resolveCategory(data, name) {
    const wanted = slugify(name);
    const category = data.categories.find((item) => item.active !== false && (item.slug === wanted || item.name.toLowerCase() === name.toLowerCase()));
    if (!category) throw new HttpError(400, `Unknown category. Choose one of: ${data.categories.filter((item) => item.active !== false).map((item) => item.name).join(", ")}.`);
    return category;
  }

  return {
    mode: "testing",

    async register(input) {
      return transaction(async (data) => {
        const email = String(input.email).trim().toLowerCase();
        if (data.users.some((user) => user.email === email)) throw new HttpError(409, "An account with that email already exists.");
        const user = { id: crypto.randomUUID(), userId: `KLCU-${crypto.randomBytes(5).toString("hex").toUpperCase()}`, email, name: String(input.name).trim(), role: "customer", passwordHash: await hashPassword(input.password), createdAt: new Date().toISOString() };
        data.users.push(user);
        return publicUser(user);
      });
    },

    async login(identifier, password) {
      const user = await transaction(async (data) => {
        await ensureAdmin(data);
        return findUser(data, identifier);
      });
      if (!user || !(await passwordMatches(String(password || ""), user.passwordHash))) throw new HttpError(401, "Invalid user ID/email or password.");
      const token = crypto.randomBytes(24).toString("hex");
      sessions.set(token, user.id);
      return { token, user: publicUser(user) };
    },

    async me(token) {
      const userId = sessions.get(token);
      if (!userId) return null;
      const user = (await read()).users.find((item) => item.id === userId);
      return user ? publicUser(user) : null;
    },

    async logout(token) {
      sessions.delete(token);
    },

    async requestReset(identifier) {
      return transaction(async (data) => {
        const user = findUser(data, identifier);
        if (!user) return { ok: true, message: "If the account exists, a reset token has been created." };
        const resetToken = crypto.randomBytes(24).toString("hex");
        data.resetTokens = data.resetTokens.filter((item) => item.userId !== user.id);
        data.resetTokens.push({ token: resetToken, userId: user.id, expiresAt: Date.now() + 15 * 60 * 1000 });
        // Testing only: production sends the reset link by email instead.
        return { ok: true, message: "Reset token created for testing.", resetToken };
      });
    },

    async confirmReset(resetToken, password) {
      return transaction(async (data) => {
        const reset = data.resetTokens.find((item) => item.token === resetToken && item.expiresAt > Date.now());
        const user = reset && data.users.find((item) => item.id === reset.userId);
        if (!user) throw new HttpError(400, "A valid reset token and password of at least 8 characters are required.");
        user.passwordHash = await hashPassword(password);
        data.resetTokens = data.resetTokens.filter((item) => item.token !== resetToken);
        return { ok: true };
      });
    },

    async listCategories({ includeInactive = false } = {}) {
      const categories = (await read()).categories;
      return includeInactive ? categories : categories.filter((item) => item.active !== false);
    },

    async createCategory(input) {
      return transaction((data) => {
        const slug = slugify(input.name);
        if (data.categories.some((item) => item.slug === slug || item.name.toLowerCase() === input.name.toLowerCase())) throw new HttpError(409, "A category with that name already exists.");
        const category = { id: slug, slug, name: input.name, description: input.description, active: input.active, createdAt: new Date().toISOString() };
        data.categories.push(category);
        return category;
      });
    },

    async updateCategory(id, input) {
      return transaction((data) => {
        const category = data.categories.find((item) => item.id === id);
        if (!category) return null;
        if (data.categories.some((item) => item.id !== id && item.name.toLowerCase() === input.name.toLowerCase())) throw new HttpError(409, "A category with that name already exists.");
        Object.assign(category, { name: input.name, description: input.description, active: input.active });
        // Products show their category's current name.
        for (const product of data.products) if (product.categoryId === id) product.category = input.name;
        return category;
      });
    },

    async listProducts({ includeInactive = false } = {}) {
      const products = (await read()).products;
      return includeInactive ? products : products.filter((item) => item.active !== false);
    },

    async getProduct(slugOrId) {
      return (await read()).products.find((item) => item.slug === slugOrId || item.id === slugOrId) || null;
    },

    async createProduct(input) {
      return transaction((data) => {
        const category = resolveCategory(data, input.category);
        if (input.slug && data.products.some((item) => item.slug === input.slug)) throw new HttpError(409, "Another product already uses that web address.");
        let slug = input.slug || slugify(input.name);
        if (data.products.some((item) => item.slug === slug)) slug = `${slug}-${Date.now().toString(36)}`;
        const now = new Date().toISOString();
        const product = { ...input, id: slug, slug, category: category.name, categoryId: category.id, createdAt: now, updatedAt: now };
        data.products.push(product);
        return product;
      });
    },

    async updateProduct(id, input) {
      return transaction((data) => {
        const index = data.products.findIndex((item) => item.id === id);
        if (index < 0) return null;
        const category = resolveCategory(data, input.category);
        const existing = data.products[index];
        const slug = input.slug || existing.slug;
        if (data.products.some((item) => item.id !== id && item.slug === slug)) throw new HttpError(409, "Another product already uses that web address.");
        data.products[index] = { ...existing, ...input, id, slug, category: category.name, categoryId: category.id, updatedAt: new Date().toISOString() };
        return data.products[index];
      });
    },

    async deleteProduct(id) {
      return transaction((data) => {
        const before = data.products.length;
        data.products = data.products.filter((item) => item.id !== id);
        return data.products.length !== before;
      });
    },

    async getSettings() {
      return { lowStockThreshold: 3, ...(await read()).settings };
    },

    async updateSettings(input) {
      return transaction((data) => {
        data.settings = { ...data.settings, ...input };
        return data.settings;
      });
    },

    async listOrders({ status = null, paymentStatus = null, q = "", limit = 50, offset = 0 } = {}) {
      const search = reports.cleanSearch(q);
      return [...(await read()).orders]
        .reverse()
        .filter((order) => reports.matchesOrder(order, { status, paymentStatus, q: search }))
        .slice(offset, offset + limit);
    },

    async getOrder(idOrNumber) {
      return (await read()).orders.find((order) => order.id === idOrNumber || order.orderNumber === idOrNumber) || null;
    },

    /** Changes status and/or payment status, records who did it, and puts stock back when an order is cancelled. */
    async updateOrder(id, { status, paymentStatus, note }, actor) {
      return transaction((data) => {
        const order = data.orders.find((item) => item.id === id);
        if (!order) return null;
        order.history = order.history || [];
        const at = new Date().toISOString();
        const by = actor?.name || null;
        let noteUsed = false;
        if (status && status !== order.status) {
          if (order.status === "Cancelled") throw new HttpError(400, "Cancelled orders cannot be reopened.");
          if (status === "Cancelled") {
            for (const item of order.items) {
              const product = data.products.find((entry) => entry.id === item.productId);
              if (product && !product.madeToOrder) product.stock += item.quantity;
            }
          }
          order.status = status;
          order.history.push({ status, note, by, at });
          noteUsed = true;
        }
        if (paymentStatus && paymentStatus !== order.paymentStatus) {
          order.paymentStatus = paymentStatus;
          order.history.push({ status: `Payment ${paymentStatus}`, note: noteUsed ? null : note, by, at });
          noteUsed = true;
        }
        if (note && !noteUsed) order.history.push({ status: "Note", note, by, at });
        order.updatedAt = at;
        return order;
      });
    },

    async listCustomers({ q = "" } = {}) {
      const search = reports.cleanSearch(q).toLowerCase();
      return reports.customers((await read()).orders).filter((row) => !search || `${row.name} ${row.phone} ${row.email || ""}`.toLowerCase().includes(search));
    },

    async dashboard() {
      const data = await read();
      return reports.dashboard({ orders: data.orders, products: data.products, settings: { lowStockThreshold: 3, ...data.settings } });
    },

    /** Local stand-in for Supabase Storage signed uploads: the browser PUTs the file to the API. */
    async createUpload({ extension, thumbnail = false }) {
      const stem = crypto.randomUUID();
      const target = (name) => ({ uploadUrl: `/api/admin/uploads/local/${name}`, method: "PUT", headers: {}, publicUrl: `/media/${name}` });
      return thumbnail ? { ...target(`${stem}.${extension}`), thumbnail: target(`${stem}-sm.${extension}`) } : target(`${stem}.${extension}`);
    },

    async saveLocalUpload(name, buffer) {
      if (!/^[0-9a-f-]{36}(-sm)?\.(jpg|png|webp|avif)$/.test(name)) throw new HttpError(400, "Upload name is not valid.");
      await fs.mkdir(uploadDir(), { recursive: true });
      await fs.writeFile(path.join(uploadDir(), name), buffer);
      return { publicUrl: `/media/${name}` };
    },

    async placeOrder(order) {
      return transaction((data) => {
        // A retried checkout (same reference) gets the order it already placed.
        if (order.clientReference) {
          const existing = data.orders.find((item) => item.clientReference === order.clientReference);
          if (existing) return existing;
        }
        const productsById = new Map(data.products.map((item) => [item.id, item]));
        // Several lines can share a product (e.g. different gift messages), so stock is checked against the running total.
        const claimed = new Map();
        const items = order.items.map((item) => {
          const product = productsById.get(item.productId);
          if (!product || product.active === false) throw new HttpError(400, `Product is unavailable: ${item.productId}`);
          const total = (claimed.get(product.id) || 0) + item.quantity;
          if (!product.madeToOrder && total > product.stock) throw new HttpError(400, `Only ${product.stock} of ${product.name} left in stock.`);
          claimed.set(product.id, total);
          return { product, line: { productId: product.id, productName: product.name, quantity: item.quantity, price: product.price, subtotal: product.price * item.quantity, customization: item.customization } };
        });
        for (const { product, line } of items) if (!product.madeToOrder) product.stock -= line.quantity;
        const subtotal = items.reduce((total, { line }) => total + line.subtotal, 0);
        const delivery = deliveryCharge(subtotal, data.settings);
        const day = orderNumberDate();
        const sequence = data.orders.filter((item) => item.orderNumber.startsWith(`KLC-${day}-`)).length + 1;
        const record = {
          id: crypto.randomUUID(),
          orderNumber: `KLC-${day}-${String(sequence).padStart(4, "0")}`,
          customer: order.customer,
          shipping: order.shipping,
          items: items.map(({ line }) => line),
          subtotal,
          deliveryCharge: delivery,
          total: subtotal + delivery,
          paymentMethod: order.paymentMethod,
          paymentStatus: "pending",
          status: "Pending",
          notes: order.notes,
          clientReference: order.clientReference || null,
          history: [{ status: "Pending", note: null, by: null, at: new Date().toISOString() }],
          createdAt: new Date().toISOString(),
        };
        data.orders.push(record);
        return record;
      });
    },
  };
}

module.exports = { createJsonStore, seedData, uploadDir };

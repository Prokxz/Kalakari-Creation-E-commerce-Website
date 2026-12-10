// Supabase store: talks to PostgREST and Supabase Auth over HTTPS with fetch, so the API has no npm dependencies.
// It runs only on the server and uses the service-role key, which must never reach browser code.
const crypto = require("node:crypto");
const { HttpError } = require("./http");
const { slugify, UUID_PATTERN } = require("./validation");
const { orderSummary, cleanSearch } = require("./reports");

const PRODUCT_SELECT = "*,categories(name,slug)";
const ORDER_SELECT = "*,customers(name,phone,email),order_items(*),order_status_history(status,note,changed_by,created_at)";
const IMAGE_BUCKET = "product-images";

function toProduct(row) {
  const onSale = row.discount_price !== null && row.discount_price !== undefined;
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    category: row.categories?.name || null,
    categoryId: row.category_id,
    description: row.description || "",
    // The database keeps the regular price and an optional discounted price; the API exposes what the customer pays.
    price: Number(onSale ? row.discount_price : row.price),
    comparePrice: onSale ? Number(row.price) : null,
    stock: row.stock,
    colours: row.colours || [],
    sizes: row.sizes || [],
    sku: row.sku || "",
    image: row.image_url || "",
    active: row.is_active,
    featured: row.is_featured,
    customizable: row.customizable,
    madeToOrder: row.made_to_order,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toProductRow(input, categoryId) {
  return {
    name: input.name,
    description: input.description,
    price: input.comparePrice ?? input.price,
    discount_price: input.comparePrice === null ? null : input.price,
    category_id: categoryId,
    stock: input.stock,
    sku: input.sku || null,
    image_url: input.image || null,
    colours: input.colours,
    sizes: input.sizes,
    is_featured: input.featured,
    is_active: input.active,
    customizable: input.customizable,
    made_to_order: input.madeToOrder,
  };
}

function toOrder(row) {
  return {
    id: row.id,
    orderNumber: row.order_number,
    customer: row.customers ? { name: row.customers.name, phone: row.customers.phone, email: row.customers.email } : null,
    shipping: { name: row.shipping_name, phone: row.shipping_phone, address: row.shipping_address, city: row.shipping_city, state: row.shipping_state, pincode: row.shipping_pincode },
    items: (row.order_items || []).map((item) => ({ productId: item.product_id, productName: item.product_name, quantity: item.quantity, price: Number(item.price), subtotal: Number(item.subtotal), customization: item.customization || {} })),
    subtotal: Number(row.subtotal),
    deliveryCharge: Number(row.delivery_charge),
    total: Number(row.total),
    paymentMethod: row.payment_method,
    paymentStatus: row.payment_status,
    status: row.order_status,
    notes: row.notes,
    clientReference: row.client_reference || null,
    history: (row.order_status_history || [])
      .map((entry) => ({ status: entry.status, note: entry.note, by: entry.changed_by, at: entry.created_at }))
      .sort((a, b) => String(a.at).localeCompare(String(b.at))),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toCategory(row) {
  return { id: row.id, name: row.name, slug: row.slug, description: row.description || "", image: row.image_url, active: row.is_active, createdAt: row.created_at };
}

function createSupabaseStore({ url, serviceKey, anonKey, siteUrl, fetchImpl = fetch }) {
  if (!url || !serviceKey) throw new HttpError(503, "Supabase is not configured.");
  const base = url.replace(/\/+$/, "");
  const publicKey = anonKey || serviceKey;

  async function call(path, { method = "GET", body, headers = {} } = {}) {
    const response = await fetchImpl(`${base}${path}`, {
      method,
      headers: { "content-type": "application/json", ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const raw = await response.text();
    let data = null;
    try {
      data = raw ? JSON.parse(raw) : null;
    } catch {
      data = { message: raw };
    }
    return { ok: response.ok, status: response.status, data };
  }

  async function rest(path, options = {}) {
    const result = await call(`/rest/v1/${path}`, { ...options, headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}`, ...options.headers } });
    if (result.ok) return result.data;
    const code = result.data?.code;
    if (code === "23505") throw new HttpError(409, "A record with those details already exists.");
    if (code === "P0001") throw new HttpError(400, result.data.message);
    if (code === "22P02") throw new HttpError(400, "Request contains an invalid identifier.");
    console.error("Supabase request failed", result.status, path.split("?")[0], result.data);
    throw new HttpError(502, "The database request failed. Please try again.");
  }

  const insert = (table, row) => rest(table, { method: "POST", body: row, headers: { prefer: "return=representation" } });

  async function profile(userId) {
    const rows = await rest(`profiles?select=id,user_id,name,role,created_at&id=eq.${userId}`);
    return rows[0] || null;
  }

  function publicUser(authUser, row) {
    return { id: authUser.id, userId: row?.user_id || null, email: authUser.email, name: row?.name || "", role: row?.role || "customer", createdAt: authUser.created_at };
  }

  async function session(data) {
    return { token: data.access_token, refreshToken: data.refresh_token, expiresIn: data.expires_in, user: publicUser(data.user, await profile(data.user.id)) };
  }

  async function emailFor(identifier) {
    const id = String(identifier || "").trim().toLowerCase();
    if (id.includes("@")) return id;
    if (!/^klcu-[a-z0-9]+$/.test(id)) return null;
    const rows = await rest(`profiles?select=id&user_id=eq.${encodeURIComponent(id.toUpperCase())}`);
    if (!rows[0]) return null;
    const user = await call(`/auth/v1/admin/users/${rows[0].id}`, { headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}` } });
    return user.ok ? user.data.email : null;
  }

  async function categoryId(name) {
    const rows = await rest(`categories?select=id,name,slug&is_active=eq.true`);
    const wanted = slugify(name);
    const match = rows.find((row) => row.slug === wanted || row.name.toLowerCase() === name.toLowerCase());
    if (!match) throw new HttpError(400, `Unknown category. Choose one of: ${rows.map((row) => row.name).join(", ")}.`);
    return match.id;
  }

  return {
    mode: "supabase",

    async register() {
      throw new HttpError(403, "Customer accounts are not part of V1.");
    },

    async login(identifier, password) {
      const email = await emailFor(identifier);
      if (!email) throw new HttpError(401, "Invalid user ID/email or password.");
      const result = await call("/auth/v1/token?grant_type=password", { method: "POST", body: { email, password: String(password || "") }, headers: { apikey: publicKey } });
      if (!result.ok) throw new HttpError(401, "Invalid user ID/email or password.");
      return session(result.data);
    },

    /** Swaps a refresh token for a new session, so the admin is not logged out every hour. */
    async refresh(refreshToken) {
      if (!refreshToken) throw new HttpError(401, "Please log in again.");
      const result = await call("/auth/v1/token?grant_type=refresh_token", { method: "POST", body: { refresh_token: String(refreshToken) }, headers: { apikey: publicKey } });
      if (!result.ok) throw new HttpError(401, "Your session has ended. Please log in again.");
      return session(result.data);
    },

    async me(token) {
      if (!token) return null;
      const result = await call("/auth/v1/user", { headers: { apikey: publicKey, authorization: `Bearer ${token}` } });
      if (!result.ok) return null;
      return publicUser(result.data, await profile(result.data.id));
    },

    async logout(token) {
      if (token) await call("/auth/v1/logout", { method: "POST", headers: { apikey: publicKey, authorization: `Bearer ${token}` } });
    },

    async requestReset(identifier) {
      const email = await emailFor(identifier);
      if (email) {
        const redirect = siteUrl ? `?redirect_to=${encodeURIComponent(`${siteUrl.replace(/\/+$/, "")}/admin/`)}` : "";
        await call(`/auth/v1/recover${redirect}`, { method: "POST", body: { email }, headers: { apikey: publicKey } });
      }
      return { ok: true, message: "If the account exists, a password reset email has been sent." };
    },

    /** resetToken is the access token from the reset email's link (Supabase puts it in the /admin/ URL). */
    async confirmReset(resetToken, password) {
      const result = await call("/auth/v1/user", { method: "PUT", body: { password }, headers: { apikey: publicKey, authorization: `Bearer ${resetToken}` } });
      if (!result.ok) throw new HttpError(400, "This reset link has expired or was already used. Please ask for a new one.");
      return { ok: true };
    },

    async listCategories({ includeInactive = false } = {}) {
      const filter = includeInactive ? "" : "&is_active=eq.true";
      return (await rest(`categories?select=id,name,slug,description,image_url,is_active,created_at${filter}&order=name`)).map(toCategory);
    },

    async createCategory(input) {
      const [row] = await insert("categories", { name: input.name, slug: slugify(input.name), description: input.description || null, is_active: input.active });
      return toCategory(row);
    },

    async updateCategory(id, input) {
      if (!UUID_PATTERN.test(id)) return null;
      // The slug stays the same so existing shop links keep working.
      const rows = await rest(`categories?id=eq.${id}`, { method: "PATCH", body: { name: input.name, description: input.description || null, is_active: input.active }, headers: { prefer: "return=representation" } });
      return rows[0] ? toCategory(rows[0]) : null;
    },

    async listProducts({ includeInactive = false } = {}) {
      const filter = includeInactive ? "" : "&is_active=eq.true";
      return (await rest(`products?select=${PRODUCT_SELECT}${filter}&order=created_at.desc`)).map(toProduct);
    },

    async getProduct(slugOrId) {
      const column = UUID_PATTERN.test(slugOrId) ? "id" : "slug";
      const rows = await rest(`products?select=${PRODUCT_SELECT}&${column}=eq.${encodeURIComponent(slugOrId)}&limit=1`);
      return rows[0] ? toProduct(rows[0]) : null;
    },

    async createProduct(input) {
      const row = toProductRow(input, await categoryId(input.category));
      if (input.slug) {
        row.slug = input.slug; // a clash is reported as 409 by the unique constraint
      } else {
        const slug = slugify(input.name);
        const existing = await rest(`products?select=id&slug=eq.${encodeURIComponent(slug)}`);
        row.slug = existing.length ? `${slug}-${Date.now().toString(36)}` : slug;
      }
      const [created] = await insert("products", row);
      const [full] = await rest(`products?select=${PRODUCT_SELECT}&id=eq.${created.id}`);
      return toProduct(full);
    },

    async updateProduct(id, input) {
      if (!UUID_PATTERN.test(id)) return null;
      const row = toProductRow(input, await categoryId(input.category));
      if (input.slug) row.slug = input.slug;
      const updated = await rest(`products?id=eq.${id}&select=${PRODUCT_SELECT}`, { method: "PATCH", body: row, headers: { prefer: "return=representation" } });
      return updated[0] ? toProduct(updated[0]) : null;
    },

    async deleteProduct(id) {
      if (!UUID_PATTERN.test(id)) return false;
      const deleted = await rest(`products?id=eq.${id}`, { method: "DELETE", headers: { prefer: "return=representation" } });
      return deleted.length > 0;
    },

    async getSettings() {
      const rows = await rest("settings?select=key,value");
      const value = (key, fallback) => rows.find((row) => row.key === key)?.value ?? fallback;
      const threshold = value("free_delivery_threshold", null);
      return {
        deliveryCharge: Number(value("delivery_charge", 0)),
        freeDeliveryThreshold: threshold === null ? null : Number(threshold),
        upiId: value("upi_id", null),
        lowStockThreshold: Number(value("low_stock_threshold", 3)),
      };
    },

    async updateSettings(input) {
      const rows = [
        { key: "delivery_charge", value: input.deliveryCharge, is_public: true },
        { key: "free_delivery_threshold", value: input.freeDeliveryThreshold, is_public: true },
        { key: "upi_id", value: input.upiId, is_public: true },
        { key: "low_stock_threshold", value: input.lowStockThreshold, is_public: false },
      ];
      await rest("settings?on_conflict=key", { method: "POST", body: rows, headers: { prefer: "resolution=merge-duplicates,return=minimal" } });
      return this.getSettings();
    },

    async listOrders({ status = null, paymentStatus = null, q = "", limit = 50, offset = 0 } = {}) {
      const filters = [];
      if (status) filters.push(`order_status=eq.${encodeURIComponent(status)}`);
      if (paymentStatus) filters.push(`payment_status=eq.${encodeURIComponent(paymentStatus)}`);
      const search = cleanSearch(q).replace(/[(),*]/g, " ").trim();
      if (search) {
        const term = encodeURIComponent(`*${search}*`);
        filters.push(`or=(order_number.ilike.${term},shipping_name.ilike.${term},shipping_phone.ilike.${term})`);
      }
      const query = [`select=${ORDER_SELECT}`, ...filters, "order=created_at.desc", `limit=${limit}`, `offset=${offset}`].join("&");
      return (await rest(`orders?${query}`)).map(toOrder);
    },

    async getOrder(idOrNumber) {
      const column = UUID_PATTERN.test(idOrNumber) ? "id" : "order_number";
      const rows = await rest(`orders?select=${ORDER_SELECT}&${column}=eq.${encodeURIComponent(idOrNumber)}&limit=1`);
      return rows[0] ? toOrder(rows[0]) : null;
    },

    /** One database transaction (update_order in schema.sql): history, payment status and restocking on cancel. */
    async updateOrder(id, { status, paymentStatus, note }, actor) {
      if (!UUID_PATTERN.test(id)) return null;
      const updated = await rest("rpc/update_order", {
        method: "POST",
        body: { p_order_id: id, p_status: status, p_payment_status: paymentStatus, p_note: note, p_actor: actor?.id && UUID_PATTERN.test(actor.id) ? actor.id : null },
      });
      return updated ? this.getOrder(id) : null;
    },

    async listCustomers({ q = "" } = {}) {
      const search = cleanSearch(q).replace(/[(),*]/g, " ").trim();
      const term = encodeURIComponent(`*${search}*`);
      const filter = search ? `&or=(name.ilike.${term},phone.ilike.${term},email.ilike.${term})` : "";
      const rows = await rest(`customer_summary?select=*${filter}&order=last_order_at.desc.nullslast&limit=500`);
      return rows.map((row) => ({ id: row.id, name: row.name, phone: row.phone, email: row.email, orders: Number(row.order_count), totalSpent: Number(row.total_spent), lastOrderAt: row.last_order_at, lastOrderNumber: row.last_order_number }));
    },

    async dashboard() {
      const settings = await this.getSettings();
      const threshold = settings.lowStockThreshold;
      const [stats, low, recent] = await Promise.all([
        rest("rpc/admin_dashboard", { method: "POST", body: {} }),
        rest(`products?select=id,name,slug,stock,is_active&made_to_order=eq.false&stock=lte.${threshold}&order=stock.asc&limit=50`),
        rest(`orders?select=${ORDER_SELECT}&order=created_at.desc&limit=5`),
      ]);
      return {
        stats: Object.fromEntries(Object.entries(stats).map(([key, value]) => [key, Number(value)])),
        lowStockThreshold: threshold,
        lowStock: low.map((row) => ({ id: row.id, name: row.name, slug: row.slug, stock: row.stock, active: row.is_active })),
        recentOrders: recent.map(toOrder).map(orderSummary),
      };
    },

    /** A signed URL the admin's browser uploads the image to directly (Vercel functions cannot take 5 MB bodies). */
    async createUpload({ extension, thumbnail = false }) {
      const sign = async (objectPath) => {
        const result = await call(`/storage/v1/object/upload/sign/${IMAGE_BUCKET}/${objectPath}`, { method: "POST", body: {}, headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}` } });
        if (!result.ok || !result.data?.url) {
          console.error("Signed upload failed", result.status, result.data);
          throw new HttpError(502, "Image upload is not available right now. Please try again.");
        }
        return {
          uploadUrl: `${base}/storage/v1${result.data.url}`,
          method: "PUT",
          headers: { "x-upsert": "false" },
          publicUrl: `${base}/storage/v1/object/public/${IMAGE_BUCKET}/${objectPath}`,
        };
      };
      const stem = `products/${new Date().toISOString().slice(0, 7)}/${crypto.randomUUID()}`;
      const [full, small] = await Promise.all([sign(`${stem}.${extension}`), thumbnail ? sign(`${stem}-sm.${extension}`) : null]);
      return small ? { ...full, thumbnail: small } : full;
    },

    async placeOrder(order) {
      for (const item of order.items) if (!UUID_PATTERN.test(item.productId)) throw new HttpError(400, `Product is unavailable: ${item.productId}`);
      // place_order (database/schema.sql) locks stock, prices items and numbers the order in one transaction.
      const orderId = await rest("rpc/place_order", {
        method: "POST",
        body: {
          p_payload: {
            customer: order.customer,
            shipping: order.shipping,
            items: order.items.map((item) => ({ product_id: item.productId, quantity: item.quantity, customization: item.customization })),
            payment_method: order.paymentMethod,
            notes: order.notes,
            client_reference: order.clientReference,
          },
        },
      });
      const [row] = await rest(`orders?select=${ORDER_SELECT}&id=eq.${orderId}`);
      return toOrder(row);
    },
  };
}

module.exports = { createSupabaseStore, toProduct, toProductRow, toOrder };

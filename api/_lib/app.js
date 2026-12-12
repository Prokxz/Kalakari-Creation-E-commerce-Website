const { HttpError, send, sendError, readBody, bearerToken } = require("./http");
const { productInput, orderInput, categoryInput, settingsInput, orderUpdateInput, uploadInput, ORDER_STATUSES, PAYMENT_STATUSES, MAX_IMAGE_BYTES } = require("./validation");
const { orderSummary } = require("./reports");
const { getStore } = require("./store");
const { renderProduct, renderRobots, renderSitemap } = require("./seo");

function routePath(request) {
  const url = new URL(request.url, "http://localhost");
  // On Vercel, vercel.json rewrites /api/<path> to /api/index?path=<path>.
  const rewritten = url.searchParams.get("path");
  if (rewritten !== null && /^\/api\/index\/?$/.test(url.pathname)) {
    url.searchParams.delete("path");
    return { parts: ["api", ...rewritten.split("/").filter(Boolean)], query: url.searchParams };
  }
  return { parts: url.pathname.split("/").filter(Boolean), query: url.searchParams };
}

async function requireAdmin(store, request) {
  const token = bearerToken(request);
  const user = token ? await store.me(token) : null;
  if (!user) throw new HttpError(401, "Authentication is required.");
  if (user.role !== "admin") throw new HttpError(403, "Admin access is required.");
  return user;
}

async function route(request, response) {
  if (request.method === "OPTIONS") {
    response.writeHead(204, {
      ...(process.env.CORS_ORIGIN ? { "access-control-allow-origin": process.env.CORS_ORIGIN } : {}),
      "access-control-allow-headers": "content-type, authorization",
      "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
    });
    return response.end();
  }

  const { parts, query } = routePath(request);
  if (parts[0] !== "api") throw new HttpError(404, "Route not found.");
  const [resource, id, action] = parts.slice(1);
  const method = request.method;
  const store = getStore();

  // Pages for search engines and link previews (vercel.json rewrites /product/<slug>, /robots.txt and /sitemap.xml here).
  if (resource === "seo" && (method === "GET" || method === "HEAD")) {
    if (id === "product" && action) return renderProduct(request, response, store, action);
    if (id === "robots") return renderRobots(request, response);
    if (id === "sitemap") return renderSitemap(request, response, store);
  }

  if (resource === "health" && method === "GET") return send(response, 200, { ok: true, mode: store.mode });

  if (resource === "auth") {
    if (id === "register" && method === "POST") {
      const input = await readBody(request);
      if (!input.email || !input.name || typeof input.password !== "string" || input.password.length < 8) throw new HttpError(400, "Name, email, and a password of at least 8 characters are required.");
      return send(response, 201, { user: await store.register(input) });
    }
    if (id === "login" && method === "POST") {
      const input = await readBody(request);
      return send(response, 200, await store.login(input.identifier || input.email, input.password));
    }
    if (id === "me" && method === "GET") {
      const user = await store.me(bearerToken(request));
      if (!user) throw new HttpError(401, "Authentication is required.");
      return send(response, 200, { user });
    }
    if (id === "refresh" && method === "POST") {
      const input = await readBody(request);
      if (!store.refresh) throw new HttpError(400, "Sessions do not expire in testing mode.");
      return send(response, 200, await store.refresh(input.refreshToken));
    }
    if (id === "logout" && method === "POST") {
      await store.logout(bearerToken(request));
      return send(response, 200, { ok: true });
    }
    if (id === "reset" && action === "request" && method === "POST") {
      const input = await readBody(request);
      return send(response, 200, await store.requestReset(input.identifier || input.email));
    }
    if (id === "reset" && action === "confirm" && method === "POST") {
      const input = await readBody(request);
      if (typeof input.password !== "string" || input.password.length < 8) throw new HttpError(400, "A valid reset token and password of at least 8 characters are required.");
      return send(response, 200, await store.confirmReset(input.resetToken, input.password));
    }
  }

  if (resource === "categories") {
    if (!id && method === "GET") {
      const includeInactive = query.get("include") === "all";
      if (includeInactive) await requireAdmin(store, request);
      return send(response, 200, { categories: await store.listCategories({ includeInactive }) });
    }
    if (!id && method === "POST") {
      await requireAdmin(store, request);
      return send(response, 201, { category: await store.createCategory(categoryInput(await readBody(request))) });
    }
    if (id && method === "PUT") {
      await requireAdmin(store, request);
      const category = await store.updateCategory(id, categoryInput(await readBody(request)));
      if (!category) throw new HttpError(404, "Category not found.");
      return send(response, 200, { category });
    }
  }

  if (resource === "settings" && !id && method === "GET") {
    const settings = await store.getSettings();
    // The UPI ID is public on purpose: customers pay to it after ordering.
    return send(response, 200, { settings: { deliveryCharge: settings.deliveryCharge, freeDeliveryThreshold: settings.freeDeliveryThreshold, upiId: settings.upiId || null } });
  }

  if (resource === "products") {
    if (!id && method === "GET") {
      const includeInactive = query.get("include") === "all";
      if (includeInactive) await requireAdmin(store, request);
      return send(response, 200, { products: await store.listProducts({ includeInactive }) });
    }
    if (id && !action && method === "GET") {
      // Public product page lookup by slug (or id). Hidden products are never returned here.
      // Slugs and ids only ever contain letters, digits and hyphens.
      const product = /^[A-Za-z0-9-]{1,120}$/.test(id) ? await store.getProduct(id) : null;
      if (!product || product.active === false) throw new HttpError(404, "Product not found.");
      return send(response, 200, { product });
    }
    if (!id && method === "POST") {
      await requireAdmin(store, request);
      return send(response, 201, { product: await store.createProduct(productInput(await readBody(request))) });
    }
    if (id && method === "PUT") {
      await requireAdmin(store, request);
      const product = await store.updateProduct(id, productInput(await readBody(request)));
      if (!product) throw new HttpError(404, "Product not found.");
      return send(response, 200, { product });
    }
    if (id && method === "DELETE") {
      await requireAdmin(store, request);
      if (!(await store.deleteProduct(id))) throw new HttpError(404, "Product not found.");
      return send(response, 200, { ok: true });
    }
  }

  if (resource === "orders" && id) {
    const admin = await requireAdmin(store, request);
    if (!/^[A-Za-z0-9-]{1,60}$/.test(id)) throw new HttpError(404, "Order not found.");
    if (method === "GET") {
      const order = await store.getOrder(id);
      if (!order) throw new HttpError(404, "Order not found.");
      return send(response, 200, { order });
    }
    if (method === "PATCH") {
      const order = await store.updateOrder(id, orderUpdateInput(await readBody(request)), admin);
      if (!order) throw new HttpError(404, "Order not found.");
      return send(response, 200, { order });
    }
  }

  if (resource === "orders" && !id) {
    if (method === "GET") {
      await requireAdmin(store, request);
      const status = query.get("status") || null;
      const paymentStatus = query.get("payment") || null;
      if (status && !ORDER_STATUSES.includes(status)) throw new HttpError(400, "Unknown order status.");
      if (paymentStatus && !PAYMENT_STATUSES.includes(paymentStatus)) throw new HttpError(400, "Unknown payment status.");
      const limit = Math.min(100, Math.max(1, Number.parseInt(query.get("limit") || "50", 10) || 50));
      const offset = Math.max(0, Number.parseInt(query.get("offset") || "0", 10) || 0);
      const orders = await store.listOrders({ status, paymentStatus, q: query.get("q") || "", limit, offset });
      return send(response, 200, { orders: orders.map(orderSummary), hasMore: orders.length === limit });
    }
    if (method === "POST") {
      const input = orderInput(await readBody(request));
      if (input.paymentMethod === "upi" && !(await store.getSettings()).upiId) throw new HttpError(400, "UPI payment is not available yet. Please choose cash on delivery.");
      return send(response, 201, { order: await store.placeOrder(input) });
    }
  }

  if (resource === "customers" && !id && method === "GET") {
    await requireAdmin(store, request);
    return send(response, 200, { customers: await store.listCustomers({ q: query.get("q") || "" }) });
  }

  if (resource === "admin") {
    await requireAdmin(store, request);
    if (id === "dashboard" && method === "GET") return send(response, 200, await store.dashboard());
    if (id === "settings" && method === "GET") return send(response, 200, { settings: await store.getSettings() });
    if (id === "settings" && method === "PUT") return send(response, 200, { settings: await store.updateSettings(settingsInput(await readBody(request))) });
    if (id === "uploads" && !action && method === "POST") return send(response, 201, await store.createUpload(uploadInput(await readBody(request))));
    // Testing store only: receives the image the browser uploads (Supabase receives it directly in production).
    if (id === "uploads" && action === "local" && method === "PUT" && store.saveLocalUpload) {
      const name = parts[4] || "";
      return send(response, 201, await store.saveLocalUpload(name, await readRaw(request, MAX_IMAGE_BYTES)));
    }
  }

  throw new HttpError(404, "Route not found.");
}

async function readRaw(request, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > limit) throw new HttpError(413, "Images must be smaller than 5 MB.");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function handler(request, response) {
  try {
    await route(request, response);
  } catch (caught) {
    if (caught instanceof HttpError) return sendError(response, caught.status, caught.message);
    console.error(caught);
    return sendError(response, 500, "Something went wrong. Please try again.");
  }
}

module.exports = { handler };

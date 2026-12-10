// Shared storefront code: API access, the bag (cart), header behaviour and product cards.
// Every page loads this file first, then its own page script.
const API_BASE = "/api";
const BAG_KEY = "kalakari-bag-v1";
const MAX_QUANTITY = 99;
// The shop's WhatsApp number (country code + number, no +). The static pages' footer links use it too: change both together.
const WHATSAPP_NUMBER = "918770554290";
const PLACEHOLDER_IMAGE =
  "data:image/svg+xml;charset=utf-8," +
  encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 5"><rect width="4" height="5" fill="#f0e9dc"/></svg>');

const Kalakari = (() => {
  // ---------- helpers ----------
  const escapeHtml = (value) =>
    String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);

  const formatPrice = (value) => `₹${Number(value || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

  /** Only http(s) and site-relative image URLs are rendered; anything else falls back to the placeholder. */
  function safeImage(url) {
    const value = String(url || "").trim();
    return /^https:\/\//i.test(value) || /^\/(?!\/)/.test(value) ? value : "";
  }

  /** Photos uploaded in the admin panel have a 640 px copy next to them: <name>-sm.<ext>. */
  const UPLOADED_IMAGE = /^(https:\/\/[a-z0-9-]+\.supabase\.co\/storage\/v1\/object\/public\/product-images\/products\/\d{4}-\d{2}\/|\/media\/)[0-9a-f-]{36}\.(webp|jpg|png|avif)$/i;

  /** Responsive sources: uploaded photos (small copy + full size) and Unsplash images (the sample catalogue). Other hosts are served as-is. */
  function imageAttributes(url, { sizes = "(min-width: 781px) 30vw, 50vw", eager = false } = {}) {
    const src = safeImage(url);
    const attributes = [`loading="${eager ? "eager" : "lazy"}"`, 'decoding="async"'];
    if (!src) return `src="${PLACEHOLDER_IMAGE}" ${attributes.join(" ")}`;
    if (/^https:\/\/images\.unsplash\.com\//.test(src)) {
      const at = (width) => {
        const next = new URL(src);
        next.searchParams.set("w", width);
        next.searchParams.set("auto", "format");
        next.searchParams.set("fit", "crop");
        return `${escapeHtml(next.toString())} ${width}w`;
      };
      return `src="${escapeHtml(src)}" srcset="${[400, 700, 1000, 1400].map(at).join(", ")}" sizes="${sizes}" ${attributes.join(" ")}`;
    }
    if (UPLOADED_IMAGE.test(src)) {
      const small = src.replace(/\.(\w+)$/, "-sm.$1");
      return `src="${escapeHtml(small)}" srcset="${escapeHtml(small)} 640w, ${escapeHtml(src)} 1600w" sizes="${sizes}" ${attributes.join(" ")}`;
    }
    return `src="${escapeHtml(src)}" ${attributes.join(" ")}`;
  }

  async function api(path) {
    const response = await fetch(`${API_BASE}${path}`, { headers: { accept: "application/json" } });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(body?.error?.message || "Something went wrong. Please try again.");
      error.status = response.status;
      throw error;
    }
    return body;
  }

  // ---------- product state ----------
  const isSoldOut = (product) => !product.madeToOrder && Number(product.stock) <= 0;
  const needsOptions = (product) => product.customizable || product.colours?.length > 1 || product.sizes?.length > 1;
  const maxQuantity = (product) => (product.madeToOrder ? MAX_QUANTITY : Math.max(0, Math.min(MAX_QUANTITY, Number(product.stock) || 0)));
  const productUrl = (product) => `/product/${encodeURIComponent(product.slug || product.id)}`;

  function productTag(product) {
    if (isSoldOut(product)) return '<span class="tag tag-muted">Sold out</span>';
    if (product.madeToOrder) return '<span class="tag tag-dark">Made to order</span>';
    if (product.comparePrice) return '<span class="tag tag-sale">Sale</span>';
    if (product.featured) return '<span class="tag">Bestseller</span>';
    return "";
  }

  function priceHtml(product) {
    const compare = product.comparePrice ? ` <s class="compare-price">${formatPrice(product.comparePrice)}</s>` : "";
    return `<strong class="price">${formatPrice(product.price)}</strong>${compare}`;
  }

  function productCard(product, { eager = false } = {}) {
    const url = productUrl(product);
    const name = escapeHtml(product.name);
    let action;
    if (isSoldOut(product)) action = `<button class="add-button" type="button" disabled>Sold out</button>`;
    else if (needsOptions(product)) action = `<a class="add-button" href="${url}">Choose options <span>→</span></a>`;
    else action = `<button class="add-button" type="button" data-add="${escapeHtml(product.id)}">Add to bag <span>+</span></button>`;
    return `<article class="product-card">
      <a class="product-image" href="${url}" aria-label="${name}">${productTag(product)}<img ${imageAttributes(product.image, { eager })} alt="${name}" /></a>
      <div class="product-info"><div><h3><a href="${url}">${name}</a></h3><p>${escapeHtml(product.category || "")}</p></div><div class="price-block">${priceHtml(product)}</div></div>
      ${action}
    </article>`;
  }

  function skeletonCards(count = 3) {
    return Array.from({ length: count }, () => '<div class="product-card skeleton" aria-hidden="true"><div class="product-image"></div><div class="skeleton-line"></div><div class="skeleton-line short"></div></div>').join("");
  }

  /** Wires "Add to bag" buttons on product cards. `getProducts` returns the list the cards were rendered from. */
  function bindQuickAdd(container, getProducts) {
    container.addEventListener("click", (event) => {
      const button = event.target.closest("[data-add]");
      if (!button) return;
      const product = getProducts().find((item) => item.id === button.dataset.add);
      if (!product) return;
      const options = { colour: product.colours?.[0] || "", size: product.sizes?.[0] || "" };
      const result = Bag.add(product, 1, options);
      const message = result.added ? `${product.name} added to your bag` : `Your bag already has all ${maxQuantity(product)} we have of ${product.name}`;
      showToast(message, { href: "/cart", label: "View bag" });
    });
  }

  // ---------- bag ----------
  const Bag = (() => {
    const listeners = new Set();

    function read() {
      try {
        const lines = JSON.parse(localStorage.getItem(BAG_KEY) || "[]");
        return Array.isArray(lines) ? lines.filter((line) => line && line.key && line.productId && Number.isInteger(line.quantity) && line.quantity > 0) : [];
      } catch {
        return [];
      }
    }

    function write(lines) {
      try {
        localStorage.setItem(BAG_KEY, JSON.stringify(lines));
      } catch {
        // Storage can be full or blocked (private browsing); the bag still works for this page view.
      }
      listeners.forEach((listener) => listener(lines));
    }

    /** Lines with the same product, options and personalisation are merged into one. */
    const lineKey = (productId, options, customization) => JSON.stringify([productId, options.colour || "", options.size || "", customization.nameText || "", customization.giftMessage || "", customization.instructions || ""]);

    function add(product, quantity, options = {}, customization = {}) {
      const lines = read();
      const key = lineKey(product.id, options, customization);
      const limit = maxQuantity(product);
      // Stock is shared by every line of the same product.
      const elsewhere = lines.filter((line) => line.productId === product.id && line.key !== key).reduce((total, line) => total + line.quantity, 0);
      const existing = lines.find((line) => line.key === key);
      const wanted = (existing?.quantity || 0) + quantity;
      const allowed = Math.min(wanted, (product.madeToOrder ? MAX_QUANTITY : limit - elsewhere), MAX_QUANTITY);
      if (allowed <= (existing?.quantity || 0)) return { added: 0, capped: true, lines };
      const snapshot = { productId: product.id, slug: product.slug, name: product.name, image: product.image, price: product.price, madeToOrder: Boolean(product.madeToOrder) };
      if (existing) Object.assign(existing, snapshot, { quantity: allowed });
      else lines.push({ key, ...snapshot, quantity: allowed, colour: options.colour || "", size: options.size || "", customization });
      write(lines);
      return { added: allowed - (existing?.quantity || 0), capped: allowed < wanted, lines };
    }

    function setQuantity(key, quantity) {
      const lines = read();
      const line = lines.find((item) => item.key === key);
      if (!line) return lines;
      line.quantity = Math.max(1, Math.min(MAX_QUANTITY, quantity));
      write(lines);
      return lines;
    }

    function remove(key) {
      const lines = read().filter((line) => line.key !== key);
      write(lines);
      return lines;
    }

    const count = (lines = read()) => lines.reduce((total, line) => total + line.quantity, 0);

    /** The bag in the shape POST /api/orders expects. Prices are never sent: the server sets them. */
    const toOrderItems = (lines = read()) =>
      lines
        .filter((line) => !line.unavailable)
        .map((line) => ({
          productId: line.productId,
          quantity: line.quantity,
          customization: { ...line.customization, ...(line.colour ? { colour: line.colour } : {}), ...(line.size ? { size: line.size } : {}) },
        }));

    return { read, write, add, setQuantity, remove, count, toOrderItems, onChange: (listener) => listeners.add(listener) };
  })();

  // ---------- bag checks shared by the bag and checkout pages ----------
  /** Refreshes saved lines from the live catalogue and caps quantities to the stock left. */
  function reconcile(lines, productsById) {
    const notes = [];
    const used = new Map();
    let changed = false;
    for (const line of lines) {
      const product = productsById.get(line.productId);
      if (!product) {
        if (!line.unavailable) changed = true;
        line.unavailable = true;
        continue;
      }
      if (line.unavailable) changed = true;
      delete line.unavailable;
      if (line.price !== product.price) {
        notes.push(`The price of ${product.name} is now ${formatPrice(product.price)}.`);
        changed = true;
      }
      Object.assign(line, { name: product.name, slug: product.slug, image: product.image, price: product.price, madeToOrder: Boolean(product.madeToOrder) });
      // Stock is shared by every line of the same product.
      const left = maxQuantity(product) - (used.get(product.id) || 0);
      if (line.quantity > left) {
        notes.push(left > 0 ? `We have only ${maxQuantity(product)} of ${product.name} left, so we updated your bag.` : `${product.name} has sold out.`);
        line.quantity = Math.max(0, left);
        changed = true;
      }
      used.set(product.id, (used.get(product.id) || 0) + line.quantity);
    }
    const kept = lines.filter((line) => line.unavailable || line.quantity > 0);
    if (changed || kept.length !== lines.length) Bag.write(kept);
    return { lines: kept, notes };
  }

  /** Loads live products and settings, and brings the saved bag up to date with them. */
  async function checkBag() {
    const [{ products }, { settings }] = await Promise.all([api("/products"), api("/settings")]);
    const productsById = new Map(products.map((product) => [product.id, product]));
    return { ...reconcile(Bag.read(), productsById), productsById, settings };
  }

  /** Same rule as the server's deliveryCharge(); the server's figure is the one that is charged. */
  function bagTotals(lines, settings) {
    const subtotal = lines.filter((line) => !line.unavailable).reduce((total, line) => total + line.price * line.quantity, 0);
    const threshold = settings.freeDeliveryThreshold === null || settings.freeDeliveryThreshold === undefined ? null : Number(settings.freeDeliveryThreshold);
    const delivery = threshold !== null && subtotal >= threshold ? 0 : Number(settings.deliveryCharge || 0);
    return { subtotal, delivery, total: subtotal + delivery, freeDeliveryGap: threshold !== null && subtotal < threshold ? threshold - subtotal : 0 };
  }

  function lineDetails(line) {
    const details = [];
    if (line.colour) details.push(`Colour: ${escapeHtml(line.colour)}`);
    if (line.size) details.push(`Size: ${escapeHtml(line.size)}`);
    if (line.customization?.nameText) details.push(`Name: “${escapeHtml(line.customization.nameText)}”`);
    if (line.customization?.giftMessage) details.push(`Gift message: “${escapeHtml(line.customization.giftMessage)}”`);
    if (line.customization?.instructions) details.push(`Note: ${escapeHtml(line.customization.instructions)}`);
    return details.length ? `<ul class="line-details">${details.map((item) => `<li>${item}</li>`).join("")}</ul>` : "";
  }


  // ---------- page chrome ----------
  let toastTimer;
  function showToast(message, link) {
    const toast = document.querySelector(".toast");
    if (!toast) return;
    toast.innerHTML = `<span>${escapeHtml(message)}</span>${link ? ` <a href="${escapeHtml(link.href)}">${escapeHtml(link.label)}</a>` : ""}`;
    toast.classList.add("show");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove("show"), 3200);
  }

  function updateBagCount() {
    const count = Bag.count();
    document.querySelectorAll(".cart-count").forEach((element) => {
      element.textContent = count;
    });
    document.querySelectorAll(".cart-button").forEach((element) => element.setAttribute("aria-label", `Bag, ${count} item${count === 1 ? "" : "s"}`));
  }

  // ---------- WhatsApp ----------
  const whatsappUrl = (text = "") => `https://wa.me/${WHATSAPP_NUMBER}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
  const DEFAULT_WHATSAPP_MESSAGE = "Hi Kalakari Creation, I have a question.";
  // Checkout and the confirmation page have their own WhatsApp links, and the button would sit over "Place order".
  const NO_FLOATING_WHATSAPP = ["checkout", "order"];

  /** The round "Chat on WhatsApp" button in the corner of every shop page. */
  function mountWhatsApp() {
    if (NO_FLOATING_WHATSAPP.includes(document.body.dataset.page) || document.querySelector(".whatsapp-float")) return;
    const link = document.createElement("a");
    link.className = "whatsapp-float";
    link.href = whatsappUrl(DEFAULT_WHATSAPP_MESSAGE);
    link.target = "_blank";
    link.rel = "noopener";
    link.setAttribute("aria-label", "Chat with us on WhatsApp");
    link.innerHTML =
      '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false"><path fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" d="M12 3.2a8.8 8.8 0 0 0-7.6 13.2L3.2 20.8l4.5-1.2A8.8 8.8 0 1 0 12 3.2Z"/><path fill="currentColor" d="M9.2 7.6c.3 0 .5 0 .7.5l.8 1.8c.1.3 0 .5-.1.7l-.5.6c-.1.2-.2.3 0 .6a6.6 6.6 0 0 0 3 2.6c.3.1.4.1.6-.1l.7-.8c.2-.2.4-.3.6-.2l1.8.9c.3.1.4.2.4.4 0 .6-.2 1.4-.9 1.8-.7.4-1.6.6-3.6-.3a9.3 9.3 0 0 1-4.1-3.8c-.6-1-.8-2-.4-2.9.3-.8.8-1.1 1-1.1Z"/></svg><span class="whatsapp-label" aria-hidden="true">WhatsApp</span>';
    document.body.appendChild(link);
    document.body.classList.add("has-whatsapp");
  }

  /** Pages can pre-fill the WhatsApp message, e.g. with the product being looked at. */
  function setWhatsAppMessage(text) {
    const link = document.querySelector(".whatsapp-float");
    if (link) link.href = whatsappUrl(text || DEFAULT_WHATSAPP_MESSAGE);
  }

  function initHeader() {
    updateBagCount();
    Bag.onChange(updateBagCount);
    // Another tab changed the bag.
    window.addEventListener("storage", (event) => {
      if (event.key === BAG_KEY) updateBagCount();
    });

    const menuButton = document.querySelector('[data-action="menu"]');
    const nav = document.querySelector(".site-nav");
    if (menuButton && nav) {
      const setOpen = (open) => {
        nav.classList.toggle("open", open);
        menuButton.setAttribute("aria-expanded", String(open));
        document.body.classList.toggle("menu-open", open);
      };
      menuButton.addEventListener("click", () => setOpen(!nav.classList.contains("open")));
      nav.addEventListener("click", (event) => {
        if (event.target.closest("a")) setOpen(false);
      });
      document.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && nav.classList.contains("open")) {
          setOpen(false);
          menuButton.focus();
        }
      });
    }

    const page = document.body.dataset.page;
    document.querySelectorAll(".site-nav a[data-nav]").forEach((link) => {
      if (link.dataset.nav === page) link.setAttribute("aria-current", "page");
    });
  }

  // Broken product images fall back to a plain placeholder instead of the browser's broken-image icon.
  document.addEventListener(
    "error",
    (event) => {
      const image = event.target;
      if (image instanceof HTMLImageElement && image.src !== PLACEHOLDER_IMAGE) {
        image.removeAttribute("srcset");
        image.src = PLACEHOLDER_IMAGE;
      }
    },
    true,
  );

  document.addEventListener("DOMContentLoaded", () => {
    initHeader();
    mountWhatsApp();
  });

  return { checkBag, bagTotals, lineDetails, reconcile, api, escapeHtml, formatPrice, imageAttributes, safeImage, productCard, skeletonCards, bindQuickAdd, productUrl, priceHtml, productTag, isSoldOut, needsOptions, maxQuantity, Bag, showToast, PLACEHOLDER_IMAGE, whatsappUrl, setWhatsAppMessage };
})();

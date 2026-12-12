const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFile(path.join(root, file), "utf8");

const PAGES = { "frontend/index.html": "home", "frontend/shop.html": "shop", "frontend/product.html": "product", "frontend/cart.html": "cart", "frontend/checkout.html": "checkout", "frontend/order-confirmed.html": "order" };

test("every storefront page loads the shared script, its own script and absolute asset paths", async () => {
  for (const [file, script] of Object.entries(PAGES)) {
    const html = await read(file);
    assert.match(html, /href="\/css\/styles\.css"/, file);
    assert.match(html, /<script src="\/js\/app\.js"><\/script>\s*<script src="\/js\/[a-z]+\.js"><\/script>/, file);
    assert.match(html, new RegExp(`src="/js/${script}\\.js"`), file);
    assert.match(html, /<a class="cart-button" href="\/cart"/, file);
    assert.match(html, /<main id="main"/, file);
    assert.doesNotMatch(html, /\.\/(css|js)\//, `${file} uses a relative asset path, which breaks under /product/<slug>`);
  }
  await fs.access(path.join(root, "frontend/404.html"));
});

test("every page has a favicon; private pages are kept out of search engines", async () => {
  for (const file of [...Object.keys(PAGES), "frontend/about.html", "frontend/contact.html", "frontend/404.html", "frontend/admin/index.html"]) {
    const html = await read(file);
    assert.match(html, /<link rel="icon" href="\/favicon\.svg"/, file);
    assert.equal((html.match(/<title>/g) || []).length, 1, file);
    if (!file.includes("admin")) assert.match(html, /<meta name="description" content="[^"]{20,}"/, file);
  }
  for (const file of ["frontend/cart.html", "frontend/checkout.html", "frontend/order-confirmed.html", "frontend/404.html"]) assert.match(await read(file), /name="robots" content="noindex/, file);
});

test("every shop page links to the About and Contact pages in its header and footer", async () => {
  for (const file of [...Object.keys(PAGES), "frontend/about.html", "frontend/contact.html", "frontend/404.html"]) {
    const html = await read(file);
    assert.match(html, /<a data-nav="about" href="\/about">Our story<\/a>/, file);
    assert.match(html, /<a data-nav="contact" href="\/contact">Contact<\/a>/, file);
    assert.match(html, /<footer[\s\S]*href="\/contact"/, file);
    assert.match(html, /<script src="\/js\/app\.js"><\/script>/, file);
  }
  const contact = await read("frontend/contact.html");
  assert.match(contact, /href="https:\/\/wa\.me\/918770554290/);
  assert.match(contact, /mailto:/);
  assert.match(await read("frontend/js/app.js"), /const WHATSAPP_NUMBER = "918770554290"/);
});

test("product page offers Buy now next to Add to bag", async () => {
  const script = await read("frontend/js/product.js");
  assert.match(script, /name="intent" value="buy"/);
  assert.match(script, /submitter\?\.value === "buy"/);
  assert.match(script, /location\.href = "\/checkout"/);
});

test("home page has link-preview tags and valid store details for search engines", async () => {
  const html = await read("frontend/index.html");
  for (const property of ["og:title", "og:description", "og:image", "og:type"]) assert.match(html, new RegExp(`property="${property}"`), property);
  const data = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  assert.equal(data["@type"], "Store");
  assert.equal(data.address.addressLocality, "Jabalpur");
});

test("home page keeps its story, process and contact sections", async () => {
  const html = await read("frontend/index.html");
  for (const id of ["story", "process", "contact", "category-list", "featured-products"]) assert.match(html, new RegExp(`id="${id}"`));
});

test("checkout collects every field the handoff requires, with labels", async () => {
  const html = await read("frontend/checkout.html");
  for (const name of ["name", "phone", "email", "address", "city", "pincode", "state", "notes"]) {
    assert.match(html, new RegExp(`id="field-${name}" name="${name}"`), name);
  }
  for (const name of ["name", "phone", "email", "address", "city", "pincode", "state"]) {
    assert.match(html, new RegExp(`<label for="field-${name}">`), `${name} has a label`);
  }
  assert.match(html, /name="paymentMethod" value="cod" checked/);
  assert.doesNotMatch(html, /value="upi"/, "UPI is added only when a UPI ID is configured");
  assert.match(html, /<option>Madhya Pradesh<\/option>/);
  assert.match(html, /name="robots" content="noindex"/);
});

test("checkout totals use the same delivery rule as the server", async () => {
  const { Kalakari } = await loadStorefront();
  const lines = [{ price: 600, quantity: 2 }, { price: 999, quantity: 1, unavailable: true }];
  assert.deepEqual({ ...Kalakari.bagTotals(lines, { deliveryCharge: 100, freeDeliveryThreshold: null }) }, { subtotal: 1200, delivery: 100, total: 1300, freeDeliveryGap: 0 });
  assert.deepEqual({ ...Kalakari.bagTotals(lines, { deliveryCharge: 100, freeDeliveryThreshold: 1500 }) }, { subtotal: 1200, delivery: 100, total: 1300, freeDeliveryGap: 300 });
  assert.deepEqual({ ...Kalakari.bagTotals(lines, { deliveryCharge: 100, freeDeliveryThreshold: 1200 }) }, { subtotal: 1200, delivery: 0, total: 1200, freeDeliveryGap: 0 });
});

test("admin loads every screen and keeps the product form's fields", async () => {
  const html = await read("frontend/admin/index.html");
  assert.match(html, /id="login-form"/);
  assert.match(html, /id="reset-form"/);
  assert.match(html, /name="robots" content="noindex, nofollow"/);
  const screens = ["core", "dashboard", "orders", "products", "categories", "customers", "settings"];
  for (const screen of screens) assert.match(html, new RegExp(`src="/admin/js/${screen}\\.js"`), screen);
  assert.ok(html.indexOf("/admin/js/core.js") < html.indexOf("/admin/js/dashboard.js"), "core.js loads first");
  for (const nav of ["#/orders", "#/products", "#/categories", "#/customers", "#/settings"]) assert.match(html, new RegExp(`href="${nav}"`));

  const core = await read("frontend/admin/js/core.js");
  assert.match(core, /\/auth\/login/);
  assert.match(core, /\/auth\/refresh/);
  assert.match(core, /type"\) === "recovery"/);
  const products = await read("frontend/admin/js/products.js");
  for (const field of ["product-name", "product-category", "product-price", "product-sale", "product-stock", "product-colours", "product-sizes", "product-sku", "product-slug", "image-file"]) {
    assert.match(products, new RegExp(`id="${field}"`), field);
  }
});

/** Runs frontend/js/app.js in a minimal fake browser and returns its Kalakari namespace. */
async function loadStorefront() {
  const store = new Map();
  const context = {
    localStorage: { getItem: (key) => (store.has(key) ? store.get(key) : null), setItem: (key, value) => store.set(key, String(value)) },
    document: { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] },
    window: { addEventListener() {}, setTimeout, clearTimeout },
    HTMLImageElement: class {},
    URL,
    console,
  };
  vm.createContext(context);
  vm.runInContext(`${await read("frontend/js/app.js")}\nthis.Kalakari = Kalakari;`, context);
  return { Kalakari: context.Kalakari, store };
}

const product = (overrides = {}) => ({ id: "rose-box", slug: "rose-box", name: "Rose Box", price: 1200, stock: 3, madeToOrder: false, image: "", ...overrides });

test("bag merges identical lines and keeps personalised ones apart", async () => {
  const { Kalakari } = await loadStorefront();
  const { Bag } = Kalakari;
  Bag.add(product(), 1, { colour: "Pink" });
  Bag.add(product(), 1, { colour: "Pink" });
  Bag.add(product(), 1, { colour: "Pink" }, { giftMessage: "For Asha" });
  const lines = Bag.read();
  assert.equal(lines.length, 2);
  assert.equal(lines[0].quantity, 2);
  assert.equal(Bag.count(), 3);
});

test("bag never holds more than the stock, across all lines of a product", async () => {
  const { Kalakari } = await loadStorefront();
  const { Bag } = Kalakari;
  assert.equal(Bag.add(product(), 2).added, 2);
  const second = Bag.add(product(), 5, {}, { nameText: "Meera" });
  assert.equal(second.added, 1);
  assert.equal(second.capped, true);
  assert.equal(Bag.add(product(), 1, {}, { nameText: "Riya" }).added, 0);
  assert.equal(Bag.count(), 3);
  assert.equal(Bag.add(product({ id: "letter", madeToOrder: true, stock: 0 }), 10).added, 10);
  assert.equal(Bag.add(product({ id: "sold", stock: 0 }), 1).added, 0);
});

test("bag converts to the order API shape without prices", async () => {
  const { Kalakari } = await loadStorefront();
  const { Bag } = Kalakari;
  Bag.add(product(), 2, { colour: "Pink", size: "Large" }, { giftMessage: "Happy birthday" });
  assert.deepEqual(JSON.parse(JSON.stringify(Bag.toOrderItems())), [
    { productId: "rose-box", quantity: 2, customization: { giftMessage: "Happy birthday", colour: "Pink", size: "Large" } },
  ]);
});

test("bag survives corrupted storage", async () => {
  const { Kalakari, store } = await loadStorefront();
  store.set("kalakari-bag-v1", "{not json");
  assert.equal(Kalakari.Bag.read().length, 0);
  store.set("kalakari-bag-v1", JSON.stringify([{ productId: "x", quantity: -2, key: "a" }, null, { productId: "z", quantity: 1 }, { productId: "y", quantity: 1, key: "k" }]));
  assert.equal(Kalakari.Bag.read().length, 1);
});

test("product cards escape text and refuse unsafe image URLs", async () => {
  const { Kalakari } = await loadStorefront();
  const html = Kalakari.productCard(product({ name: '<img src=x onerror="alert(1)">', category: "<b>x</b>", image: "javascript:alert(1)" }));
  assert.doesNotMatch(html, /<img src=x/);
  assert.doesNotMatch(html, /<b>x<\/b>/);
  assert.doesNotMatch(html, /javascript:/);
  assert.equal(Kalakari.safeImage("https://example.com/a.jpg"), "https://example.com/a.jpg");
  assert.equal(Kalakari.safeImage("/images/a.jpg"), "/images/a.jpg");
  assert.equal(Kalakari.safeImage("//evil.example/a.jpg"), "");
  assert.equal(Kalakari.safeImage("http://example.com/a.jpg"), "");
});

test("product cards send products with choices to the product page", async () => {
  const { Kalakari } = await loadStorefront();
  assert.match(Kalakari.productCard(product()), /data-add="rose-box"/);
  assert.match(Kalakari.productCard(product({ colours: ["Pink", "White"] })), /href="\/product\/rose-box">Choose options/);
  assert.match(Kalakari.productCard(product({ customizable: true })), /Choose options/);
  assert.match(Kalakari.productCard(product({ stock: 0 })), /disabled>Sold out/);
});

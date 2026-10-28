const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");

const root = path.join(__dirname, "..");

test("storefront references its styles and behavior", async () => {
  const html = await fs.readFile(path.join(root, "frontend/index.html"), "utf8");
  assert.match(html, /css\/styles\.css/);
  assert.match(html, /js\/app\.js/);
  assert.match(html, /id="shop"/);
  assert.match(html, /id="contact"/);
});

test("admin provides authentication and complete product properties", async () => {
  const html = await fs.readFile(path.join(root, "frontend/admin/index.html"), "utf8");
  assert.match(html, /id="login-form"/);
  assert.match(html, /id="product-form"/);
  assert.match(html, /id="product-colours"/);
  assert.match(html, /id="product-sizes"/);
  assert.match(html, /id="product-stock"/);
  assert.match(html, /admin\.js/);
});

test("frontend scripts are present and use the testing API contract", async () => {
  const storefrontScript = await fs.readFile(path.join(root, "frontend/js/app.js"), "utf8");
  const adminScript = await fs.readFile(path.join(root, "frontend/admin/admin.js"), "utf8");
  assert.match(storefrontScript, /API_BASE/);
  assert.match(storefrontScript, /products/);
  assert.match(adminScript, /\/auth\/login/);
  assert.match(adminScript, /\/products/);
  assert.match(adminScript, /TOKEN_KEY/);
});

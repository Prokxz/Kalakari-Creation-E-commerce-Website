// Search and sharing: server-rendered product pages, robots.txt, sitemap.xml and the security headers.
const test = require("node:test");
const assert = require("node:assert/strict");
const { startServer, ADMIN } = require("./helpers");

let app;
let token;

test.before(async () => {
  app = await startServer();
  token = (await app.request("POST", "/api/auth/login", ADMIN)).body.token;
});

test.after(() => {
  delete process.env.ALLOW_INDEXING;
  delete process.env.SITE_URL;
  return app.stop();
});

const jsonLd = (html) => [...html.matchAll(/<script type="application\/ld\+json" data-seo>([\s\S]*?)<\/script>/g)].map((match) => JSON.parse(match[1]));

test("product pages carry their own title, description, canonical URL, preview tags and structured data", async () => {
  const page = await app.request("GET", "/product/forever-bloom-box");
  assert.equal(page.status, 200);
  assert.match(page.body, /<title>Forever Bloom Box \| Kalakari Creation<\/title>/);
  assert.match(page.body, new RegExp(`<link rel="canonical" href="${app.baseUrl}/product/forever-bloom-box" />`));
  assert.match(page.body, /<meta property="og:type" content="product" \/>/);
  assert.match(page.body, /<meta property="og:image" content="https:\/\/images\.unsplash\.com\//);
  assert.match(page.body, /<meta property="product:price:currency" content="INR" \/>/);
  assert.match(page.body, /js\/product\.js/);
  assert.equal((page.body.match(/<title>/g) || []).length, 1);
  assert.equal((page.body.match(/name="description"/g) || []).length, 1);
  const [product, breadcrumb] = jsonLd(page.body);
  assert.equal(product["@type"], "Product");
  assert.equal(product.offers.priceCurrency, "INR");
  assert.equal(product.offers.availability, "https://schema.org/InStock");
  assert.equal(breadcrumb["@type"], "BreadcrumbList");
  assert.equal(breadcrumb.itemListElement.length, 3);
  assert.match(page.headers.get("cache-control"), /s-maxage=300/);
});

test("product text is escaped in the page head", async () => {
  const created = await app.request(
    "POST",
    "/api/products",
    { name: 'Bloom "Deluxe" <b>', slug: "escape-test", category: "Preserved flowers", price: 500, stock: 1, description: "Pretty </script><script>alert(1)</script> & sweet" },
    token,
  );
  assert.equal(created.status, 201);
  const page = await app.request("GET", "/product/escape-test");
  assert.doesNotMatch(page.body, /<script>alert/);
  assert.match(page.body, /<title>Bloom &quot;Deluxe&quot; &lt;b&gt; \| Kalakari Creation<\/title>/);
  assert.equal(jsonLd(page.body)[0].description, "Pretty </script><script>alert(1)</script> & sweet");
});

test("unknown and hidden products return the not-found page with a 404", async () => {
  const missing = await app.request("GET", "/product/no-such-thing");
  assert.equal(missing.status, 404);
  assert.match(missing.body, /This page wandered off/);
  const hidden = await app.request("POST", "/api/products", { name: "Hidden Bloom", slug: "hidden-bloom", category: "Preserved flowers", price: 500, stock: 1, active: false }, token);
  assert.equal(hidden.status, 201);
  assert.equal((await app.request("GET", "/product/hidden-bloom")).status, 404);
  assert.equal((await app.request("GET", "/product/bad%20slug!")).status, 404);
});

test("a forged Host header never reaches the page; SITE_URL wins when set", async () => {
  const forged = await fetch(`${app.baseUrl}/product/forever-bloom-box`, { headers: { "x-forwarded-host": 'evil.example"><script>' } });
  const html = await forged.text();
  assert.doesNotMatch(html, /evil\.example/);
  process.env.SITE_URL = "https://kalakari.example";
  const page = await app.request("GET", "/product/forever-bloom-box");
  assert.match(page.body, /<link rel="canonical" href="https:\/\/kalakari\.example\/product\/forever-bloom-box" \/>/);
  delete process.env.SITE_URL;
});

test("robots.txt keeps search engines out unless ALLOW_INDEXING=true", async () => {
  const closed = await app.request("GET", "/robots.txt");
  assert.equal(closed.status, 200);
  assert.match(closed.body, /^Disallow: \/$/m);
  assert.equal(closed.headers.get("x-robots-tag"), "noindex");
  assert.equal((await app.request("GET", "/product/forever-bloom-box")).headers.get("x-robots-tag"), "noindex");

  process.env.ALLOW_INDEXING = "true";
  const open = await app.request("GET", "/robots.txt");
  assert.doesNotMatch(open.body, /^Disallow: \/$/m);
  assert.match(open.body, /^Disallow: \/admin\/$/m);
  assert.match(open.body, /^Disallow: \/checkout$/m);
  assert.match(open.body, new RegExp(`^Sitemap: ${app.baseUrl}/sitemap.xml$`, "m"));
  assert.equal(open.headers.get("x-robots-tag"), null);
  delete process.env.ALLOW_INDEXING;
});

test("the sitemap lists home, shop, visible categories and visible products only", async () => {
  const sitemap = await app.request("GET", "/sitemap.xml");
  assert.equal(sitemap.status, 200);
  assert.match(sitemap.headers.get("content-type"), /application\/xml/);
  const urls = [...sitemap.body.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
  assert.ok(urls.includes(`${app.baseUrl}/`));
  assert.ok(urls.includes(`${app.baseUrl}/shop`));
  assert.ok(urls.includes(`${app.baseUrl}/about`));
  assert.ok(urls.includes(`${app.baseUrl}/contact`));
  assert.ok(urls.includes(`${app.baseUrl}/shop?category=preserved-flowers`));
  assert.ok(urls.includes(`${app.baseUrl}/product/forever-bloom-box`));
  assert.ok(!urls.some((url) => url.includes("hidden-bloom")));
  assert.match(sitemap.body, /<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/);
});

test("every response carries the security headers and content security policy", async () => {
  for (const route of ["/", "/shop", "/product/forever-bloom-box", "/api/health", "/admin/"]) {
    const response = await fetch(`${app.baseUrl}${route}`);
    const csp = response.headers.get("content-security-policy") || "";
    assert.match(csp, /script-src 'self'(;|$)/, route);
    assert.match(csp, /frame-ancestors 'none'/, route);
    assert.equal(response.headers.get("x-content-type-options"), "nosniff", route);
  }
});

test("photo uploads can include a small copy next to the full-size photo", async () => {
  const upload = await app.request("POST", "/api/admin/uploads", { contentType: "image/webp", size: 4, thumbnail: true }, token);
  assert.equal(upload.status, 201);
  assert.equal(upload.body.thumbnail.publicUrl, upload.body.publicUrl.replace(/\.webp$/, "-sm.webp"));
  const put = await fetch(`${app.baseUrl}${upload.body.thumbnail.uploadUrl}`, { method: "PUT", headers: { authorization: `Bearer ${token}` }, body: Buffer.from("RIFF") });
  assert.equal(put.status, 201);
  assert.equal((await fetch(`${app.baseUrl}${upload.body.thumbnail.publicUrl}`)).status, 200);
});

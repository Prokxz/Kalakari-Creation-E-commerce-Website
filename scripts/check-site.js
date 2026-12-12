// Checks a deployed site: node scripts/check-site.js https://<site> [--production]
// Read-only: it places no orders and changes nothing. Exits with 1 if any check fails.
const SAMPLE_SLUGS = ["forever-bloom-box", "the-celebration-hamper", "the-petal-letter"];

async function checkSite(baseUrl, { production = false, fetchImpl = fetch } = {}) {
  const origin = new URL(baseUrl).origin;
  const results = [];
  const record = (name, level, detail = "") => results.push({ name, level, detail });
  const pass = (name, detail) => record(name, "pass", detail);
  const fail = (name, detail) => record(name, "fail", detail);
  const warn = (name, detail) => record(name, "warn", detail);
  const get = async (path, options = {}) => {
    const response = await fetchImpl(`${origin}${path}`, { redirect: "manual", ...options });
    return { status: response.status, headers: response.headers, text: await response.text() };
  };
  const json = (text) => {
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  };
  const step = async (name, run) => {
    try {
      await run();
    } catch (caught) {
      fail(name, `could not check: ${caught.message}`);
    }
  };

  const local = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
  if (origin.startsWith("https://")) pass("HTTPS");
  else if (local) warn("HTTPS", "local address, not checked");
  else fail("HTTPS", "the site must be served over https://");

  await step("API and database", async () => {
    const health = await get("/api/health");
    const body = json(health.text);
    if (health.status !== 200 || !body?.ok) return fail("API and database", `GET /api/health returned ${health.status}`);
    if (body.mode !== "supabase") return fail("API and database", `running on the "${body.mode}" store, not Supabase`);
    pass("API and database", "Supabase");
  });

  await step("Security headers", async () => {
    const home = await get("/");
    const csp = home.headers.get("content-security-policy") || "";
    const missing = [
      [/script-src 'self'/.test(csp), "content security policy"],
      [/frame-ancestors 'none'/.test(csp), "frame-ancestors"],
      [home.headers.get("x-content-type-options") === "nosniff", "X-Content-Type-Options"],
      [Boolean(home.headers.get("referrer-policy")), "Referrer-Policy"],
    ]
      .filter(([present]) => !present)
      .map(([, label]) => label);
    if (home.status !== 200) fail("Home page", `returned ${home.status}`);
    else pass("Home page");
    if (missing.length) fail("Security headers", `missing: ${missing.join(", ")}`);
    else pass("Security headers");
    if (production && /images\.unsplash\.com/.test(home.text)) warn("Home photos", "the home page still uses Unsplash stock photos");
  });

  await step("Search engines (robots.txt)", async () => {
    const robots = await get("/robots.txt");
    const closed = /^Disallow: \/\s*$/m.test(robots.text);
    if (robots.status !== 200) return fail("Search engines (robots.txt)", `returned ${robots.status}`);
    if (production && closed) return fail("Search engines (robots.txt)", "search engines are blocked: set ALLOW_INDEXING=true on production");
    if (!production && !closed) return fail("Search engines (robots.txt)", "this is not production but search engines are allowed: remove ALLOW_INDEXING");
    if (production && !robots.text.includes(`Sitemap: ${origin}/sitemap.xml`)) return fail("Search engines (robots.txt)", `the sitemap line doesn't point to ${origin}: check SITE_URL`);
    pass("Search engines (robots.txt)", production ? "open, with sitemap" : "closed (not production)");
  });

  await step("Sitemap", async () => {
    const sitemap = await get("/sitemap.xml");
    const urls = [...sitemap.text.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
    if (sitemap.status !== 200 || !urls.length) return fail("Sitemap", `returned ${sitemap.status} with ${urls.length} addresses`);
    const elsewhere = urls.filter((url) => !url.startsWith(`${origin}/`));
    if (elsewhere.length) return fail("Sitemap", `addresses point to another site (${new URL(elsewhere[0]).origin}): check SITE_URL`);
    pass("Sitemap", `${urls.length} addresses`);
  });

  let products = [];
  await step("Products", async () => {
    const list = await get("/api/products");
    products = json(list.text)?.products || [];
    if (list.status !== 200) return fail("Products", `GET /api/products returned ${list.status}`);
    if (!products.length) return (production ? fail : warn)("Products", "no products are in the shop");
    pass("Products", `${products.length} in the shop`);
    if (production) {
      const samples = products.filter((product) => SAMPLE_SLUGS.includes(product.slug));
      if (samples.length) fail("No sample products", `still in the shop: ${samples.map((product) => product.name).join(", ")}`);
      else pass("No sample products");
      const stock = products.filter((product) => /images\.unsplash\.com/.test(product.image || ""));
      if (stock.length) fail("Real product photos", `${stock.length} product(s) still use Unsplash stock photos`);
      const missing = products.filter((product) => !product.image);
      if (missing.length) warn("Real product photos", `${missing.length} product(s) have no photo: ${missing.map((product) => product.name).join(", ")}`);
      if (!stock.length && !missing.length) pass("Real product photos");
    }
  });

  await step("Product page", async () => {
    const product = products[0];
    if (!product) return warn("Product page", "no product to check");
    const page = await get(`/product/${encodeURIComponent(product.slug)}`);
    const canonical = `${origin}/product/${encodeURIComponent(product.slug)}`;
    const problems = [
      [page.status === 200, `status ${page.status}`],
      [page.text.includes(`<link rel="canonical" href="${canonical}" />`), `canonical is not ${canonical} (check SITE_URL)`],
      [/property="og:title"/.test(page.text), "no link-preview tags (is /product/<slug> reaching the API?)"],
      [/<script type="application\/ld\+json" data-seo>/.test(page.text), "no structured data"],
    ]
      .filter(([ok]) => !ok)
      .map(([, problem]) => problem);
    if (problems.length) return fail("Product page", `/product/${product.slug}: ${problems.join("; ")}`);
    if (!/property="og:image"/.test(page.text)) warn("Product page", `${product.name} has no photo, so link previews show no image`);
    else pass("Product page", `/product/${product.slug} has its preview tags and structured data`);
  });

  await step("Not-found pages", async () => {
    const product = await get("/product/no-such-product-check");
    const page = await get("/no-such-page-check");
    if (product.status !== 404 || page.status !== 404) return fail("Not-found pages", `unknown product returned ${product.status}, unknown page ${page.status}`);
    pass("Not-found pages");
  });

  await step("Admin is protected", async () => {
    const statuses = await Promise.all(["/api/orders", "/api/customers", "/api/admin/settings", "/api/admin/dashboard"].map(async (path) => [path, (await get(path)).status]));
    const open = statuses.filter(([, status]) => status !== 401);
    if (open.length) return fail("Admin is protected", open.map(([path, status]) => `${path} returned ${status}`).join("; "));
    const admin = await get("/admin/");
    if (admin.status !== 200) return fail("Admin is protected", `/admin/ returned ${admin.status}`);
    if (!/name="robots" content="noindex/.test(admin.text)) return fail("Admin is protected", "/admin/ is missing its noindex tag");
    pass("Admin is protected", "admin data needs a login; /admin/ is hidden from search engines");
  });

  await step("Shop settings", async () => {
    const settings = json((await get("/api/settings")).text)?.settings;
    if (!settings) return fail("Shop settings", "GET /api/settings failed");
    const delivery = `delivery ₹${settings.deliveryCharge}${settings.freeDeliveryThreshold ? `, free from ₹${settings.freeDeliveryThreshold}` : ", never free"}`;
    if (settings.upiId) warn("Shop settings", `${delivery}; UPI ID is "${settings.upiId}": confirm with the owner that this is exactly their UPI ID`);
    else pass("Shop settings", `${delivery}; UPI is off (cash on delivery only)`);
  });

  await step("Tab icon", async () => {
    const icon = await get("/favicon.svg");
    if (icon.status !== 200) return fail("Tab icon", `returned ${icon.status}`);
    pass("Tab icon");
  });

  return results;
}

async function main() {
  const args = process.argv.slice(2);
  const url = args.find((arg) => !arg.startsWith("--"));
  if (!url || !/^https?:\/\//.test(url)) {
    console.error("Usage: node scripts/check-site.js https://<site> [--production]");
    process.exit(2);
  }
  const production = args.includes("--production");
  console.log(`Checking ${url} as ${production ? "PRODUCTION" : "staging"}…\n`);
  const results = await checkSite(url, { production });
  const marks = { pass: "✔", warn: "!", fail: "✖" };
  for (const result of results) console.log(`${marks[result.level]} ${result.name}${result.detail ? ` — ${result.detail}` : ""}`);
  const failed = results.filter((result) => result.level === "fail").length;
  const warned = results.filter((result) => result.level === "warn").length;
  console.log(`\n${failed ? `${failed} failed` : "All checks passed"}${warned ? `, ${warned} to look at` : ""}.`);
  process.exit(failed ? 1 : 0);
}

if (require.main === module) main();

module.exports = { checkSite };

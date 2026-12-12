// The deployed-site checker (scripts/check-site.js), run against the local server.
const test = require("node:test");
const assert = require("node:assert/strict");
const { startServer } = require("./helpers");
const { checkSite } = require("../scripts/check-site");

let app;

test.before(async () => {
  app = await startServer();
});

test.after(() => {
  delete process.env.ALLOW_INDEXING;
  return app.stop();
});

const byName = (results) => Object.fromEntries(results.map((result) => [result.name, result]));

test("as staging, everything passes except the local testing store", async () => {
  const results = byName(await checkSite(app.baseUrl));
  assert.equal(results["API and database"].level, "fail");
  assert.match(results["API and database"].detail, /testing/);
  for (const name of ["Home page", "Security headers", "Search engines (robots.txt)", "Sitemap", "Products", "Product page", "Not-found pages", "Admin is protected", "Shop settings", "Tab icon"]) {
    assert.equal(results[name]?.level, "pass", `${name}: ${results[name]?.detail}`);
  }
  assert.equal(results.HTTPS.level, "warn");
});

test("as production, it catches closed robots.txt, sample products and stock photos", async () => {
  const closed = byName(await checkSite(app.baseUrl, { production: true }));
  assert.equal(closed["Search engines (robots.txt)"].level, "fail");
  assert.match(closed["Search engines (robots.txt)"].detail, /ALLOW_INDEXING=true/);
  assert.equal(closed["No sample products"].level, "fail");
  assert.equal(closed["Real product photos"].level, "fail");
  assert.equal(closed["Home photos"].level, "warn");

  process.env.ALLOW_INDEXING = "true";
  const open = byName(await checkSite(app.baseUrl, { production: true }));
  assert.equal(open["Search engines (robots.txt)"].level, "pass");
  delete process.env.ALLOW_INDEXING;

  // Staging must stay closed: allowing search engines there is a failure.
  process.env.ALLOW_INDEXING = "true";
  assert.equal(byName(await checkSite(app.baseUrl))["Search engines (robots.txt)"].level, "fail");
  delete process.env.ALLOW_INDEXING;
});

test("a UPI ID is flagged for the owner to confirm", async () => {
  await app.setSettings({ upiId: "kalakari-test@okaxis" });
  const results = byName(await checkSite(app.baseUrl));
  assert.equal(results["Shop settings"].level, "warn");
  assert.match(results["Shop settings"].detail, /kalakari-test@okaxis/);
});

// Search and sharing: product pages rendered with their own title, description, preview image and
// structured data (WhatsApp, Instagram and Facebook previews don't run JavaScript), plus robots.txt
// and sitemap.xml.
const fs = require("node:fs/promises");
const path = require("node:path");

const FRONTEND = path.join(__dirname, "..", "..", "frontend");
const SITE_NAME = "Kalakari Creation";

/** Search engines may index the site only where ALLOW_INDEXING=true (production). Staging and previews stay out of Google. */
const indexingAllowed = () => process.env.ALLOW_INDEXING === "true";

/** The site's address. SITE_URL wins; otherwise the request's own host (checked, so a forged Host header can't end up in the page). */
function siteOrigin(request) {
  const configured = String(process.env.SITE_URL || "").trim().replace(/\/+$/, "");
  if (/^https?:\/\/[a-z0-9.-]+(:\d+)?$/i.test(configured)) return configured;
  const host = String(request.headers["x-forwarded-host"] || request.headers.host || "").split(",")[0].trim();
  if (!/^[a-z0-9.-]+(:\d{1,5})?$/i.test(host)) return "";
  const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host);
  const proto = String(request.headers["x-forwarded-proto"] || (local ? "http" : "https")).split(",")[0].trim();
  return `${proto === "http" ? "http" : "https"}://${host}`;
}

const escapeHtml = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
/** JSON for a <script> block: "<" is escaped so text such as "</script>" in a description can't end the block. */
const jsonForScript = (value) => JSON.stringify(value).replace(/</g, "\\u003c");
const absolute = (origin, url) => {
  const value = String(url || "").trim();
  if (/^https:\/\//i.test(value)) return value;
  if (origin && /^\/(?!\/)/.test(value)) return `${origin}${value}`;
  return "";
};
const summary = (text, length = 155) => {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  return clean.length > length ? `${clean.slice(0, length - 1).replace(/\s+\S*$/, "")}…` : clean;
};

function send(response, status, type, body, cacheControl, extra = {}) {
  response.writeHead(status, { "content-type": type, "cache-control": cacheControl, ...(indexingAllowed() ? {} : { "x-robots-tag": "noindex" }), ...extra });
  response.end(body);
}

/** Replaces the page's <title> and description and adds the given tags before </head>. */
function withHead(html, { title, description, tags }) {
  return html
    .replace(/<title>[\s\S]*?<\/title>/, `<title>${escapeHtml(title)}</title>`)
    .replace(/<meta name="description" content="[^"]*" \/>/, `<meta name="description" content="${escapeHtml(description)}" />`)
    .replace("</head>", `${tags.map((tag) => `    ${tag}`).join("\n")}\n  </head>`);
}

function productStructuredData(product, { url, image, description, origin }) {
  const availability = product.madeToOrder ? "https://schema.org/PreOrder" : product.stock > 0 ? "https://schema.org/InStock" : "https://schema.org/OutOfStock";
  const productData = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name,
    description,
    ...(image ? { image } : {}),
    ...(product.sku ? { sku: product.sku } : {}),
    ...(product.category ? { category: product.category } : {}),
    brand: { "@type": "Brand", name: SITE_NAME },
    offers: {
      "@type": "Offer",
      url,
      priceCurrency: "INR",
      price: String(product.price),
      availability,
      itemCondition: "https://schema.org/NewCondition",
      seller: { "@type": "Organization", name: SITE_NAME },
    },
  };
  const crumbs = [
    { name: "Home", item: `${origin}/` },
    { name: "Shop", item: `${origin}/shop` },
    { name: product.name, item: url },
  ];
  const breadcrumb = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: crumbs.map((crumb, index) => ({ "@type": "ListItem", position: index + 1, ...crumb })),
  };
  return [productData, breadcrumb];
}

async function readPage(name) {
  return fs.readFile(path.join(FRONTEND, name), "utf8");
}

/** GET /product/<slug>: product.html with this product's title, description, canonical URL, preview tags and structured data. */
async function renderProduct(request, response, store, slug) {
  const template = await readPage("product.html");
  let product;
  try {
    product = /^[A-Za-z0-9-]{1,120}$/.test(slug) ? await store.getProduct(slug) : null;
  } catch (caught) {
    // If the database is unreachable, serve the plain page: its script shows a friendly error and retries.
    console.error(caught);
    return send(response, 200, "text/html; charset=utf-8", template, "no-store");
  }
  if (!product || product.active === false) {
    return send(response, 404, "text/html; charset=utf-8", await readPage("404.html"), "public, max-age=0, s-maxage=60");
  }

  const origin = siteOrigin(request);
  const url = `${origin}/product/${encodeURIComponent(product.slug)}`;
  const image = absolute(origin, product.image);
  const description = summary(product.description) || `${product.name}, handmade by ${SITE_NAME} in Jabalpur.`;
  const title = `${product.name} | ${SITE_NAME}`;
  const tags = [
    `<link rel="canonical" href="${escapeHtml(url)}" />`,
    `<meta property="og:site_name" content="${SITE_NAME}" />`,
    `<meta property="og:locale" content="en_IN" />`,
    `<meta property="og:type" content="product" />`,
    `<meta property="og:title" content="${escapeHtml(product.name)}" />`,
    `<meta property="og:description" content="${escapeHtml(description)}" />`,
    `<meta property="og:url" content="${escapeHtml(url)}" />`,
    ...(image ? [`<meta property="og:image" content="${escapeHtml(image)}" />`, `<meta property="og:image:alt" content="${escapeHtml(product.name)}" />`] : []),
    `<meta property="product:price:amount" content="${escapeHtml(product.price)}" />`,
    `<meta property="product:price:currency" content="INR" />`,
    `<meta name="twitter:card" content="${image ? "summary_large_image" : "summary"}" />`,
    ...productStructuredData(product, { url, image, description, origin }).map((data) => `<script type="application/ld+json" data-seo>${jsonForScript(data)}</script>`),
  ];
  // Product details change in the admin panel, so the CDN keeps a copy for 5 minutes at most.
  send(response, 200, "text/html; charset=utf-8", withHead(template, { title, description, tags }), "public, max-age=0, s-maxage=300, stale-while-revalidate=600");
}

/** GET /robots.txt */
function renderRobots(request, response) {
  const origin = siteOrigin(request);
  const body = indexingAllowed()
    ? ["User-agent: *", "Allow: /", "Disallow: /admin/", "Disallow: /api/", "Disallow: /cart", "Disallow: /checkout", "Disallow: /order-confirmed", "", ...(origin ? [`Sitemap: ${origin}/sitemap.xml`] : [])].join("\n")
    : ["# Not the live site: keep search engines out.", "User-agent: *", "Disallow: /"].join("\n");
  send(response, 200, "text/plain; charset=utf-8", `${body}\n`, "public, max-age=0, s-maxage=3600");
}

/** GET /sitemap.xml: home, shop, each visible category and each visible product. */
async function renderSitemap(request, response, store) {
  const origin = siteOrigin(request);
  const [categories, products] = await Promise.all([store.listCategories(), store.listProducts()]);
  const day = (value) => (value && !Number.isNaN(Date.parse(value)) ? new Date(value).toISOString().slice(0, 10) : "");
  const entries = [
    { loc: `${origin}/` },
    { loc: `${origin}/shop` },
    { loc: `${origin}/about` },
    { loc: `${origin}/contact` },
    ...categories.filter((category) => category.active !== false && category.slug).map((category) => ({ loc: `${origin}/shop?category=${encodeURIComponent(category.slug)}` })),
    ...products.filter((product) => product.active !== false && product.slug).map((product) => ({ loc: `${origin}/product/${encodeURIComponent(product.slug)}`, lastmod: day(product.updatedAt || product.createdAt) })),
  ];
  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...entries.map((entry) => `  <url><loc>${escapeHtml(entry.loc)}</loc>${entry.lastmod ? `<lastmod>${entry.lastmod}</lastmod>` : ""}</url>`),
    "</urlset>",
  ].join("\n");
  send(response, 200, "application/xml; charset=utf-8", `${xml}\n`, "public, max-age=0, s-maxage=3600");
}

module.exports = { renderProduct, renderRobots, renderSitemap, siteOrigin, indexingAllowed };

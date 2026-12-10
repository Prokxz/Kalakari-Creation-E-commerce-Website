// Local development server: serves frontend/ and the API on one origin, the same way Vercel does.
const http = require("node:http");
const fs = require("node:fs/promises");
const path = require("node:path");
const { handler } = require("../api/_lib/app");
const vercel = require("../vercel.json");

const FRONTEND = path.join(__dirname, "..", "frontend");
const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".avif": "image/avif", ".ico": "image/x-icon", ".txt": "text/plain; charset=utf-8", ".xml": "application/xml" };

// Images uploaded in the admin panel while using the JSON testing store.
const { uploadDir } = require("../api/_lib/store-json");

async function serveStatic(request, response) {
  let pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
  const media = pathname.match(/^\/media\/([0-9a-f-]{36}(?:-sm)?\.(jpg|png|webp|avif))$/);
  if (media) {
    try {
      const body = await fs.readFile(path.join(uploadDir(), media[1]));
      response.writeHead(200, { "content-type": TYPES[`.${media[2]}`], "cache-control": "public, max-age=31536000, immutable" });
      return response.end(body);
    } catch {
      response.writeHead(404).end();
      return;
    }
  }
  let file = path.normalize(path.join(FRONTEND, pathname));
  if (!file.startsWith(FRONTEND)) {
    response.writeHead(403).end("Forbidden");
    return;
  }
  try {
    if ((await fs.stat(file)).isDirectory()) file = path.join(file, "index.html");
  } catch {
    // Clean URLs, as on Vercel: /products → products.html
    if (!path.extname(file)) file = `${file}.html`;
  }
  try {
    const body = await fs.readFile(file);
    response.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream" });
    response.end(body);
  } catch {
    // Vercel serves frontend/404.html for unknown paths.
    const notFound = await fs.readFile(path.join(FRONTEND, "404.html")).catch(() => "Not found");
    response.writeHead(404, { "content-type": "text/html; charset=utf-8" }).end(notFound);
  }
}

// The same response headers as vercel.json (security headers and the content security policy), so problems show up locally.
const SHARED_HEADERS = Object.fromEntries((vercel.headers.find((entry) => entry.source === "/(.*)")?.headers || []).map(({ key, value }) => [key.toLowerCase(), value]));

/** The same rewrites as vercel.json: product pages, robots.txt and sitemap.xml are rendered by the API. */
function rewrite(pathname) {
  const product = pathname.match(/^\/product\/([^/]+)\/?$/);
  if (product) return `/api/seo/product/${product[1]}`;
  if (pathname === "/robots.txt") return "/api/seo/robots";
  if (pathname === "/sitemap.xml") return "/api/seo/sitemap";
  return null;
}

function createServer() {
  return http.createServer((request, response) => {
    for (const [key, value] of Object.entries(SHARED_HEADERS)) response.setHeader(key, value);
    const url = new URL(request.url, "http://localhost");
    const rewritten = rewrite(url.pathname);
    if (rewritten) request.url = rewritten + url.search;
    const isApi = new URL(request.url, "http://localhost").pathname.startsWith("/api/");
    return (isApi ? handler(request, response) : serveStatic(request, response)).catch((caught) => {
      console.error(caught);
      if (!response.headersSent) response.writeHead(500);
      response.end();
    });
  });
}

if (require.main === module) {
  const port = Number(process.env.PORT || 4173);
  createServer().listen(port, () => console.log(`Kalakari Creation running at http://localhost:${port} (admin: /admin/)`));
}

module.exports = { createServer };

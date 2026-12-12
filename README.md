# Kalakari Creation

Storefront, admin-panel and API for Kalakari Creation, a handmade-gifting business in Jabalpur. It is built with vanilla HTML/CSS/JavaScript, Vercel serverless functions and Supabase, as set out in the [developer handoff](docs/Prokxz_Kalakari_Creation_Developer_Handoff.pdf).

**Status:** Ready for staging and launch (Phase 6 of the V1 delivery plan). The shop takes orders (cash on delivery or UPI), the owner runs it from `/admin/`, and the site is ready for search engines and link previews. Launch is waiting on the client: the real catalogue and photos, policy pages, the domain and confirmed contact details. [docs/LAUNCH.md](docs/LAUNCH.md) has the launch steps and where each Definition of Done item stands.

## Project layout

```
frontend/          Static site, no build step
  index.html       Home: categories and featured products from the API
  shop.html        /shop: all products, ?category=<slug>&q=<search>&sort=<order>
  product.html     /product/<slug>: options, personalisation, add to bag
  about.html       /about: the story behind Kalakari (client's About text to come)
  contact.html     /contact: WhatsApp, Instagram, email
  cart.html        /cart: the bag, re-checked against live prices and stock
  checkout.html    /checkout: contact, address, payment, notes; places the order
  order-confirmed.html  /order-confirmed: order number and next steps (UPI pay details)
  404.html         Not-found page
  favicon.svg      Tab icon
  js/app.js        Shared: API calls, bag (localStorage), header, product cards
  js/<page>.js     One script per page
  admin/           Admin panel at /admin/ (one page; screens switch with #/orders, #/products …)
    js/core.js     Session (with refresh), API calls, navigation, shared helpers
    js/<screen>.js dashboard, orders, products, categories, customers, settings
api/index.js       Vercel serverless entry: every /api/* request
api/_lib/          API code (not deployed as separate functions)
  app.js           Routes
  validation.js    Input checks, delivery charge, order numbers
  seo.js           Product pages with preview tags and structured data, robots.txt, sitemap.xml
  reports.js       Dashboard figures and customer summaries (testing store; SQL does the same in Supabase)
  store-supabase.js  Supabase store (staging and production)
  store-json.js    Local JSON testing store (never used on Vercel)
database/          schema.sql (tables, RLS, functions, storage), seed.sql (every environment), sample-products.sql (staging only)
scripts/           dev-server.js: serves frontend + API locally on one port
                   check-site.js: read-only checks of a deployed site
tests/             node:test suites (API, admin, auth, Supabase store, frontend smoke)
docs/              SETUP (environments), LAUNCH (runbook), OWNER_GUIDE (for the shop owner),
                   SECURITY (review), TEST_PLAN, developer handoff
```

## Run locally

Requires Node.js 20 or later. There are no npm dependencies to install.

```bash
npm run dev
```

- Storefront: <http://localhost:4173>
- Admin panel: <http://localhost:4173/admin/>
- API: <http://localhost:4173/api/health>

By default the local server uses the **JSON testing store**. Data is saved in `.data/kalakari.json` (git-ignored) and seeded with three sample products. Delete that file to reset. The local admin login is `owner@kalakari.test` / `kalakari-test`; override it with `ADMIN_EMAIL` and `ADMIN_PASSWORD`.

To run locally against a Supabase project, set the variables from [`.env.example`](.env.example) in your shell first.

## Tests

```bash
npm test
```

The tests start their own server on a free port with throwaway data, so nothing else needs to be running. `npm run test:staging` runs the API contract tests against a deployed site (see [docs/SETUP.md](docs/SETUP.md)).

To check a deployed site without changing anything (security headers, search-engine settings, product pages, admin protection, settings):

```bash
npm run check:site -- https://<staging>
npm run check:site -- https://<domain> --production   # also fails on sample products, stock photos or blocked indexing
```

## API

| Method | Route | Access |
| --- | --- | --- |
| GET | `/api/health` | Public |
| GET | `/api/categories` | Public |
| GET | `/api/settings` | Public (delivery charge, free-delivery threshold, UPI ID) |
| GET | `/api/products` | Public: active products. `?include=all` (admin) adds hidden ones |
| GET | `/api/products/:slug` | Public: one active product, by slug or id |
| POST / PUT / DELETE | `/api/products`, `/api/products/:id` | Admin |
| GET | `/api/categories?include=all` | Admin: hidden categories too |
| POST / PUT | `/api/categories`, `/api/categories/:id` | Admin. Categories are hidden, not deleted |
| POST | `/api/orders` | Public: checkout. `clientReference` makes retries safe |
| GET | `/api/orders` | Admin. `?status=&payment=&q=&limit=&offset=` |
| GET / PATCH | `/api/orders/:id` | Admin. `:id` is the id or the order number. PATCH takes `status`, `paymentStatus`, `note` |
| GET | `/api/customers?q=` | Admin |
| GET | `/api/admin/dashboard` | Admin |
| GET / PUT | `/api/admin/settings` | Admin: delivery charge, free-delivery threshold, UPI ID, low-stock level |
| POST | `/api/admin/uploads` | Admin: returns a signed upload URL for a product photo |
| POST | `/api/auth/login`, `/api/auth/logout` | Public |
| POST | `/api/auth/refresh` | Public: swaps a Supabase refresh token for a new session |
| GET | `/api/auth/me` | Signed in |
| POST | `/api/auth/reset/request` | Public. Supabase emails a reset link; the testing store returns a token |
| POST | `/api/auth/reset/confirm` | Public. `resetToken` is the token from the reset link (Supabase) or the testing store |
| POST | `/api/auth/register` | Testing store only. Customer accounts are not in V1 |

How the bag works:

- The bag is saved in the browser (`localStorage`). Each line keeps the product, colour, size and any personalisation (name, gift message, notes).
- The same product with different personalisation stays as separate lines. The bag never holds more than the stock across all of them.
- The bag page reloads live prices and stock on every visit, updates stale lines and tells the customer what changed.
- `Kalakari.Bag.toOrderItems()` turns the bag into the `items` that `POST /api/orders` expects. Prices are never sent.

How the admin manages orders:

- Status moves Pending → Confirmed → Processing → Packed → Shipped → Delivered, one tap at a time ("Mark as …"), or any status from the list.
- Every change is kept in the order's history with who made it and an optional note.
- Cancelling puts the items back in stock. A cancelled order can't be reopened.
- Payment status (not paid, paid, failed, refunded) is set by hand. For UPI, check the customer's screenshot against the bank app first.

How orders work:

- The server sets every price, the delivery charge and the total. Any price or total the browser sends is ignored.
- Each order line keeps a snapshot of the product name and price.
- Stock goes down when an order is placed. Made-to-order products can be ordered beyond stock.
- Order numbers look like `KLC-20261207-0001`, counted per day in India time.
- The payment method is `cod` or `upi`. UPI is refused, and hidden at checkout, until a UPI ID is set in settings (see [docs/SETUP.md](docs/SETUP.md)).
- UPI is paid by hand after ordering: the confirmation page shows the UPI ID and a `upi://` pay link, and the customer sends the screenshot on WhatsApp. The order stays `payment_status = pending` until the owner marks it paid (Phase 4).
- The schema already allows `payment_method = 'online'` and payment statuses `paid`, `failed` and `refunded`, so a payment gateway can be added later without changing the order model.

In Supabase, all of this runs in one database transaction (`place_order` in [schema.sql](database/schema.sql)).

## Search engines and link previews

- `/product/<slug>` is rendered by the API (`api/_lib/seo.js`) with the product's own title, description, canonical URL, Open Graph image and `Product` + `BreadcrumbList` structured data. WhatsApp, Instagram and Facebook previews don't run JavaScript, so this is what they show. An unknown or hidden product returns the 404 page with a 404 status.
- `/robots.txt` and `/sitemap.xml` are generated too. The sitemap lists home, shop, each visible category and each visible product.
- **Indexing is off unless `ALLOW_INDEXING=true`.** Set it only on the live production site, so staging and preview deployments never appear in Google.
- Canonical and sitemap URLs use `SITE_URL`, or the visitor's own address if it's not set.
- Home has Open Graph tags and `Store` structured data with the contact details shown in the footer. Shop category pages set their own title, description and canonical URL in the browser.

## Security

- Content security policy and other security headers are set for every response in `vercel.json` (the dev server sends the same ones). Scripts may only come from the site itself, and the site can't be framed.
- Admin screens escape everything customers type. A hidden "spam trap" field at checkout refuses orders that bots fill in.
- See [docs/SECURITY.md](docs/SECURITY.md) for the review of Supabase access rules and the API.

## Deploying

See [docs/SETUP.md](docs/SETUP.md) for Supabase, Vercel and GitHub setup, and [docs/LAUNCH.md](docs/LAUNCH.md) for going live and the hand-over. The shop owner's instructions are in [docs/OWNER_GUIDE.md](docs/OWNER_GUIDE.md). Never commit `.env` files or keys. The Supabase service-role key belongs only in Vercel's environment variables.

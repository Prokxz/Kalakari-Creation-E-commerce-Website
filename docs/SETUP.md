# Environment setup: Supabase, Vercel and GitHub

This sets up **staging** first, then **production** the same way. Each environment has its own Supabase project and its own keys.

## 1. Supabase project

1. Create a project at [supabase.com](https://supabase.com). Use region **Mumbai (ap-south-1)** for Indian customers. Name them `kalakari-staging` and `kalakari-production`.
2. Open **SQL Editor** and run [`database/schema.sql`](../database/schema.sql), then [`database/seed.sql`](../database/seed.sql).
   - On **staging only**, also run [`database/sample-products.sql`](../database/sample-products.sql) so the shop has products to show. Never run it on production.
3. **Authentication → Providers → Email:** keep email sign-in on. Turn **off** "Allow new users to sign up". V1 has no customer accounts, so only invited admins can log in.
4. **Authentication → Users → Add user:** create the owner account with a strong password. Then promote it in the SQL editor:
   ```sql
   update public.profiles set role = 'admin', name = 'Pari Bhagwani'
   where id = (select id from auth.users where email = '<owner email>');
   ```
5. **Authentication → URL Configuration:** set the Site URL to the site's address (staging or production) and add `<site>/admin/` to the redirect URLs. Password-reset emails link there.
6. **Storage:** the schema creates a public `product-images` bucket. Only admins can upload to it, with a 5 MB limit and WebP, AVIF, JPEG or PNG files.
7. **UPI (optional):** checkout offers UPI only once a UPI ID is set. The owner sets it in **Admin → Settings → Your UPI ID**, and clears it there to turn UPI off. Use only the client's confirmed UPI ID, never a placeholder: customers would pay to it.
8. Copy the **Project URL**, **anon key** and **service_role key** from **Project Settings → API**.

## 2. Vercel project

1. Import the GitHub repository in Vercel. Use framework preset **Other**, with no build command. [`vercel.json`](../vercel.json) serves `frontend/` and routes `/api/*` to [`api/index.js`](../api/index.js).
2. Add these **Environment Variables**, with separate values for Preview (staging) and Production:

   | Name | Value |
   | --- | --- |
   | `DATA_BACKEND` | `supabase` |
   | `SUPABASE_URL` | Project URL |
   | `SUPABASE_ANON_KEY` | anon key |
   | `SUPABASE_SERVICE_ROLE_KEY` | service_role key (**server only**) |
   | `SITE_URL` | `https://<staging or production domain>` |
   | `ALLOW_INDEXING` | `true` on the **production** project only. Leave it unset on staging so Google stays out |

3. Deploy, then check:
   - `https://<deployment>/api/health` returns `{"ok":true,"mode":"supabase"}`.
   - `/admin/` accepts the owner login.
   - The storefront shows the seeded products.
4. Run the API contract tests against staging. They create and delete a test product, and leave one test order behind:
   ```bash
   KALAKARI_API_URL=https://<staging>/api KALAKARI_ADMIN_IDENTIFIER=<owner email> KALAKARI_ADMIN_PASSWORD=<password> npm run test:staging
   ```

On Vercel the API refuses to start in the local JSON testing mode. A missing Supabase setting returns a 503 error instead of using test data.

## 3. GitHub

- Protect the default branch: require a pull request, one review and a passing **CI** check ([`.github/workflows/ci.yml`](../.github/workflows/ci.yml)).
- CI runs the tests on Node 20 and 22. It also fails if an `.env` file or a Supabase key is committed.
- Never commit `.env` files. If a key is ever committed, rotate it in Supabase immediately.

## Things to confirm on the first real deploy

These have not been run against a live service yet:

- [ ] `schema.sql` and `seed.sql` apply cleanly on a fresh Supabase project.
- [ ] Vercel serves `frontend/` as the site root with no build command, and the `/api/*` rewrite reaches `api/index.js`.
- [ ] Owner login, product create/edit and a test order work end to end on staging (`npm run test:staging`).
- [ ] `/product/<slug>` pages load on Vercel (rewrite in `vercel.json`), and an unknown address shows `404.html`.
- [ ] A cash-on-delivery order placed from `/checkout` on a phone shows up in Supabase with its items, personalisation and the right stock change.
- [ ] If UPI is turned on: the "Pay with UPI app" button opens Google Pay / PhonePe on Android and iPhone with the amount filled in. Some UPI apps refuse pre-filled amounts for personal (non-merchant) UPI IDs; if so, customers can still pay to the UPI ID shown on the page.
- [ ] **Phase 4 SQL:** re-run `schema.sql` on any database created before Phase 4 (it adds `orders.client_reference`, `update_order`, `admin_dashboard` and the `customer_summary` view), then `seed.sql` for the `low_stock_threshold` setting. Both are safe to re-run.
- [ ] Admin: confirm an order, mark it paid and cancel one on staging. Check that `order_status_history` records the admin's user id and note, and that the cancelled order's stock comes back.
- [ ] Admin photo upload: upload a phone photo in the product editor and check that it lands in the `product-images` bucket under `products/<year-month>/` and shows in the shop. This uses Supabase signed upload URLs, which have only been tested against a fake server.
- [ ] Staying logged in: leave the admin open for more than an hour, then click around. It should refresh the session quietly instead of asking you to log in.
- [ ] **Phase 5:** `/robots.txt` on staging says `Disallow: /`; on production (with `ALLOW_INDEXING=true`) it allows crawling and points to `/sitemap.xml`.
- [ ] `/product/<slug>` on Vercel comes from the API (view source: it has `og:image` and a canonical URL). This needs the `functions.includeFiles` entry in `vercel.json`, which bundles `product.html` and `404.html` with the API.
- [ ] Paste a product link into WhatsApp: the preview shows the product photo, name and description. Use the [Facebook sharing debugger](https://developers.facebook.com/tools/debug/) to refresh a stale preview.
- [ ] Run [PageSpeed Insights](https://pagespeed.web.dev/) (mobile) on Home, Shop and a Product page. The target is 90 or more. Local checks: largest paint about 0.3 s, no layout shift.
- [ ] Browser console on staging shows no "Content Security Policy" errors, including uploading a product photo (it goes straight to `*.supabase.co`).
- [ ] Production: add the site to Google Search Console and submit `/sitemap.xml`. Check that product pages pass the Rich Results Test.
- [ ] Password reset: "Forgot password?" emails a link; opening it shows "Choose a new password" on `/admin/`. Needs the Site URL and the `/admin/` redirect URL set (step 1.5).

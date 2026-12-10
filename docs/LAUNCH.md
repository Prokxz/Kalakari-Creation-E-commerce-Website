# Launch runbook

The steps to take Kalakari Creation live, in order, followed by the hand-over and the Definition of Done. [SETUP.md](SETUP.md) has the detailed Supabase and Vercel steps that this runbook refers to.

Plan for about half a day. Do it on a weekday morning, with the owner available on the phone for steps 6 and 7.

## 0. Before launch day

All of these must be true. Each one is a client decision or a staging check.

- [ ] Client sign-off of acceptance testing (UAT) on staging, in writing.
- [ ] **Domain** chosen and registered. Ideally the client owns it in their own registrar account.
- [ ] **Real catalogue** ready: names, prices, stock, descriptions and a photo for each product. The owner can enter it in the admin on production (step 5), or we enter it for them.
- [ ] **Public contact details** confirmed: phone/WhatsApp, email, Instagram. They are on the Contact page (`frontend/contact.html`), in the page footers, the home page's contact banner and "Store" details for search engines (`frontend/index.html`), and `WHATSAPP_NUMBER` in `frontend/js/app.js`, which the floating WhatsApp button and the product, bag and order pages use. Search the `frontend/` folder for `918770554290` to find every copy.
- [ ] **Policy pages** written and approved: shipping, returns and refunds, privacy, terms.
- [ ] **About Us text** approved. `frontend/about.html` uses the home page's story copy until then; a comment marks where the client's text goes.
- [ ] **Home page photos** replaced with Kalakari's own. The hero and story images are Unsplash stock photos, set in `frontend/index.html`, including the `og:image` preview image.
- [ ] **Delivery charges** and **UPI ID** confirmed (they're set in the admin, step 5).
- [ ] Every item in "Things to confirm on the first real deploy" in [SETUP.md](SETUP.md) has been checked on staging.
- [ ] `node scripts/check-site.js https://<staging>` passes.

## 1. Production database (Supabase)

1. Create the `kalakari-production` project in the Mumbai region (SETUP 1.1).
2. Run `database/schema.sql`, then `database/seed.sql`. **Don't run `sample-products.sql` on production.**
3. Turn off sign-ups (SETUP 1.3).
4. Create the owner's account and promote it to admin (SETUP 1.4). The owner should choose their own password later through "Forgot password?", so we never know it.
5. Under **URL Configuration**, set the Site URL to `https://<domain>` and add `https://<domain>/admin/` to the redirect URLs.
6. Note the plan: on Supabase's free plan, projects pause after a week with no activity, and there are no automatic backups. For a live shop, use the **Pro plan**, which gives daily backups and no pausing. Agree this cost with the client.

## 2. Production site (Vercel)

1. In the Vercel project, set the **Production** environment variables:

   | Name | Value |
   | --- | --- |
   | `DATA_BACKEND` | `supabase` |
   | `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | from the **production** Supabase project |
   | `SITE_URL` | `https://<domain>` |
   | `ALLOW_INDEXING` | `true` |

   Check that staging (Preview) doesn't have `ALLOW_INDEXING` and uses the **staging** Supabase keys.
2. Deploy the release to production: merge to the production branch, or promote the tested staging deployment.

## 3. Domain

1. Vercel → Project → **Settings → Domains**: add `<domain>` and `www.<domain>`. Set one to redirect to the other. We recommend the bare domain as the main address, with `www` redirecting to it.
2. At the domain registrar, add the DNS records Vercel shows: an A record for the bare domain and a CNAME for `www`.
3. Wait for Vercel to show both as valid. HTTPS certificates are issued automatically, usually within minutes. DNS can take up to a few hours.

## 4. Check the live site

```bash
node scripts/check-site.js https://<domain> --production
```

It must end with no failures. It checks HTTPS, Supabase, security headers, search-engine settings, the sitemap, product pages, that no sample products or stock photos are left, that the admin is protected, and the shop settings. Read every "!" line as well.

## 5. Catalogue and settings

With the owner, in `https://<domain>/admin/`:

1. **Settings:** delivery charge, free-delivery threshold, UPI ID (read it back to the owner character by character), low-stock level.
2. **Categories:** check the three starter categories, and rename or add to them as agreed.
3. **Products:** add the launch catalogue, or check the one we entered.
4. Run the check from step 4 again.

## 6. Production smoke test (a real order)

1. On a phone, using mobile data rather than office Wi-Fi, place a **cash-on-delivery** order for a real product, with personalisation.
2. Check that the confirmation page shows the order number, and that the order appears in the admin with the right total, delivery charge and personalisation.
3. Check that the product's stock went down by the quantity ordered.
4. In the admin, cancel the order with the note "Launch test". Check that the stock comes back.
5. If UPI is on: place a second order with UPI and check that the UPI ID and amount on the confirmation page are right. **Don't pay.** Cancel it.
6. Paste a product link into WhatsApp and check that the preview shows the photo and name.

## 7. Search engines

1. Add the domain to [Google Search Console](https://search.google.com/search-console) (DNS verification). The owner's Google account should own it.
2. Submit `https://<domain>/sitemap.xml`.
3. Run one product page through the [Rich Results Test](https://search.google.com/test/rich-results).
4. Optional: create a Google Business Profile for the shop in Jabalpur.

## 8. Hand-over

- **Training (30 minutes)** with the owner, using [OWNER_GUIDE.md](OWNER_GUIDE.md): the daily dashboard routine, handling one order from start to finish, adding a product with a photo, a sale price, hiding a product, settings, forgot password.
- **Accounts:** make sure the client owns, or is an admin of, the domain, the Vercel project, the Supabase project and the GitHub repository. Record who holds each in the hand-over email. Never send passwords or keys over WhatsApp or email.
- **Rollback:** if a release breaks the site, open Vercel → Deployments, pick the last good one and choose **Promote to Production** (instant). Database changes aren't rolled back by this.
- **Support** for fixes and small changes until 12 February 2027. New features go on the V2 list.

## If something goes wrong

| Problem | Where to look |
| --- | --- |
| The shop shows "We couldn't load the collection" | `https://<domain>/api/health`. A 503 means the Supabase settings in Vercel are wrong. Also check whether the Supabase project is paused (free plan). |
| Product links show the 404 page | The product is hidden or deleted, or its web address changed in the admin. |
| Link previews show the wrong address | `SITE_URL` in Vercel. Redeploy after changing it. |
| Password-reset emails link to the wrong site | Supabase → Authentication → URL Configuration |
| Photo upload fails | The browser console (look for "Content Security Policy" errors), and Supabase → Storage → `product-images` |
| Google shows nothing after a few weeks | `ALLOW_INDEXING=true` on production, and Search Console's indexing report |

## Definition of Done

The handoff's Definition of Done (Section 26), and where each item stands. "Built" means it is done and tested locally. It is ticked only when checked on staging or production.

| Item | Status |
| --- | --- |
| Approved WhatsApp and Instagram integration | Built: a floating WhatsApp button on every shop page (pre-filled with the product on product pages), WhatsApp links on product, bag, confirmation and Contact pages, and Instagram on the Contact page and in the footer. **Open:** the client must approve the number and links |
| Responsive website, mobile and desktop | Built and checked at 320, 375 and 540 px and desktop. Real-device checks (Android Chrome, iPhone Safari) on staging |
| Homepage completed | Built. Needs the client's own photos |
| Products and categories working | Built |
| Product details working | Built, with Add to bag and Buy now. One photo per product (no gallery), although the plan listed a gallery |
| Cart working | Built |
| Checkout working | Built: cash on delivery and UPI |
| Orders stored in Supabase | Built. **Staging** check pending |
| Admin authentication working | Built: login, session renewal, password reset. **Staging** check pending |
| Admin can add, edit and disable products | Built |
| Admin can manage categories | Built |
| Admin can view and update orders | Built |
| Stock management working | Built: reduced on order, restored on cancel, low-stock alerts |
| Images optimised | Built: uploads resized to WebP with a small copy for grids, lazy loading |
| SEO basics implemented | Built: titles, descriptions, canonical URLs, sitemap, robots.txt, link previews, structured data |
| Security and RLS checked | Reviewed ([SECURITY.md](SECURITY.md)). **Staging** access checks pending |
| Error states tested | Done: database down, empty states, validation, sold out |
| Domain connected | Step 3. Waiting on the domain decision |
| Vercel production deployment completed | Step 2 |
| Supabase production configuration completed | Step 1 |
| Production order flow tested | Step 6 |
| README and documentation completed | Done: README, SETUP, SECURITY, TEST_PLAN, this runbook, OWNER_GUIDE |

The **About** (`/about`) and **Contact** (`/contact`) pages are built. The **policy pages** are not built yet; they are waiting on the client's text.

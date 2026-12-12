# Security review

Phase 5 review of the database access rules, the API and the browser side, on 11 December 2026. It was done against the code and the local testing store. The checks marked **staging** still need to be run against the real Supabase project.

## Database (Supabase)

| Check | Result |
| --- | --- |
| Row Level Security is on for every table (profiles, categories, products, customers, orders, order items, order history, settings) | Pass |
| The public (anon key) can read only active categories, active products and public settings | Pass |
| Orders, customers and order history can't be read or written with the anon key | Pass |
| Order and admin functions (`place_order`, `update_order`, `admin_dashboard`) can only be run by the server (service role), and have a fixed `search_path` | Pass |
| `customer_summary` view uses the caller's permissions and is closed to anon and signed-in users | Pass |
| Product photos: anyone can view them, only admins can upload, replace or delete. Size limit 5 MB, image types only | Pass |
| New sign-ups are turned off, so nobody can create their own account (SETUP step 1.3) | **Staging**: confirm the setting |

To confirm on staging, run these with the **anon** key. Each should return `[]` or a permission error, never data:

```bash
curl "$SUPABASE_URL/rest/v1/orders?select=*" -H "apikey: $SUPABASE_ANON_KEY"
curl "$SUPABASE_URL/rest/v1/customers?select=*" -H "apikey: $SUPABASE_ANON_KEY"
curl "$SUPABASE_URL/rest/v1/products?select=*&is_active=eq.false" -H "apikey: $SUPABASE_ANON_KEY"
curl -X POST "$SUPABASE_URL/rest/v1/rpc/place_order" -H "apikey: $SUPABASE_ANON_KEY" -H "content-type: application/json" -d '{"p_payload":{}}'
```

## API

- The service-role key is read only on the server, from environment variables. It never reaches the browser.
- Prices, delivery charges, totals and stock are calculated on the server. Prices sent by the browser are ignored.
- Every admin route checks for a signed-in admin. Tests cover each one without a login.
- Input is validated and length-limited. Request bodies are capped at 100 KB, and photos at 5 MB in JPEG, PNG, WebP or AVIF only.
- Unexpected errors are logged on the server. The visitor only sees "Something went wrong."
- Page addresses built for search engines use `SITE_URL`, or a checked Host header, so a forged header can't end up in a page.

## Browser

- A content security policy allows scripts only from the site itself, and stops the site being framed by another one (clickjacking). Even if injected HTML got through, it couldn't run.
- The admin panel shows everything customers type as plain text. This was tested with HTML injection in the name, address, notes and personalisation fields.
- Admin sessions are stored in `sessionStorage`, so they end when the tab is closed. Supabase access tokens expire after an hour and are renewed quietly.

## Fixed in Phase 5

1. No content security policy. Added to `vercel.json`, and the dev server now sends it too.
2. No protection against automated fake orders. Added a hidden spam-trap field at checkout.
3. Staging could have been indexed by Google. Indexing is now off unless `ALLOW_INDEXING=true`.

## Open risks (accepted for V1)

| Risk | Mitigation now | Later option |
| --- | --- | --- |
| Fake cash-on-delivery orders from people, or bots that skip the trap | Confirm every COD order on WhatsApp before packing (the admin's WhatsApp button) | A per-phone order limit, or advance payment for personalised items |
| No limit on order requests per visitor | Vercel's platform protection | Vercel Firewall rate-limit rule on `POST /api/orders` |
| Admin login is password only | Strong password; sign-ups off | Supabase multi-factor authentication (V2) |
| Customer details (name, phone, address) are kept indefinitely | Only the owner can see them | Agree a retention period with the client in the privacy policy |

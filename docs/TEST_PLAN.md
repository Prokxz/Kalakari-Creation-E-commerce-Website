# Testing plan

## Test layers

1. **Backend unit and integration tests**
   - User IDs, registration, authentication success and failure
   - Session validation, logout, and password reset
   - Protected admin routes
   - Product creation, update, deletion, and filtering
   - Product validation, colours, sizes, stock, and flags
   - Order validation, totals, delivery charges, and product snapshots
   - Persistence and error response shapes

2. **Frontend smoke tests**
   - Storefront and admin routes return successfully
   - Required CSS and JavaScript assets are referenced
   - Admin login form and product editor are present
   - Every storefront page loads the shared and page scripts with absolute asset paths
   - Bag logic (run in Node with a stubbed browser): merging lines, shared stock limits, order shape, corrupted storage
   - Product cards escape text and refuse unsafe image URLs

3. **Browser interaction tests**
   - Owner login
   - Add a product with colour and size options
   - Product appears in the admin list
   - Product appears in the storefront
   - Add-to-bag interaction updates the count
   - Shop filters by category, search and sort, and keeps them in the URL
   - Product page: colour and size options, personalisation, quantity limits
   - Bag: personalised lines, quantity changes, price and stock changes since the item was added
   - Unknown product and unknown page show the not-found pages
   - Checkout: required-field errors, focus on the first error, errors clear once fixed
   - Checkout: cash-on-delivery order end to end, stored with items, personalisation, notes and stock change
   - Checkout: stock sold out between bag and order (server refuses, bag updates, form keeps what was typed)
   - Checkout: UPI hidden until a UPI ID is set; UPI confirmation shows the pay link, UPI ID and WhatsApp message
   - Empty bag at checkout, and confirmation page opened directly
   - Admin: log in, dashboard figures, to-do list, low stock
   - Admin: open an order by number, "Mark as Confirmed", mark paid with a note, history shows each step and who did it
   - Admin: cancel an order (asks first), stock goes back, status locked
   - Admin: new product with photo upload (resized to 1600 px WebP), sale price, options; shows in the shop with the sale price
   - Admin: add a category, change settings (bad UPI ID refused), storefront picks up the new settings
   - Admin: expired session goes back to login with a message; forgot password → new password → log in
   - Admin at 375 px: menu, lists and order page fit with no sideways scrolling
   - SEO: product page title, canonical, preview tags and structured data; category titles and canonicals; robots.txt and sitemap
   - Content security policy: no violations on any storefront or admin page; fonts and images still load
   - Database unreachable: home, shop and product pages show a friendly error instead of breaking
   - HTML typed by a customer (name, address, notes, personalisation) shows as plain text in every admin screen
   - Spam-trap field is hidden and out of the tab order; normal checkout still places orders
   - About and Contact pages at desktop and 375 px; header and footer links reach them on every page
   - Buy now: adds the chosen options to the bag and opens checkout
   - Floating WhatsApp button: on every shop page except checkout and the confirmation page, pre-filled with the product on product pages, moves aside for the "added to bag" message, hidden while the menu is open

4. **Responsive and accessibility checks**
   - Mobile layout at narrow viewport
   - Desktop layout at wide viewport
   - Form labels and button names
   - Empty and validation states
   - Automated sweep (Phase 5) of every storefront and admin page: text contrast (WCAG AA), names on links and buttons, labels on fields, alt text, heading order, duplicate ids
   - 320 px (smallest phones), 375 px, 540 px and desktop

5. **Production-readiness checks**
   - Supabase RLS policies reviewed
   - No secrets committed
   - No mock credentials shipped to production
   - Payment, delivery, returns, and domain decisions confirmed

## Commands

```bash
npm test               # all suites; starts its own server with throwaway data
npm run test:api       # API, auth, Supabase store, integration
npm run test:frontend  # static frontend checks
npm run test:staging   # API contract against a deployed site (see docs/SETUP.md)
npm run check:site -- https://<site> [--production]   # read-only checks of a deployed site
```

## Latest testing result

Run on 2026-12-11 (About, Contact, Buy now, WhatsApp button): 79 passed, 0 failed. Browser check at desktop and 375 px, plus the accessibility sweep on the new pages.

Run on 2026-12-11 (Phase 6 launch preparation): 77 passed, 0 failed, including the deployed-site checker against the local server.

Run on 2026-12-11 (Phase 5 SEO, performance, QA): 74 passed, 0 failed. Browser checks: content security policy, accessibility sweep, error states with the database down, injection attempts in the admin, page speed at 375 px.

Run on 2026-12-10 (Phase 4 admin): 62 passed, 0 failed. Browser check of every admin screen at desktop width and 375 px, using the JSON testing store.

Run on 2026-12-10 (Phase 3 checkout): 45 passed, 0 failed. Browser check: cash-on-delivery order on mobile (375 px), UPI order on desktop, the out-of-stock refusal, empty states.

Run on 2026-12-10 (Phase 2 storefront): 42 passed, 0 failed across all suites. Browser check on the local dev server at 1024 px and 375 px: home, shop filters, product options and personalisation, bag updates after price and stock changes, mobile menu, no horizontal overflow, no console errors other than the expected 404s.

Run on 2026-12-07 (Phase 1 foundation): 34 passed, 0 failed.

### Earlier result

Run on 2026-10-29:

- Backend suite: 9 passed, 0 failed
- Frontend/API suite: 9 passed, 0 failed
- Browser smoke flow: passed
  - Admin login
  - Expired-session recovery
  - Admin logout
  - Product creation
  - Colour and size entry
  - Storefront visibility
  - Add-to-bag count

Temporary browser-test products were removed after verification. The local API remains a testing service and is not production-ready.

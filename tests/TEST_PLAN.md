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
   - Storefront product cards and customer CTAs are present

3. **Browser interaction tests**
   - Owner login
   - Add a product with colour and size options
   - Product appears in the admin list
   - Product appears in the storefront
   - Add-to-bag interaction updates the count

4. **Responsive and accessibility checks**
   - Mobile layout at narrow viewport
   - Desktop layout at wide viewport
   - Form labels and button names
   - Empty and validation states

5. **Production-readiness checks**
   - Supabase RLS policies reviewed
   - No secrets committed
   - No mock credentials shipped to production
   - Payment, delivery, returns, and domain decisions confirmed

## Commands

```bash
npm test
npm run test:backend
npm run test:frontend
```

The browser interaction layer is run against the local frontend and API servers. It is currently validated manually through the integrated browser because no Playwright test runner dependency is installed in the repository.

## Latest testing result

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

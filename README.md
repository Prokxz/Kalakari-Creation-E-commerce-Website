# Kalakari Creation

Testing-phase storefront and local backend for the Kalakari Creation handmade-gifting store.

## Run locally

From the repository root:

```bash
python3 -m http.server 4173 --directory frontend
```

Open [http://localhost:4173](http://localhost:4173) for the storefront.

The testing admin panel is available at [http://localhost:4173/admin/](http://localhost:4173/admin/).

Start the local testing API in a second terminal:

```bash
npm run start:api
```

The API runs at [http://localhost:4174](http://localhost:4174).

## Testing admin

This admin panel is intentionally local-only during the testing phase:

- Login password: `kalakari-test`
- Login identifier: `owner@kalakari.test` (the backend also accepts a generated `KLCU-...` user ID)
- Product records are stored in the browser's `localStorage`.
- Login state is stored in the browser's `sessionStorage`.
- Products created or edited in the admin panel appear in the storefront catalogue.
- Clearing browser storage resets the testing catalogue to the sample products.

The admin supports:

- Product name, category, description, price and compare-at price
- Inventory quantity and SKU
- Image URL
- Colour options and size options
- Active/hidden state
- Featured and made-to-order flags
- Customer personalization flag
- Product editing and deletion

This is not production authentication or persistence. Supabase Auth, Supabase Storage, server-side authorization, RLS, real order storage, payment handling, and production secrets must be added before deployment.

### Local authentication API

The local API supports:

- `POST /api/auth/register` — creates a user and generated `KLCU-...` user ID
- `POST /api/auth/login` — accepts user ID or email and password
- `GET /api/auth/me` — validates the bearer session
- `POST /api/auth/logout` — invalidates the bearer session
- `POST /api/auth/reset/request` — creates a testing reset token
- `POST /api/auth/reset/confirm` — replaces the password using a reset token
- `POST /api/auth/logout` — invalidates a session token

Reset tokens are returned in the testing response because no email provider is connected. They must never be returned by a production reset endpoint.

User sessions are role-checked: customer sessions cannot access admin catalogue or order-management routes.

## Current testing scope

## Backend testing API

The dependency-free local API currently provides:

- `GET /api/health`
- `POST /api/auth/login`
- `GET /api/products`
- `POST /api/products` (admin token required)
- `PUT /api/products/:id` (admin token required)
- `DELETE /api/products/:id` (admin token required)
- `GET /api/categories`
- `POST /api/orders` (testing order placement)
- `GET /api/orders` (admin token required)

Run the backend tests with:

```bash
npm run test:backend
```

Local API data is stored in [backend/data.json](./backend/data.json). This file is testing data, not a production database.

The Supabase starting schema is in [database/schema.sql](./database/schema.sql). It is not connected to a project yet and must receive reviewed admin policies before production use.

The current artifact focuses on the visual storefront, catalogue management, product properties, responsive layout, and local admin-to-storefront flow. Payment, delivery rules, checkout, customer accounts, and production order management remain outside this testing slice.

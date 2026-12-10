-- Kalakari Creation — seed data for every environment, production included. Run after schema.sql. Safe to re-run.
-- Sample products for staging are in sample-products.sql.

-- Launch categories (from the handoff: flower preservation, wedding packing, bouquets, hampers).
-- Confirm the final list with the client; the admin panel can change them later.
insert into public.categories (name, slug, description) values
  ('Preserved flowers', 'preserved-flowers', 'Wedding and occasion flowers, preserved to last.'),
  ('Curated hampers', 'curated-hampers', 'Hand-packed hampers for every celebration.'),
  ('Personalised keepsakes', 'personalised-keepsakes', 'Made-to-order gifts with names and messages.')
on conflict (slug) do nothing;

-- Business settings. PLACEHOLDER values until the client confirms delivery and payment (decisions 1 and 2).
insert into public.settings (key, value, is_public) values
  ('delivery_charge', '100'::jsonb, true),
  ('free_delivery_threshold', 'null'::jsonb, true),
  ('upi_id', 'null'::jsonb, true),
  ('low_stock_threshold', '3'::jsonb, false)
on conflict (key) do nothing;

-- Admin account: create the owner in Supabase Dashboard → Authentication → Users (with a strong password),
-- then promote them by email:
-- update public.profiles set role = 'admin', name = 'Pari Bhagwani'
-- where id = (select id from auth.users where email = '<owner email>');

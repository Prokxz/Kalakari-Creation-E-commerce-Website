-- Kalakari Creation — SAMPLE PRODUCTS, STAGING ONLY. Never run this on production.
-- Run after schema.sql and seed.sql so the staging shop has something to show. Safe to re-run.
-- The photos are Unsplash stock images, not Kalakari products.

insert into public.products (name, slug, price, stock, image_url, category_id, is_featured, customizable, made_to_order, colours, sizes)
select p.name, p.slug, p.price, p.stock, p.image_url, c.id, p.is_featured, p.customizable, p.made_to_order, p.colours, p.sizes
from (values
  ('Forever Bloom Box', 'forever-bloom-box', 1499, 8, 'https://images.unsplash.com/photo-1526047932273-341f2a7631f9?auto=format&fit=crop&w=700&q=85', 'preserved-flowers', true, false, false, '["Rose","Ivory"]'::jsonb, '["Medium"]'::jsonb),
  ('The Celebration Hamper', 'the-celebration-hamper', 1999, 5, 'https://images.unsplash.com/photo-1607344645866-009c320b63e0?auto=format&fit=crop&w=700&q=85', 'curated-hampers', false, false, false, '["Natural"]'::jsonb, '[]'::jsonb),
  ('The Petal Letter', 'the-petal-letter', 899, 4, 'https://images.unsplash.com/photo-1490750967868-88aa4486c946?auto=format&fit=crop&w=700&q=85', 'personalised-keepsakes', false, true, true, '["Pink","White"]'::jsonb, '[]'::jsonb)
) as p(name, slug, price, stock, image_url, category_slug, is_featured, customizable, made_to_order, colours, sizes)
join public.categories c on c.slug = p.category_slug
on conflict (slug) do nothing;

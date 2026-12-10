-- Kalakari Creation — Supabase schema (V1)
-- Apply in the Supabase SQL editor (or `supabase db push`) on staging first, then production.
-- Safe to re-run: tables use IF NOT EXISTS, functions use CREATE OR REPLACE, policies are dropped and recreated.
-- Then run database/seed.sql.

create extension if not exists "pgcrypto";

-- ───────────────────────── Tables ─────────────────────────

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  user_id text not null unique,
  name text not null,
  role text not null default 'customer' check (role in ('customer', 'admin')),
  created_at timestamptz not null default now()
);

create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  slug text not null unique,
  description text,
  image_url text,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  description text,
  price numeric(12,2) not null check (price >= 0),
  discount_price numeric(12,2) check (discount_price is null or (discount_price >= 0 and discount_price < price)),
  category_id uuid references public.categories(id) on delete set null,
  stock integer not null default 0 check (stock >= 0),
  sku text unique,
  image_url text,
  colours jsonb not null default '[]'::jsonb,
  sizes jsonb not null default '[]'::jsonb,
  is_featured boolean not null default false,
  is_active boolean not null default true,
  customizable boolean not null default false,
  made_to_order boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  phone text not null unique,
  email text,
  created_at timestamptz not null default now()
);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number text not null unique,
  customer_id uuid references public.customers(id) on delete set null,
  subtotal numeric(12,2) not null check (subtotal >= 0),
  delivery_charge numeric(12,2) not null default 0 check (delivery_charge >= 0),
  total numeric(12,2) not null check (total >= 0),
  payment_method text not null check (payment_method in ('cod', 'upi', 'online')),
  payment_status text not null default 'pending' check (payment_status in ('pending', 'paid', 'failed', 'refunded')),
  order_status text not null default 'Pending' check (order_status in ('Pending', 'Confirmed', 'Processing', 'Packed', 'Shipped', 'Delivered', 'Cancelled')),
  shipping_name text not null,
  shipping_phone text not null,
  shipping_address text not null,
  shipping_city text not null,
  shipping_state text not null,
  shipping_pincode text not null,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  -- Name and price are snapshots so past orders stay correct when products change.
  product_name text not null,
  quantity integer not null check (quantity > 0),
  price numeric(12,2) not null check (price >= 0),
  subtotal numeric(12,2) not null check (subtotal >= 0),
  -- Gift message, name/text, colour, size, instructions (decision 3 confirms which are used).
  customization jsonb not null default '{}'::jsonb
);

create table if not exists public.order_status_history (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  status text not null,
  changed_by uuid references auth.users(id) on delete set null,
  note text,
  created_at timestamptz not null default now()
);

-- Business settings the owner can change from the admin panel (Phase 4).
create table if not exists public.settings (
  key text primary key,
  value jsonb,
  is_public boolean not null default false,
  updated_at timestamptz not null default now()
);

-- Added in Phase 4. ALTER ... IF NOT EXISTS keeps re-runs safe on databases created before then.
-- client_reference: sent by checkout so a retried request returns the order it already placed.
alter table public.orders add column if not exists client_reference uuid;
create unique index if not exists orders_client_reference_idx on public.orders (client_reference) where client_reference is not null;

create index if not exists products_category_idx on public.products (category_id);
create index if not exists orders_status_idx on public.orders (order_status, created_at desc);
create index if not exists products_active_idx on public.products (is_active, created_at desc);
create index if not exists orders_created_idx on public.orders (created_at desc);
create index if not exists orders_customer_idx on public.orders (customer_id);
create index if not exists order_items_order_idx on public.order_items (order_id);
create index if not exists order_status_history_order_idx on public.order_status_history (order_id, created_at);

-- ───────────────────────── Functions and triggers ─────────────────────────

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists products_set_updated_at on public.products;
create trigger products_set_updated_at before update on public.products
  for each row execute function public.set_updated_at();

drop trigger if exists orders_set_updated_at on public.orders;
create trigger orders_set_updated_at before update on public.orders
  for each row execute function public.set_updated_at();

drop trigger if exists settings_set_updated_at on public.settings;
create trigger settings_set_updated_at before update on public.settings
  for each row execute function public.set_updated_at();

-- True when the signed-in user is an admin. SECURITY DEFINER so policies can read profiles without recursion.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;

-- Every new Supabase Auth user gets a profile with a KLCU-... user ID. Promote the owner to admin by hand (seed.sql).
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, user_id, name)
  values (
    new.id,
    'KLCU-' || upper(substr(replace(new.id::text, '-', ''), 1, 10)),
    coalesce(nullif(new.raw_user_meta_data->>'name', ''), split_part(new.email, '@', 1))
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Keeps an audit trail whenever an order's status changes.
create or replace function public.log_order_status()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- The API calls the database with the service key, so auth.uid() is empty there; update_order passes
  -- the admin's id and note through transaction-local settings instead.
  if tg_op = 'INSERT' or new.order_status is distinct from old.order_status then
    insert into public.order_status_history (order_id, status, changed_by, note)
    values (
      new.id,
      new.order_status,
      coalesce(auth.uid(), nullif(current_setting('kalakari.actor', true), '')::uuid),
      nullif(current_setting('kalakari.note', true), '')
    );
  end if;
  return new;
end;
$$;

drop trigger if exists orders_log_status on public.orders;
create trigger orders_log_status after insert or update of order_status on public.orders
  for each row execute function public.log_order_status();

-- Places an order in one transaction: validates and locks each product, takes prices from the database,
-- reduces stock, works out delivery from settings and numbers the order KLC-YYYYMMDD-NNNN (India time).
-- Only the server (service role) may call it; the browser never sends prices or totals.
create or replace function public.place_order(p_payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_customer jsonb := p_payload->'customer';
  v_shipping jsonb := p_payload->'shipping';
  v_item jsonb;
  v_product public.products%rowtype;
  v_qty integer;
  v_unit numeric(12,2);
  v_subtotal numeric(12,2) := 0;
  v_delivery numeric(12,2);
  v_threshold numeric(12,2);
  v_customer_id uuid;
  v_order_id uuid;
  v_day text := to_char(timezone('Asia/Kolkata', now()), 'YYYYMMDD');
  v_sequence integer;
  v_reference uuid := nullif(p_payload->>'client_reference', '')::uuid;
begin
  if jsonb_typeof(p_payload->'items') is distinct from 'array' or jsonb_array_length(p_payload->'items') = 0 then
    raise exception 'At least one order item is required.';
  end if;

  -- A retried checkout (same reference) returns the order it already placed instead of placing it twice.
  if v_reference is not null then
    perform pg_advisory_xact_lock(hashtext('kalakari_order_ref_' || v_reference::text));
    select id into v_order_id from public.orders where client_reference = v_reference;
    if found then
      return v_order_id;
    end if;
  end if;

  insert into public.customers as c (name, phone, email)
  values (v_customer->>'name', v_customer->>'phone', nullif(v_customer->>'email', ''))
  on conflict (phone) do update
    set name = excluded.name,
        email = coalesce(excluded.email, c.email)
  returning id into v_customer_id;

  -- One order number sequence per day; the lock stops two orders taking the same number.
  perform pg_advisory_xact_lock(hashtext('kalakari_order_number_' || v_day));
  select count(*) + 1 into v_sequence from public.orders where order_number like 'KLC-' || v_day || '-%';

  insert into public.orders (
    order_number, customer_id, subtotal, delivery_charge, total, payment_method,
    shipping_name, shipping_phone, shipping_address, shipping_city, shipping_state, shipping_pincode, notes, client_reference
  ) values (
    'KLC-' || v_day || '-' || lpad(v_sequence::text, 4, '0'), v_customer_id, 0, 0, 0, p_payload->>'payment_method',
    v_shipping->>'name', v_shipping->>'phone', v_shipping->>'address', v_shipping->>'city', v_shipping->>'state', v_shipping->>'pincode',
    nullif(p_payload->>'notes', ''), v_reference
  ) returning id into v_order_id;

  for v_item in select value from jsonb_array_elements(p_payload->'items') loop
    v_qty := (v_item->>'quantity')::integer;
    if v_qty is null or v_qty < 1 then
      raise exception 'Each item quantity must be at least 1.';
    end if;

    select * into v_product from public.products
    where id = (v_item->>'product_id')::uuid and is_active
    for update;
    if not found then
      raise exception 'Product is unavailable: %', v_item->>'product_id';
    end if;

    if not v_product.made_to_order then
      if v_qty > v_product.stock then
        raise exception 'Only % of % left in stock.', v_product.stock, v_product.name;
      end if;
      update public.products set stock = stock - v_qty where id = v_product.id;
    end if;

    v_unit := coalesce(v_product.discount_price, v_product.price);
    v_subtotal := v_subtotal + v_unit * v_qty;

    insert into public.order_items (order_id, product_id, product_name, quantity, price, subtotal, customization)
    values (v_order_id, v_product.id, v_product.name, v_qty, v_unit, v_unit * v_qty, coalesce(v_item->'customization', '{}'::jsonb));
  end loop;

  select coalesce((value #>> '{}')::numeric, 0) into v_delivery from public.settings where key = 'delivery_charge';
  select (value #>> '{}')::numeric into v_threshold from public.settings where key = 'free_delivery_threshold';
  v_delivery := coalesce(v_delivery, 0);
  if v_threshold is not null and v_subtotal >= v_threshold then
    v_delivery := 0;
  end if;

  update public.orders
  set subtotal = v_subtotal, delivery_charge = v_delivery, total = v_subtotal + v_delivery
  where id = v_order_id;

  return v_order_id;
end;
$$;

revoke all on function public.place_order(jsonb) from public, anon, authenticated;
grant execute on function public.place_order(jsonb) to service_role;

-- Admin order changes in one transaction: status (with history), payment status and an optional note.
-- Cancelling puts stock back for items that took it. Cancelled orders cannot be reopened.
create or replace function public.update_order(p_order_id uuid, p_status text, p_payment_status text, p_note text, p_actor uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_note_used boolean := false;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    return null;
  end if;

  if p_status is not null and p_status is distinct from v_order.order_status then
    if v_order.order_status = 'Cancelled' then
      raise exception 'Cancelled orders cannot be reopened.';
    end if;
    if p_status = 'Cancelled' then
      update public.products p
      set stock = p.stock + i.quantity
      from (
        select product_id, sum(quantity)::integer as quantity
        from public.order_items
        where order_id = p_order_id and product_id is not null
        group by product_id
      ) i
      where p.id = i.product_id and not p.made_to_order;
    end if;
    perform set_config('kalakari.actor', coalesce(p_actor::text, ''), true);
    perform set_config('kalakari.note', coalesce(p_note, ''), true);
    update public.orders set order_status = p_status where id = p_order_id;
    v_note_used := true;
  end if;

  if p_payment_status is not null and p_payment_status is distinct from v_order.payment_status then
    update public.orders set payment_status = p_payment_status where id = p_order_id;
    insert into public.order_status_history (order_id, status, changed_by, note)
    values (p_order_id, 'Payment ' || p_payment_status, p_actor, case when v_note_used then null else nullif(p_note, '') end);
    v_note_used := true;
  end if;

  if not v_note_used and nullif(p_note, '') is not null then
    insert into public.order_status_history (order_id, status, changed_by, note)
    values (p_order_id, 'Note', p_actor, p_note);
  end if;

  return p_order_id;
end;
$$;

revoke all on function public.update_order(uuid, text, text, text, uuid) from public, anon, authenticated;
grant execute on function public.update_order(uuid, text, text, text, uuid) to service_role;

-- Dashboard figures (same definitions as api/_lib/reports.js). Revenue leaves out cancelled orders.
create or replace function public.admin_dashboard()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'totalOrders', (select count(*) from public.orders),
    'pendingOrders', (select count(*) from public.orders where order_status = 'Pending'),
    'openOrders', (select count(*) from public.orders where order_status in ('Pending', 'Confirmed', 'Processing', 'Packed', 'Shipped')),
    'completedOrders', (select count(*) from public.orders where order_status = 'Delivered'),
    'cancelledOrders', (select count(*) from public.orders where order_status = 'Cancelled'),
    'revenue', (select coalesce(sum(total), 0) from public.orders where order_status <> 'Cancelled'),
    'paidRevenue', (select coalesce(sum(total), 0) from public.orders where order_status <> 'Cancelled' and payment_status = 'paid'),
    'awaitingUpi', (select count(*) from public.orders where order_status <> 'Cancelled' and payment_method = 'upi' and payment_status = 'pending'),
    'totalProducts', (select count(*) from public.products),
    'activeProducts', (select count(*) from public.products where is_active)
  );
$$;

revoke all on function public.admin_dashboard() from public, anon, authenticated;
grant execute on function public.admin_dashboard() to service_role;

-- One row per customer with their order count, spend (excluding cancelled orders) and last order.
-- security_invoker makes the view obey the tables' RLS, so only admins (and the service role) can read it.
create or replace view public.customer_summary with (security_invoker = true) as
select
  c.id,
  c.name,
  c.phone,
  c.email,
  c.created_at,
  count(o.id) as order_count,
  coalesce(sum(o.total) filter (where o.order_status <> 'Cancelled'), 0) as total_spent,
  max(o.created_at) as last_order_at,
  (array_agg(o.order_number order by o.created_at desc))[1] as last_order_number
from public.customers c
left join public.orders o on o.customer_id = c.id
group by c.id;

revoke all on public.customer_summary from anon, authenticated;
grant select on public.customer_summary to service_role;

-- ───────────────────────── Row Level Security ─────────────────────────
-- The API uses the service-role key (bypasses RLS). These policies protect the tables from direct
-- browser access with the public anon key: the public may only read active catalogue data.

alter table public.profiles enable row level security;
alter table public.categories enable row level security;
alter table public.products enable row level security;
alter table public.customers enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.order_status_history enable row level security;
alter table public.settings enable row level security;

drop policy if exists "Public can read active categories" on public.categories;
create policy "Public can read active categories" on public.categories
  for select using (is_active = true);

drop policy if exists "Public can read active products" on public.products;
create policy "Public can read active products" on public.products
  for select using (is_active = true);

drop policy if exists "Public can read public settings" on public.settings;
create policy "Public can read public settings" on public.settings
  for select using (is_public = true);

drop policy if exists "Users can read their profile" on public.profiles;
create policy "Users can read their profile" on public.profiles
  for select to authenticated using (auth.uid() = id);

drop policy if exists "Admins manage profiles" on public.profiles;
create policy "Admins manage profiles" on public.profiles
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "Admins manage categories" on public.categories;
create policy "Admins manage categories" on public.categories
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "Admins manage products" on public.products;
create policy "Admins manage products" on public.products
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "Admins manage customers" on public.customers;
create policy "Admins manage customers" on public.customers
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "Admins manage orders" on public.orders;
create policy "Admins manage orders" on public.orders
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "Admins manage order items" on public.order_items;
create policy "Admins manage order items" on public.order_items
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "Admins read order history" on public.order_status_history;
create policy "Admins read order history" on public.order_status_history
  for select to authenticated using (public.is_admin());

drop policy if exists "Admins manage settings" on public.settings;
create policy "Admins manage settings" on public.settings
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- ───────────────────────── Storage ─────────────────────────
-- Public bucket for product images: anyone can view, only admins can upload, replace or delete.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-images', 'product-images', true, 5242880, array['image/webp', 'image/avif', 'image/jpeg', 'image/png'])
on conflict (id) do nothing;

drop policy if exists "Admins upload product images" on storage.objects;
create policy "Admins upload product images" on storage.objects
  for insert to authenticated with check (bucket_id = 'product-images' and public.is_admin());

drop policy if exists "Admins update product images" on storage.objects;
create policy "Admins update product images" on storage.objects
  for update to authenticated using (bucket_id = 'product-images' and public.is_admin());

drop policy if exists "Admins delete product images" on storage.objects;
create policy "Admins delete product images" on storage.objects
  for delete to authenticated using (bucket_id = 'product-images' and public.is_admin());

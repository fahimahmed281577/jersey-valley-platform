-- =============================================================================
-- JERSEY VALLEY — CUSTOMERS DIRECTORY MIGRATION (`public.customers`)
-- =============================================================================
-- Idempotent migration: safe to re-run in Supabase SQL Editor.
--   • Creates `public.customers` deduplicated by `phone_normalized` (`8801XXXXXXXXX`).
--   • Strict PII security: RLS enabled, ALL revoked from `anon` & `authenticated`,
--     CRUD granted exclusively to `service_role`.
--   • Automatically backfills existing customers from `public.orders`.
--   • Installs an idempotent AFTER INSERT trigger on `public.orders` so every
--     new website order automatically syncs into `public.customers`.
-- =============================================================================

create extension if not exists "pgcrypto";

-- 1. Create `public.customers`
create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  phone text not null,
  phone_normalized text not null unique,
  email text,
  address text not null,
  city text,
  district text,
  total_orders integer not null default 1 check (total_orders >= 0),
  total_spent_bdt integer not null default 0 check (total_spent_bdt >= 0),
  last_order_id uuid references public.orders(id) on delete set null,
  last_order_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_customers_phone_normalized
  on public.customers (phone_normalized);

create index if not exists idx_customers_last_order_at_desc
  on public.customers (last_order_at desc);

create index if not exists idx_customers_full_name
  on public.customers (full_name);

-- 2. Strict PII Security (ZERO public/anon/authenticated access)
alter table public.customers enable row level security;

revoke all on table public.customers from public, anon, authenticated;
grant select, insert, update, delete on table public.customers to service_role;

-- 3. Helper to normalize Bangladesh phone numbers to `8801XXXXXXXXX`
create or replace function public.normalize_bd_customer_phone(p_raw text)
returns text
language plpgsql
immutable
as $$
declare
  v_digits text;
begin
  v_digits := regexp_replace(coalesce(p_raw, ''), '[^0-9]', '', 'g');
  if v_digits ~ '^01[3-9][0-9]{8}$' then
    return '88' || v_digits;
  end if;
  if v_digits ~ '^8801[3-9][0-9]{8}$' then
    return v_digits;
  end if;
  return v_digits;
end;
$$;

-- 4. Automatic Backfill from Existing `public.orders`
with normalized_orders as (
  select
    o.id,
    btrim(o.customer_name) as full_name,
    btrim(o.order_phone) as phone,
    public.normalize_bd_customer_phone(o.order_phone) as phone_normalized,
    btrim(o.delivery_address) as address,
    case
      when o.delivery_zone = 'inside_sylhet' then 'Sylhet'
      else 'Outside Sylhet'
    end as city,
    o.delivery_zone as district,
    o.status,
    coalesce(o.total_bdt, 0) as total_bdt,
    o.created_at
  from public.orders o
  where char_length(public.normalize_bd_customer_phone(o.order_phone)) >= 10
),
latest_per_customer as (
  select distinct on (phone_normalized)
    phone_normalized,
    id as last_order_id,
    full_name,
    phone,
    address,
    city,
    district,
    created_at as last_order_at
  from normalized_orders
  order by phone_normalized, created_at desc, id desc
),
agg_per_customer as (
  select
    phone_normalized,
    count(*)::integer as total_orders,
    coalesce(sum(case when status <> 'Cancelled' then total_bdt else 0 end), 0)::integer as total_spent_bdt,
    min(created_at) as first_order_at
  from normalized_orders
  group by phone_normalized
)
insert into public.customers (
  full_name,
  phone,
  phone_normalized,
  address,
  city,
  district,
  total_orders,
  total_spent_bdt,
  last_order_id,
  last_order_at,
  created_at,
  updated_at
)
select
  l.full_name,
  l.phone,
  l.phone_normalized,
  l.address,
  l.city,
  l.district,
  a.total_orders,
  a.total_spent_bdt,
  l.last_order_id,
  l.last_order_at,
  a.first_order_at,
  now()
from latest_per_customer l
join agg_per_customer a using (phone_normalized)
on conflict (phone_normalized) do update set
  full_name = excluded.full_name,
  phone = excluded.phone,
  address = excluded.address,
  city = excluded.city,
  district = excluded.district,
  total_orders = excluded.total_orders,
  total_spent_bdt = excluded.total_spent_bdt,
  last_order_id = excluded.last_order_id,
  last_order_at = greatest(public.customers.last_order_at, excluded.last_order_at),
  updated_at = now();

-- 5. Automatic Sync Trigger on New Orders
create or replace function public.sync_customer_from_order()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_norm text;
  v_city text;
begin
  v_norm := public.normalize_bd_customer_phone(new.order_phone);
  if char_length(v_norm) < 10 then
    return new;
  end if;

  v_city := case
    when new.delivery_zone = 'inside_sylhet' then 'Sylhet'
    else 'Outside Sylhet'
  end;

  insert into public.customers (
    full_name,
    phone,
    phone_normalized,
    address,
    city,
    district,
    total_orders,
    total_spent_bdt,
    last_order_id,
    last_order_at,
    created_at,
    updated_at
  )
  values (
    btrim(new.customer_name),
    btrim(new.order_phone),
    v_norm,
    btrim(new.delivery_address),
    v_city,
    new.delivery_zone,
    1,
    case when new.status <> 'Cancelled' then coalesce(new.total_bdt, 0) else 0 end,
    new.id,
    coalesce(new.created_at, now()),
    coalesce(new.created_at, now()),
    now()
  )
  on conflict (phone_normalized) do update set
    full_name = excluded.full_name,
    phone = excluded.phone,
    address = excluded.address,
    city = excluded.city,
    district = excluded.district,
    total_orders = public.customers.total_orders + 1,
    total_spent_bdt = public.customers.total_spent_bdt + excluded.total_spent_bdt,
    last_order_id = excluded.last_order_id,
    last_order_at = greatest(public.customers.last_order_at, excluded.last_order_at),
    updated_at = now();

  return new;
end;
$$;

drop trigger if exists trg_orders_sync_customer on public.orders;
create trigger trg_orders_sync_customer
  after insert on public.orders
  for each row
  execute function public.sync_customer_from_order();

notify pgrst, 'reload schema';

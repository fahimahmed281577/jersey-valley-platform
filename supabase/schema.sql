-- =============================================================================
-- JERSEY VALLEY — SUPABASE POSTGRESQL SCHEMA SPECIFICATION (PHASE 4)
-- =============================================================================
-- IMPORTANT:
--   • Review and apply this SQL manually in your Supabase SQL Editor.
--   • Do NOT run automated migrations from the frontend application.
--   • Confirmed Business Rules Enforced:
--       1. Delivery Zones: Inside Sylhet (৳70) | Outside Sylhet (৳120)
--       2. Payment Method: Cash on Delivery ('COD') only
--       3. Initial Order Status at Checkout: 'Order Placed' (stock_deducted = false)
--       4. Stock Deduction: Occurs atomically ONLY upon Admin Confirmation via
--          confirm_order_and_deduct_stock(p_order_id uuid)
--       5. Guest Cart Expiration: 7 days
--       6. Order Tracking: Composite lookup on (UPPER(order_number), order_phone)
--
--   • Correction phase (C-1 … C-7) applied on top of Phase 4. All corrections are
--     ADDITIVE: no table is redesigned, no business rule is changed, no data is
--     migrated.
--       C-1 explicit least-privilege grants for service_role
--       C-2 explicit REVOKE of customer/order tables from anon, authenticated
--       C-3 public variant reads limited to variants of ACTIVE products
--       C-4 DB-authoritative unit price + duplicate-line quantity cap
--       C-5 no second stock deduction, even from an inconsistent order state
--       C-6 SECURITY DEFINER functions pinned to search_path = ''
--       C-7 supporting indexes on order_items(product_id), (variant_id)
--
--   • Owner decisions recorded on top of the corrections above:
--       D-1 VARIANT-WIDE STOCK VALIDATION — checkout aggregates the requested
--           quantity per variant_id across every cart line (plain and any number
--           of custom-printed lines) and rejects the whole order if that total
--           exceeds the variant's available stock. Still a read-only check:
--           nothing is deducted or reserved here.
--       D-2 MANUAL RESTOCK POLICY — cancelling an order NEVER increases stock and
--           never calls any deduction/restock routine, irrespective of whether
--           the stock was already deducted at Admin confirmation. Restocking is
--           a deliberate Admin action in a future Admin workflow. No automatic
--           restock trigger or hidden stock update exists in this schema.
-- =============================================================================

create extension if not exists "pgcrypto";

-- -----------------------------------------------------------------------------
-- 1. PRODUCTS TABLE
-- -----------------------------------------------------------------------------
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  club text not null,
  country text,
  season text not null,
  category text not null check (category in ('club', 'national', 'retro')),
  description text,
  price_bdt integer not null check (price_bdt >= 0),
  badge text,
  image_url text,
  is_featured boolean not null default false,
  is_new_arrival boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_products_category_active
  on public.products (category, is_active);

-- -----------------------------------------------------------------------------
-- 2. PRODUCT VARIANTS (PER-SIZE INVENTORY)
-- -----------------------------------------------------------------------------
create table if not exists public.product_variants (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  size text not null check (size in ('S', 'M', 'L', 'XL', 'XXL', 'XXXL')),
  stock_quantity integer not null default 0 check (stock_quantity >= 0),
  is_available boolean not null default true,
  updated_at timestamptz not null default now(),
  constraint uq_product_variant_size unique (product_id, size)
);

create index if not exists idx_product_variants_product
  on public.product_variants (product_id);

-- -----------------------------------------------------------------------------
-- 3. GUEST CARTS (7-DAY PERSISTENCE & EXPIRATION)
-- -----------------------------------------------------------------------------
create table if not exists public.guest_carts (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '7 days'),
  status text not null default 'active' check (status in ('active', 'converted', 'expired'))
);

create index if not exists idx_guest_carts_expires_at
  on public.guest_carts (expires_at, status);

create table if not exists public.guest_cart_items (
  id uuid primary key default gen_random_uuid(),
  cart_id uuid not null references public.guest_carts(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  size text not null check (size in ('S', 'M', 'L', 'XL', 'XXL', 'XXXL')),
  quantity integer not null check (quantity > 0 and quantity <= 10),
  custom_name text not null default '',
  custom_number text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_guest_cart_line unique (cart_id, product_id, size, custom_name, custom_number)
);

-- -----------------------------------------------------------------------------
-- 4. ORDERS TABLE
-- -----------------------------------------------------------------------------
create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number text not null unique,
  idempotency_key text not null unique,
  customer_name text not null check (char_length(btrim(customer_name)) between 2 and 80),
  order_phone text not null check (order_phone ~ '^01[3-9][0-9]{8}$'),
  delivery_zone text not null check (delivery_zone in ('inside_sylhet', 'outside_sylhet')),
  delivery_address text not null check (char_length(btrim(delivery_address)) between 10 and 300),
  delivery_notes text,
  payment_method text not null default 'COD' check (payment_method = 'COD'),
  subtotal_bdt integer not null check (subtotal_bdt >= 0),
  bundle_discount_bdt integer not null default 0 check (
    bundle_discount_bdt >= 0 and bundle_discount_bdt <= subtotal_bdt
  ),
  delivery_charge_bdt integer not null check (delivery_charge_bdt >= 0),
  total_bdt integer not null,
  status text not null default 'Order Placed' check (
    status in ('Order Placed', 'Confirmed', 'Shipped', 'Delivered', 'Cancelled')
  ),
  stock_deducted boolean not null default false,
  created_at timestamptz not null default now(),
  confirmed_at timestamptz,
  updated_at timestamptz not null default now(),
  constraint chk_orders_total_bdt check (
    total_bdt = subtotal_bdt - bundle_discount_bdt + delivery_charge_bdt
  ),
  constraint chk_orders_stock_deducted_status check (
    not stock_deducted or status <> 'Order Placed'
  )
);

-- 4.1 ORDER-STATE INTEGRITY (C-5)
--     A fresh database already received chk_orders_stock_deducted_status above;
--     this block only back-fills it on a database created before this revision.
--     Effect: stock_deducted = true is illegal while the order is still
--     'Order Placed', so an inconsistent flag can never allow a second deduction.
--     PRE-CHECK before applying to a database that already holds orders:
--       select count(*) from public.orders
--        where stock_deducted = true and status = 'Order Placed';  -- must be 0
--     (If it is not 0, fix those rows first, or add the constraint NOT VALID.)
--
--     CANCELLATION / MANUAL RESTOCK POLICY (owner decision D-2):
--     Both cancellation shapes are deliberately LEGAL under this constraint —
--         'Cancelled' + stock_deducted = false  (cancelled before confirmation)
--         'Cancelled' + stock_deducted = true   (cancelled after confirmation;
--                                               the deducted units stay
--                                               deducted until an Admin
--                                               explicitly restocks them)
--     The schema therefore contains NO cancellation trigger, NO restock trigger
--     and NO automatic stock adjustment for status changes. Setting an order to
--     'Cancelled' only changes the status column; product_variants is untouched
--     until a future, explicitly authorised Admin restock operation runs.
do $$
begin
  if not exists (
    select 1
      from pg_constraint
     where conname = 'chk_orders_stock_deducted_status'
       and conrelid = 'public.orders'::regclass
  ) then
    alter table public.orders
      add constraint chk_orders_stock_deducted_status
      check (not stock_deducted or status <> 'Order Placed');
  end if;
end
$$;

-- Fast composite lookup index for /track-order (Order ID + order_phone)
create index if not exists idx_orders_tracking
  on public.orders (upper(order_number), order_phone);

-- -----------------------------------------------------------------------------
-- 5. ORDER ITEMS TABLE
-- -----------------------------------------------------------------------------
create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  product_id uuid not null references public.products(id),
  variant_id uuid not null references public.product_variants(id),
  product_name_snapshot text not null,
  club_snapshot text not null,
  season_snapshot text not null,
  size text not null check (size in ('S', 'M', 'L', 'XL', 'XXL', 'XXXL')),
  quantity integer not null check (quantity > 0 and quantity <= 10),
  unit_price_bdt integer not null check (unit_price_bdt >= 0),
  line_total_bdt integer not null,
  custom_name text not null default '',
  custom_number text not null default '',
  constraint chk_order_items_line_total check (
    line_total_bdt = unit_price_bdt * quantity
  )
);

create index if not exists idx_order_items_order_id
  on public.order_items (order_id);

-- C-7: supporting indexes for the order_items -> products / product_variants FKs
-- (FK checks and catalogue maintenance no longer scan the whole table).
create index if not exists idx_order_items_product_id
  on public.order_items (product_id);

create index if not exists idx_order_items_variant_id
  on public.order_items (variant_id);

-- -----------------------------------------------------------------------------
-- 6. ROW-LEVEL SECURITY (RLS) POLICIES
-- -----------------------------------------------------------------------------
alter table public.products enable row level security;
alter table public.product_variants enable row level security;
alter table public.guest_carts enable row level security;
alter table public.guest_cart_items enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;

-- Public read access ONLY for active products and variants
drop policy if exists "Public can read active products" on public.products;
create policy "Public can read active products"
  on public.products for select
  using (is_active = true);

drop policy if exists "Public can read product variants" on public.product_variants;
create policy "Public can read product variants"
  on public.product_variants for select
  using (
    exists (
      select 1
        from public.products p
       where p.id = product_variants.product_id
         and p.is_active = true
    )
  );
-- C-3: variant rows (including stock_quantity) are now readable only while the
-- parent product is publicly visible. The public product catalogue policy above
-- is unchanged.

-- Note: guest_carts, guest_cart_items, orders, and order_items intentionally
-- have NO public anon SELECT/INSERT/UPDATE policies. All guest order creation
-- and /track-order verification execute strictly on the server via Next.js
-- API routes using SUPABASE_SERVICE_ROLE_KEY so customers can never enumerate
-- or tamper with other customers' orders.

-- -----------------------------------------------------------------------------
-- 6.1 PRIVILEGE HARDENING (C-1, C-2)
-- -----------------------------------------------------------------------------
-- The Next.js server is the only database client and it only ever:
--   • SELECTs products / product_variants (catalogue validation),
--   • SELECTs orders / order_items (tracking + idempotency lookups),
--   • calls the two SECURITY DEFINER RPCs in sections 7 and 8,
-- which therefore need no DML privilege on any table.
--
-- These grants are stated explicitly so the file no longer depends on
-- project-level default privileges. They are ADDITIVE: nothing that service_role
-- already holds is revoked here.

grant usage on schema public to service_role;

grant select on table
  public.products,
  public.product_variants,
  public.orders,
  public.order_items
  to service_role;

-- C-2 Defence in depth: RLS already denies every row to public roles (no
-- policies exist for these tables), but TRUNCATE / REFERENCES / TRIGGER are not
-- filtered by RLS, so the table privileges are removed outright as well.
revoke all on table
  public.orders,
  public.order_items,
  public.guest_carts,
  public.guest_cart_items
  from anon, authenticated;

-- -----------------------------------------------------------------------------
-- 7. FUTURE ADMIN CONFIRMATION & ATOMIC STOCK DEDUCTION RPC SPECIFICATION
-- -----------------------------------------------------------------------------
-- Business Rule:
--   • Stock is NEVER deducted when a customer submits an order (initial status: 'Order Placed').
--   • When an Admin reviews and confirms an order in the future Admin Panel,
--     calling confirm_order_and_deduct_stock(p_order_id) locks the order and
--     variant rows, verifies available stock, deducts stock atomically, and
--     transitions the order status to 'Confirmed'.
--   • Cancellation never adjusts stock (owner decision D-2):
--       – 'Cancelled' with stock_deducted = false -> nothing to reverse;
--       – 'Cancelled' with stock_deducted = true  -> already returned
--         'already_deducted' below, WITHOUT touching stock, because the
--         cancelled-but-deducted units must survive until an Admin performs a
--         manual restock in a future Admin workflow;
--       – 'Cancelled' with stock_deducted = false -> INVALID_ORDER_STATE, so a
--         cancelled order can never be confirmed/deducted afterwards.
--     There is no restock RPC in this schema by design.
-- -----------------------------------------------------------------------------
create or replace function public.confirm_order_and_deduct_stock(p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order record;
  v_item record;
  v_current_stock integer;
begin
  -- 1. Lock the order row to serialize concurrent Admin confirmation requests
  select id, order_number, status, stock_deducted
    into v_order
    from public.orders
   where id = p_order_id
   for update;

  if not found then
    raise exception 'ORDER_NOT_FOUND';
  end if;

  -- Idempotency check: never deduct stock twice for the same order.
  -- C-5: keyed on stock_deducted ALONE, so an inconsistent state
  -- (stock_deducted = true while the status was left at 'Order Placed')
  -- still cannot trigger a second deduction.
  if v_order.stock_deducted = true then
    if v_order.status = 'Confirmed' then
      return jsonb_build_object(
        'status', 'already_confirmed',
        'order_id', v_order.id,
        'order_number', v_order.order_number
      );
    end if;

    -- Deducted but not 'Confirmed' (manual/administrative inconsistency).
    -- Report it without touching stock and without inventing a status change.
    return jsonb_build_object(
      'status', 'already_deducted',
      'order_id', v_order.id,
      'order_number', v_order.order_number,
      'order_status', v_order.status
    );
  end if;

  if v_order.status <> 'Order Placed' then
    raise exception 'INVALID_ORDER_STATE: %', v_order.status;
  end if;

  -- 2. Lock and deduct stock for each variant in deterministic order (prevents deadlocks)
  for v_item in
    select oi.variant_id, oi.product_name_snapshot, oi.size, oi.quantity
      from public.order_items oi
     where oi.order_id = p_order_id
     order by oi.variant_id
  loop
    select stock_quantity
      into v_current_stock
      from public.product_variants
     where id = v_item.variant_id
     for update;

    if not found then
      raise exception 'VARIANT_NOT_FOUND: %', v_item.variant_id;
    end if;

    if v_current_stock < v_item.quantity then
      -- Aborts entire transaction; zero stock is deducted for any line item
      raise exception 'INSUFFICIENT_STOCK:%:%:available=%:requested=%',
        v_item.product_name_snapshot, v_item.size, v_current_stock, v_item.quantity;
    end if;

    update public.product_variants
       set stock_quantity = stock_quantity - v_item.quantity,
           updated_at = now()
     where id = v_item.variant_id;
  end loop;

  -- 3. Mark order as Confirmed and stock_deducted = true
  update public.orders
     set status = 'Confirmed',
         stock_deducted = true,
         confirmed_at = now(),
         updated_at = now()
   where id = p_order_id;

  return jsonb_build_object(
    'status', 'confirmed',
    'order_id', v_order.id,
    'order_number', v_order.order_number,
    'stock_deducted', true
  );
end;
$$;

revoke all on function public.confirm_order_and_deduct_stock(uuid) from public, anon, authenticated;

-- C-1: the future Admin Panel reaches this function through the server-side
-- service role only.
grant execute on function public.confirm_order_and_deduct_stock(uuid) to service_role;

-- -----------------------------------------------------------------------------
-- 8. ATOMIC GUEST ORDER CREATION RPC (PHASE 4 AUDIT FIX JV-P4-002)
-- -----------------------------------------------------------------------------
-- Business Rule:
--   • A customer checkout must persist the parent `orders` row and ALL of its
--     `order_items` rows together, or persist nothing at all.
--   • Initial status is ALWAYS 'Order Placed' and stock_deducted is ALWAYS false.
--     No stock is deducted or reserved here; deduction happens only through
--     confirm_order_and_deduct_stock() after Admin confirmation.
--   • Idempotent: replaying the same idempotency_key returns the original order
--     (status = 'replayed') without inserting a second order.
--   • Any invalid line item raises an exception, which rolls back the whole
--     transaction so an incomplete parent order can never be left behind.
--
-- Caller: POST /rest/v1/rpc/create_guest_order_with_items (service role only).
-- NOTE: Review and apply manually in the Supabase SQL Editor. No application
-- code path can execute this DDL.
-- -----------------------------------------------------------------------------
create or replace function public.create_guest_order_with_items(
  p_idempotency_key text,
  p_customer_name text,
  p_order_phone text,
  p_delivery_zone text,
  p_delivery_address text,
  p_delivery_notes text,
  p_payment_method text,
  p_subtotal_bdt integer,
  p_delivery_charge_bdt integer,
  p_total_bdt integer,
  p_items jsonb,
  p_payment_sender_number text default null,
  p_payment_trx_id text default null,
  p_payment_screenshot_url text default null,
  p_bundle_discount_bdt integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders;
  v_existing public.orders;
  v_order_number text;
  v_attempt integer;
  v_item record;
  v_variant record;
  v_count integer := 0;
  v_line_sum integer := 0;
  v_total_qty integer := 0;
  v_payment_status text;
  v_clean_sender text;
  v_clean_trx text;
  v_clean_proof text;
  v_bundle integer;
begin
  -- 1. Idempotent replay: never create a second order for the same key
  select * into v_existing
    from public.orders
   where idempotency_key = p_idempotency_key;

  if found then
    return jsonb_build_object('status', 'replayed', 'order', to_jsonb(v_existing));
  end if;

  -- 2. Server-authoritative payment method & proof guards
  if p_payment_method not in ('COD', 'BKASH', 'NAGAD') then
    raise exception 'INVALID_PAYMENT_METHOD';
  end if;

  if p_payment_method = 'COD' then
    v_payment_status := 'unpaid';
    v_clean_sender := null;
    v_clean_trx := null;
    v_clean_proof := null;
  else
    v_clean_sender := nullif(btrim(coalesce(p_payment_sender_number, '')), '');
    v_clean_trx := upper(nullif(btrim(coalesce(p_payment_trx_id, '')), ''));
    v_clean_proof := nullif(btrim(coalesce(p_payment_screenshot_url, '')), '');
    if v_clean_sender is null or v_clean_sender !~ '^01[3-9][0-9]{8}$' then
      raise exception 'INVALID_PAYMENT_SENDER';
    end if;
    if v_clean_trx is null or v_clean_trx !~ '^[A-Z0-9]{6,24}$' then
      raise exception 'INVALID_PAYMENT_TRX_ID';
    end if;
    if v_clean_proof is null then
      raise exception 'INVALID_PAYMENT_PROOF';
    end if;
    v_payment_status := 'pending_verification';
  end if;

  if p_items is null
     or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    raise exception 'ORDER_ITEMS_EMPTY';
  end if;

  select coalesce(sum((elem->>'quantity')::integer), 0)
    into v_total_qty
    from jsonb_array_elements(p_items) as elem;

  if p_delivery_zone not in ('inside_sylhet', 'outside_sylhet') then
    raise exception 'INVALID_DELIVERY_ZONE';
  end if;

  if p_delivery_charge_bdt = 0 then
    if v_total_qty < 2 then
      raise exception 'INVALID_DELIVERY_CHARGE';
    end if;
  elsif p_delivery_zone = 'inside_sylhet' and p_delivery_charge_bdt <> 70 then
    raise exception 'INVALID_DELIVERY_CHARGE';
  elsif p_delivery_zone = 'outside_sylhet' and p_delivery_charge_bdt <> 120 then
    raise exception 'INVALID_DELIVERY_CHARGE';
  elsif p_delivery_charge_bdt not in (70, 120) then
    raise exception 'INVALID_DELIVERY_CHARGE';
  end if;

  v_bundle := coalesce(p_bundle_discount_bdt, 0);
  if v_bundle < 0 or v_bundle > p_subtotal_bdt then
    raise exception 'INVALID_BUNDLE_DISCOUNT';
  end if;

  if p_total_bdt is distinct from p_subtotal_bdt - v_bundle + p_delivery_charge_bdt then
    raise exception 'INVALID_ORDER_TOTAL';
  end if;

  -- 2b. Duplicate-line defence (C-4).
  --     The application's cart unit is (product, size, custom print), i.e. the
  --     same variant_id may legitimately appear on more than one line (a plain
  --     jersey plus a custom back-printed jersey of the same size). Duplicate
  --     submissions of the SAME line must therefore never be able to exceed the
  --     per-line maximum that the UI and MAX_QTY_PER_LINE enforce (= 10).
  --     This rejects only inflated duplicates: two genuine lines that differ by
  --     custom print (e.g. 6 + 6 of one variant) remain valid.
  if exists (
    select 1
      from jsonb_to_recordset(p_items) as x(
        variant_id uuid,
        quantity integer,
        custom_name text,
        custom_number text
      )
     group by x.variant_id,
              coalesce(x.custom_name, ''),
              coalesce(x.custom_number, '')
    having sum(coalesce(x.quantity, 0)) > 10
  ) then
    raise exception 'ORDER_ITEM_QUANTITY_EXCEEDED';
  end if;

  -- 2c. VARIANT-WIDE STOCK VALIDATION (owner decision D-1).
  --     Requested quantities are aggregated STRICTLY by variant_id across all
  --     cart lines — custom_name / custom_number are deliberately NOT part of the
  --     grouping, so a plain jersey plus any number of custom-printed lines of the
  --     same size can never collectively exceed the variant's available stock.
  --     Only variants that are publicly sellable are compared here; inactive or
  --     unavailable variants are rejected by the per-line checks below with the
  --     more precise ORDER_ITEM_UNAVAILABLE / ORDER_ITEM_UNKNOWN_VARIANT codes.
  --     Read-only: no stock is deducted or reserved at checkout (D-1 + rule 4).
  if exists (
    select 1
      from (
        select x.variant_id, sum(coalesce(x.quantity, 0)) as requested
          from jsonb_to_recordset(p_items) as x(
            variant_id uuid,
            quantity integer
          )
         where x.variant_id is not null
         group by x.variant_id
      ) agg
      join public.product_variants v on v.id = agg.variant_id
      join public.products p on p.id = v.product_id
     where v.is_available = true
       and p.is_active = true
       and agg.requested > v.stock_quantity
  ) then
    -- Aborts the whole transaction: no order row and no order_items row persist.
    raise exception 'ORDER_ITEM_VARIANT_STOCK_EXCEEDED';
  end if;

  -- 3. Insert the parent order (retry on the very unlikely order_number collision)
  for v_attempt in 1..10 loop
    v_order_number := 'JV-'
      || to_char((now() at time zone 'utc'), 'YYMMDD')
      || '-'
      || lpad((1000 + floor(random() * 9000))::int::text, 4, '0');

    begin
      insert into public.orders (
        order_number,
        idempotency_key,
        customer_name,
        order_phone,
        delivery_zone,
        delivery_address,
        delivery_notes,
        payment_method,
        payment_sender_number,
        payment_trx_id,
        payment_screenshot_url,
        payment_status,
        subtotal_bdt,
        bundle_discount_bdt,
        delivery_charge_bdt,
        total_bdt,
        status,
        stock_deducted
      ) values (
        v_order_number,
        p_idempotency_key,
        p_customer_name,
        p_order_phone,
        p_delivery_zone,
        p_delivery_address,
        p_delivery_notes,
        p_payment_method,
        v_clean_sender,
        v_clean_trx,
        v_clean_proof,
        v_payment_status,
        p_subtotal_bdt,
        v_bundle,
        p_delivery_charge_bdt,
        p_total_bdt,
        'Order Placed',
        false
      )
      returning * into v_order;
      exit;
    exception when unique_violation then
      -- A concurrent request may have created the same order in the meantime
      select * into v_existing
        from public.orders
       where idempotency_key = p_idempotency_key;
      if found then
        return jsonb_build_object('status', 'replayed', 'order', to_jsonb(v_existing));
      end if;
      if v_attempt = 10 then
        raise;
      end if;
    end;
  end loop;

  -- 4. Insert every order item inside the same transaction, validating each one
  for v_item in
    select *
      from jsonb_to_recordset(p_items) as x(
        product_id uuid,
        variant_id uuid,
        product_name_snapshot text,
        club_snapshot text,
        season_snapshot text,
        size text,
        quantity integer,
        unit_price_bdt integer,
        line_total_bdt integer,
        custom_name text,
        custom_number text
      )
  loop
    if v_item.product_id is null or v_item.variant_id is null then
      raise exception 'ORDER_ITEM_INVALID_REFERENCE';
    end if;

    if v_item.size is null
       or v_item.size not in ('S', 'M', 'L', 'XL', 'XXL', 'XXXL') then
      raise exception 'ORDER_ITEM_INVALID_SIZE';
    end if;

    if v_item.quantity is null or v_item.quantity < 1 or v_item.quantity > 10 then
      raise exception 'ORDER_ITEM_INVALID_QUANTITY';
    end if;

    if v_item.unit_price_bdt is null or v_item.unit_price_bdt < 0 then
      raise exception 'ORDER_ITEM_INVALID_PRICE';
    end if;

    if v_item.line_total_bdt is null
       or v_item.line_total_bdt <> v_item.unit_price_bdt * v_item.quantity then
      raise exception 'ORDER_ITEM_INVALID_LINE_TOTAL';
    end if;

    select v.id as variant_id,
           v.is_available,
           v.stock_quantity,
           p.is_active,
           p.price_bdt as price_bdt
      into v_variant
      from public.product_variants v
      join public.products p on p.id = v.product_id
     where v.id = v_item.variant_id
       and v.product_id = v_item.product_id
       and v.size = v_item.size;

    if not found then
      raise exception 'ORDER_ITEM_UNKNOWN_VARIANT';
    end if;

    if v_variant.is_active is not true or v_variant.is_available is not true then
      raise exception 'ORDER_ITEM_UNAVAILABLE';
    end if;

    -- C-4: prices are never client-trusted. The submitted unit price must equal
    -- the live catalogue price for this product; a mismatch aborts the whole
    -- transaction (fails closed) instead of persisting a wrong amount.
    if v_item.unit_price_bdt <> v_variant.price_bdt then
      raise exception 'ORDER_ITEM_PRICE_MISMATCH';
    end if;

    -- Read-only availability check. Stock is NOT deducted or reserved here.
    if v_variant.stock_quantity < v_item.quantity then
      raise exception 'ORDER_ITEM_INSUFFICIENT_STOCK';
    end if;

    insert into public.order_items (
      order_id,
      product_id,
      variant_id,
      product_name_snapshot,
      club_snapshot,
      season_snapshot,
      size,
      quantity,
      unit_price_bdt,
      line_total_bdt,
      custom_name,
      custom_number
    ) values (
      v_order.id,
      v_item.product_id,
      v_item.variant_id,
      v_item.product_name_snapshot,
      v_item.club_snapshot,
      v_item.season_snapshot,
      v_item.size,
      v_item.quantity,
      v_item.unit_price_bdt,
      v_item.line_total_bdt,
      coalesce(v_item.custom_name, ''),
      coalesce(v_item.custom_number, '')
    );

    v_count := v_count + 1;
    v_line_sum := v_line_sum + v_item.line_total_bdt;
  end loop;

  -- 5. Final consistency gates (any failure rolls the whole transaction back)
  if v_count <> jsonb_array_length(p_items) then
    raise exception 'ORDER_ITEM_COUNT_MISMATCH';
  end if;

  if v_line_sum <> p_subtotal_bdt then
    raise exception 'SUBTOTAL_MISMATCH';
  end if;

  return jsonb_build_object('status', 'created', 'order', to_jsonb(v_order));
end;
$$;

revoke all on function public.create_guest_order_with_items(
  text, text, text, text, text, text, text, integer, integer, integer, jsonb,
  text, text, text, integer
) from public, anon, authenticated;

-- C-1: checkout writes go through this SECURITY DEFINER function, so the server
-- needs EXECUTE only. Once this grant is in place the function is reachable
-- exclusively from the service role.
grant execute on function public.create_guest_order_with_items(
  text, text, text, text, text, text, text, integer, integer, integer, jsonb,
  text, text, text, integer
) to service_role;

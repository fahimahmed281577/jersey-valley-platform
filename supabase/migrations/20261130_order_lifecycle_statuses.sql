-- =============================================================================
-- JERSEY VALLEY — ORDER LIFECYCLE MIGRATION (6 STATUSES + ATOMIC STOCK RESTORE)
-- =============================================================================
-- Idempotent migration: safe to re-run in Supabase SQL Editor.
--   • Extends `public.orders.status` CHECK constraint to support all 6 statuses:
--     'Order Placed', 'Confirmed', 'Processing', 'Shipped', 'Delivered', 'Cancelled'
--   • Adds optional `cancel_reason` and `tracking_number` text columns.
--   • Creates atomic `public.transition_order_status(...)` RPC with:
--       - Row-level FOR UPDATE locking
--       - Idempotent stock deduction when moving to Confirmed/Processing/Shipped/Delivered
--       - Idempotent stock restoration when moving to Cancelled (if stock was deducted)
--   • Grants explicit `service_role` permissions and reloads PostgREST schema cache.
-- =============================================================================

-- 1. Update `public.orders.status` CHECK constraint to include 'Processing'
do $$
declare
  v_conname text;
begin
  for v_conname in
    select c.conname
      from pg_constraint c
     where c.conrelid = 'public.orders'::regclass
       and c.contype = 'c'
       and pg_get_constraintdef(c.oid) ilike '%status%'
       and pg_get_constraintdef(c.oid) not ilike '%payment_status%'
  loop
    execute format('alter table public.orders drop constraint %I', v_conname);
  end loop;
end
$$;

alter table public.orders
  add constraint chk_orders_status
  check (
    status in (
      'Order Placed',
      'Confirmed',
      'Processing',
      'Shipped',
      'Delivered',
      'Cancelled'
    )
  );

-- 2. Optional lifecycle metadata columns
alter table public.orders
  add column if not exists cancel_reason text,
  add column if not exists tracking_number text;

-- 3. Atomic Order Lifecycle Transition RPC (idempotent stock deduct & restore)
create or replace function public.transition_order_status(
  p_order_id uuid,
  p_target_status text,
  p_cancel_reason text default null,
  p_tracking_number text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders;
  v_item record;
  v_variant record;
  v_clean_reason text;
  v_clean_tracking text;
  v_stock_action text := 'none';
begin
  if p_target_status not in (
    'Order Placed',
    'Confirmed',
    'Processing',
    'Shipped',
    'Delivered',
    'Cancelled'
  ) then
    raise exception 'INVALID_ORDER_STATUS';
  end if;

  select * into v_order
    from public.orders
   where id = p_order_id
   for update;

  if not found then
    raise exception 'ORDER_NOT_FOUND';
  end if;

  v_clean_reason := nullif(btrim(coalesce(p_cancel_reason, '')), '');
  v_clean_tracking := nullif(btrim(coalesce(p_tracking_number, '')), '');

  -- Prevent cancelling an already delivered order or reopening a cancelled order
  if v_order.status = 'Delivered' and p_target_status = 'Cancelled' then
    raise exception 'INVALID_ORDER_TRANSITION';
  end if;

  if v_order.status = 'Cancelled' and p_target_status <> 'Cancelled' then
    raise exception 'INVALID_ORDER_TRANSITION';
  end if;

  -- Idempotent replay when already at target status
  if v_order.status = p_target_status then
    update public.orders
       set cancel_reason = coalesce(v_clean_reason, cancel_reason),
           tracking_number = coalesce(v_clean_tracking, tracking_number),
           updated_at = now()
     where id = p_order_id
     returning * into v_order;

    return jsonb_build_object(
      'result', 'unchanged',
      'order_id', v_order.id,
      'order_status', v_order.status,
      'stock_deducted', v_order.stock_deducted,
      'stock_action', 'none'
    );
  end if;

  -- Case A: Transition to Cancelled -> restore stock idempotently if previously deducted
  if p_target_status = 'Cancelled' then
    if v_order.stock_deducted = true then
      for v_item in
        select oi.variant_id, sum(oi.quantity)::integer as total_qty
          from public.order_items oi
         where oi.order_id = p_order_id
           and oi.variant_id is not null
         group by oi.variant_id
         order by oi.variant_id
      loop
        update public.product_variants
           set stock_quantity = stock_quantity + v_item.total_qty,
               is_available = true,
               updated_at = now()
         where id = v_item.variant_id;
      end loop;
      v_stock_action := 'restored';
    end if;

    update public.orders
       set status = 'Cancelled',
           stock_deducted = false,
           cancel_reason = coalesce(v_clean_reason, cancel_reason),
           updated_at = now()
     where id = p_order_id
     returning * into v_order;

    return jsonb_build_object(
      'result', 'updated',
      'order_id', v_order.id,
      'order_status', v_order.status,
      'stock_deducted', v_order.stock_deducted,
      'stock_action', v_stock_action
    );
  end if;

  -- Case B: Transition to Confirmed / Processing / Shipped / Delivered -> deduct stock once if not deducted
  if p_target_status in ('Confirmed', 'Processing', 'Shipped', 'Delivered')
     and v_order.stock_deducted = false then
    for v_item in
      select oi.variant_id, sum(oi.quantity)::integer as total_qty
        from public.order_items oi
       where oi.order_id = p_order_id
         and oi.variant_id is not null
       group by oi.variant_id
       order by oi.variant_id
    loop
      select id, stock_quantity
        into v_variant
        from public.product_variants
       where id = v_item.variant_id
       for update;

      if not found then
        raise exception 'VARIANT_NOT_FOUND';
      end if;

      if v_variant.stock_quantity < v_item.total_qty then
        raise exception 'INSUFFICIENT_STOCK';
      end if;

      update public.product_variants
         set stock_quantity = stock_quantity - v_item.total_qty,
             updated_at = now()
       where id = v_item.variant_id;
    end loop;
    v_stock_action := 'deducted';
  end if;

  update public.orders
     set status = p_target_status,
         stock_deducted = case
           when p_target_status in ('Confirmed', 'Processing', 'Shipped', 'Delivered') then true
           else stock_deducted
         end,
         confirmed_at = case
           when p_target_status in ('Confirmed', 'Processing', 'Shipped', 'Delivered')
             then coalesce(confirmed_at, now())
           else confirmed_at
         end,
         tracking_number = coalesce(v_clean_tracking, tracking_number),
         updated_at = now()
   where id = p_order_id
   returning * into v_order;

  return jsonb_build_object(
    'result', 'updated',
    'order_id', v_order.id,
    'order_status', v_order.status,
    'stock_deducted', v_order.stock_deducted,
    'stock_action', v_stock_action
  );
end;
$$;

revoke all on function public.transition_order_status(uuid, text, text, text)
  from public, anon, authenticated;

grant execute on function public.transition_order_status(uuid, text, text, text)
  to service_role;

grant select, insert, update, delete on all tables in schema public to service_role;

notify pgrst, 'reload schema';

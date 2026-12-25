-- Preserve already-verified checkout validation and banned-customer checks.
CREATE OR REPLACE FUNCTION public.validate_storefront_order()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  line     jsonb;
  prod     public.products%rowtype;
  gov      public.governorates%rowtype;
  eff      numeric;
  paid     numeric;
  qty      integer;
  sub      numeric := 0;
  lines    integer := 0;
  requested_qty numeric;
  phone    text;
begin
  -- trusted callers: team members, the SQL editor and the service role (seeding / maintenance)
  if public.is_staff() or (auth.uid() is null and current_user not in ('anon', 'authenticated')) then
    return new;
  end if;

  -- Anonymous checkout may have no auth user yet. A session, when present, still owns the row.
  new.owner_id          := auth.uid();
  new.status            := 'pending';
  new.source            := 'storefront';
  new.payment           := 'cod';
  new.customer_id       := 'guest-store';
  new.inventory_applied := false;
  new.placed_at         := now();
  new.history           := jsonb_build_array(jsonb_build_object('status', 'pending', 'at', now(), 'by', 'storefront'));

  insert into public.customers (id, name, email, phone, city)
  values ('guest-store', 'Store guest', 'guest@glowora.shop', '', '')
  on conflict (id) do nothing;

  if jsonb_typeof(new.items) <> 'array' or jsonb_array_length(new.items) not between 1 and 50 then
    raise exception 'Order needs between 1 and 50 items' using errcode = '22023';
  end if;

  for line in select value from jsonb_array_elements(new.items) loop
    select * into prod from public.products where id = line ->> 'id' and status = 'active';
    if not found then
      raise exception 'Unknown or unavailable product: %', coalesce(line ->> 'id', '?') using errcode = '22023';
    end if;
    qty  := coalesce((line ->> 'qty')::integer, 0);
    paid := coalesce((line ->> 'price')::numeric, -1);
    if qty < 1 or qty > 20 then
      raise exception 'Invalid quantity' using errcode = '22023';
    end if;
    -- Count repeated cart lines for the same product, not just each individual line.
    select coalesce(sum((item ->> 'qty')::integer), 0)
      into requested_qty
      from jsonb_array_elements(new.items) as item
     where item ->> 'id' = prod.id;
    if requested_qty > prod.stock then
      raise exception 'Insufficient stock for %', prod.id using errcode = '22023';
    end if;
    eff := case when prod.discount_price is not null and prod.discount_price > 0 and prod.discount_price < prod.price
                then prod.discount_price else prod.price end;
    -- The storefront's public skincare offer applies only to the Skincare category.
    if paid <> round(eff) and not (prod.category_id = 'Skincare' and paid = round(eff * 0.8)) then
      raise exception 'Price mismatch for %', prod.id using errcode = '22023';
    end if;
    sub   := sub + paid * qty;
    lines := lines + 1;
  end loop;

  phone := coalesce(new.customer ->> 'phone', '');
  if phone !~ '^07[0-9]{9}$' then
    raise exception 'Phone must start with 07 and have 11 digits' using errcode = '22023';
  end if;

  select * into gov from public.governorates where id = new.customer ->> 'city' and enabled;
  if not found then
    raise exception 'Delivery is not available to this governorate' using errcode = '22023';
  end if;

  new.subtotal := sub;
  new.shipping := gov.delivery_price;
  new.total    := sub + gov.delivery_price;
  return new;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.reject_banned_checkout()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if (new.source = 'storefront' or (auth.uid() is not null and not public.has_permission('orders'))) and exists (
    select 1
    from public.customers c
    where c.is_banned
      and c.id <> 'guest-store'
      and (
        c.owner_id = auth.uid()
        or c.id = new.customer_id
        or (
          coalesce(new.customer ->> 'phone', '') <> ''
          and c.phone = new.customer ->> 'phone'
        )
      )
  ) then
    raise exception 'BANNED' using errcode = 'P0001';
  end if;
  return new;
end;
$function$

;

-- Additive API: deploy database migration before switching the frontend.
alter table public.orders add column if not exists request_id uuid;
create unique index if not exists orders_owner_request_id_unique
  on public.orders(owner_id, request_id) where request_id is not null;

create or replace function public.place_order_idempotent(p_request_id uuid, p_items jsonb, p_customer jsonb)
returns setof public.orders
language plpgsql
security invoker
set search_path = ''
as $$
declare
  buyer uuid := auth.uid();
  saved public.orders%rowtype;
  raw_id text;
  order_id text;
  attempts integer := 0;
begin
  if buyer is null or coalesce(auth.jwt()->>'is_anonymous','false') = 'true' or public.is_staff() then
    raise exception 'CUSTOMER_LOGIN_REQUIRED' using errcode = '42501';
  end if;
  if p_request_id is null then raise exception 'Request ID is required' using errcode = '22023'; end if;
  -- Serializes retries for exactly this customer and request key.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(buyer::text || ':' || p_request_id::text, 0));
  select * into saved from public.orders where owner_id=buyer and request_id=p_request_id;
  if found then
    if saved.items is distinct from p_items or saved.customer is distinct from p_customer then
      raise exception 'Request ID was already used with a different order' using errcode='22023';
    end if;
    return next saved;
    return;
  end if;
  loop
    raw_id := public.next_order_id();
    order_id := 'GL-' || pg_catalog.lpad(pg_catalog.substring(raw_id, 4), greatest(3, pg_catalog.length(pg_catalog.substring(raw_id, 4))), '0');
    begin
      insert into public.orders(id,request_id,items,customer,total,source,owner_id)
      values (order_id,p_request_id,p_items,p_customer,0,'storefront',buyer)
      returning * into saved;
      return next saved;
      return;
    exception when unique_violation then
      -- Legacy clients allocated IDs locally; skip any already allocated ID.
      attempts := attempts + 1;
      if attempts >= 64 then raise exception 'Could not allocate order number; contact support'; end if;
    end;
  end loop;
end;
$$;
revoke execute on function public.place_order_idempotent(uuid,jsonb,jsonb) from public,anon;
grant execute on function public.place_order_idempotent(uuid,jsonb,jsonb) to authenticated;

create or replace function public.advance_order_atomic(p_order_id text, p_action text, p_return_reason text default '')
returns setof public.orders
language plpgsql
security invoker
set search_path = ''
as $$
declare
  current_order public.orders%rowtype;
  saved public.orders%rowtype;
  target text;
  item record;
  applied boolean;
  actor_email text := coalesce(auth.jwt()->>'email','staff');
  reason text;
begin
  if auth.uid() is null or not public.has_permission('orders') or coalesce(auth.jwt()->>'is_anonymous','false')='true' then
    raise exception 'ORDER_PERMISSION_REQUIRED' using errcode='42501';
  end if;
  select * into current_order from public.orders where id=p_order_id for update;
  if not found then raise exception 'ORDER_NOT_FOUND'; end if;
  target := case p_action when 'approve' then 'preparing' when 'prepared' then 'out' when 'deliver' then 'delivered' when 'return' then 'returned' else null end;
  if target is null then raise exception 'INVALID_ACTION' using errcode='22023'; end if;
  -- A replay of the same transition is harmless; no double stock update.
  if current_order.status=target then return next current_order; return; end if;
  if not ((current_order.status='pending' and target='preparing') or
          (current_order.status='preparing' and target='out') or
          (current_order.status='out' and target in ('delivered','returned'))) then
    raise exception 'ILLEGAL_ORDER_TRANSITION' using errcode='22023';
  end if;
  reason := case when target='returned' then pg_catalog.left(pg_catalog.btrim(coalesce(p_return_reason,'')),500) else current_order.return_reason end;
  if target='returned' and pg_catalog.length(reason)<2 then raise exception 'RETURN_REASON_REQUIRED' using errcode='22023'; end if;
  applied := current_order.inventory_applied;
  if (target='delivered' and not applied) or (target='returned' and applied) then
    -- Group repeated lines and lock/update products in a stable order.
    for item in select value->>'id' as id, sum((value->>'qty')::integer)::integer as qty
                  from pg_catalog.jsonb_array_elements(current_order.items)
                 group by value->>'id' order by value->>'id' loop
      if item.id is null or item.qty is null or item.qty<=0 then raise exception 'INVALID_ORDER_ITEM'; end if;
      if target='delivered' then
        update public.products set stock=stock-item.qty where id=item.id and stock>=item.qty;
      else
        update public.products set stock=stock+item.qty where id=item.id;
      end if;
      if not found then raise exception 'INSUFFICIENT_STOCK_OR_MISSING_PRODUCT' using errcode='22023'; end if;
    end loop;
    applied := target='delivered';
  end if;
  update public.orders set status=target, inventory_applied=applied,return_reason=reason,
    history=coalesce(history,'[]'::jsonb)||pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('status',target,'at',pg_catalog.now(),'by',actor_email))
    where id=p_order_id returning * into saved;
  insert into public.audit_log(at,email,message) values(pg_catalog.clock_timestamp(),actor_email,p_order_id || ' → ' || target);
  return next saved;
end;
$$;
revoke execute on function public.advance_order_atomic(text,text,text) from public,anon;
grant execute on function public.advance_order_atomic(text,text,text) to authenticated;

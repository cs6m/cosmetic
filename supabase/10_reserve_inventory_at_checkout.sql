-- Reserve sellable inventory on order creation (including legacy checkout clients).
-- Keep existing return/delivery RPC behavior: inventory_applied prevents a second debit.
lock table public.orders in share row exclusive mode;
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
  reservation record;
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

  -- Lock every referenced product in deterministic order before checking stock and price.
  perform p.id from public.products p
    where p.id in (select value->>'id' from jsonb_array_elements(new.items))
    order by p.id for update;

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

  -- Reserve stock within the same transaction as the order insert.
  for reservation in select value->>'id' as id, sum((value->>'qty')::integer)::integer as qty
    from jsonb_array_elements(new.items) group by value->>'id' order by value->>'id' loop
    update public.products set stock=stock-reservation.qty
      where id=reservation.id and status='active' and stock>=reservation.qty;
    if not found then raise exception 'Insufficient stock for %', reservation.id using errcode='22023'; end if;
  end loop;
  new.inventory_applied := true;

  new.subtotal := sub;
  new.shipping := gov.delivery_price;
  new.total    := sub + gov.delivery_price;
  return new;
end;
$function$;

-- Reserve existing outstanding orders exactly once; abort entirely if stock is inadequate.
do $backfill$
declare item record;
begin
  for item in select l.value->>'id' as id, sum((l.value->>'qty')::integer)::integer as qty
    from public.orders o cross join lateral pg_catalog.jsonb_array_elements(o.items) l
    where o.status in ('pending','confirmed','preparing','out') and not o.inventory_applied
    group by l.value->>'id' order by l.value->>'id' loop
    if item.id is null or item.qty is null or item.qty<=0 then raise exception 'Invalid outstanding order item'; end if;
    update public.products set stock=stock-item.qty where id=item.id and stock>=item.qty;
    if not found then raise exception 'Insufficient stock to reserve existing orders for %', item.id; end if;
  end loop;
  update public.orders set inventory_applied=true where status in ('pending','confirmed','preparing','out') and not inventory_applied;
end;
$backfill$;

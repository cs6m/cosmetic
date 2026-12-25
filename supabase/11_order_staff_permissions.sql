-- Order-only staff may process orders, not directly edit catalog prices or stock.
create schema if not exists glowora_internal;
revoke all on schema glowora_internal from public, anon, authenticated;
grant usage on schema glowora_internal to authenticated;
CREATE OR REPLACE FUNCTION glowora_internal.advance_order_atomic(p_order_id text, p_action text, p_return_reason text DEFAULT ''::text)
 RETURNS SETOF public.orders
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$;
revoke all on function glowora_internal.advance_order_atomic(text,text,text) from public, anon, authenticated;
grant execute on function glowora_internal.advance_order_atomic(text,text,text) to authenticated;
create or replace function public.advance_order_atomic(p_order_id text,p_action text,p_return_reason text default '')
returns setof public.orders
language sql security invoker set search_path = ''
as $$ select * from glowora_internal.advance_order_atomic(p_order_id,p_action,p_return_reason) $$;
revoke execute on function public.advance_order_atomic(text,text,text) from public, anon;
grant execute on function public.advance_order_atomic(text,text,text) to authenticated;
alter policy "products admin update" on public.products
using ((public.is_admin() or public.has_permission('products')) and coalesce(auth.jwt()->>'is_anonymous','false')='false')
with check ((public.is_admin() or public.has_permission('products')) and coalesce(auth.jwt()->>'is_anonymous','false')='false');
alter policy "orders admin update" on public.orders
using (public.is_admin() and coalesce(auth.jwt()->>'is_anonymous','false')='false')
with check (public.is_admin() and coalesce(auth.jwt()->>'is_anonymous','false')='false');
alter policy "orders admin delete" on public.orders
using (public.is_admin() and coalesce(auth.jwt()->>'is_anonymous','false')='false');
alter policy "orders checkout insert" on public.orders
with check (public.is_admin() or (not public.is_staff() and status='pending' and source='storefront' and owner_id=auth.uid() and coalesce(auth.jwt()->>'is_anonymous','false')='false'));

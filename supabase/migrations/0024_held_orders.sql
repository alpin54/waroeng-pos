-- 0024: Hold / resume POS orders.
--
-- held_orders existed since 0006 but was written directly through RLS with
-- no validation of the cart snapshot and no protection against two cashiers
-- resuming the same order. Now:
--   * hold_pos_order / resume_held_order / cancel_held_order are the only
--     write path (direct insert/update/delete revoked).
--   * The snapshot is validated and normalised by the database: every line
--     must reference an active product (and an active variant of it), with an
--     integer quantity 1..999. Product names are re-read from the catalogue.
--     Prices are NOT stored: the POS reprices from the current catalogue on
--     resume and checkout_sale recomputes totals anyway.
--   * Holding is idempotent on the client-generated id.
--   * Resume locks the row, so an order can be resumed exactly once.
--   * Any user with access to the outlet may resume or cancel (shift
--     handover); cancel and resume are audited.

alter table held_orders
  add column if not exists label text,
  add column if not exists item_count integer not null default 0,
  add column if not exists resumed_by uuid references profiles(id),
  add column if not exists resumed_at timestamptz,
  add column if not exists cancelled_by uuid references profiles(id),
  add column if not exists cancelled_at timestamptz,
  add column if not exists cancel_reason text;

drop policy if exists held_orders_write on held_orders;
revoke insert, update, delete on held_orders from authenticated, anon;

-- Maximum number of orders on hold at one outlet at the same time.
insert into app_settings (key, value, description)
values ('pos.max_held_orders', '30'::jsonb, 'Jumlah maksimum pesanan ditahan per outlet')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------

create or replace function _require_active_user()
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'Sesi tidak valid, silakan login ulang' using errcode = '42501';
  end if;
  if not exists (select 1 from profiles where id = v_user and is_active) then
    raise exception 'Akun Anda tidak aktif' using errcode = '42501';
  end if;
  return v_user;
end;
$$;

revoke all on function _require_active_user() from public, authenticated, anon;

-- ---------------------------------------------------------------------
-- p_payload:
--   id            uuid (client generated; makes the call idempotent)
--   outlet_id     uuid
--   order_type    dine_in | takeaway | delivery
--   table_number  text (dine_in only)
--   label         text (customer name / note shown in the list)
--   order_notes   text
--   discount      numeric >= 0
--   lines         [{product_id, variant_id, quantity, notes}]

create or replace function hold_pos_order(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := _require_active_user();
  v_id uuid;
  v_outlet uuid;
  v_order_type order_type;
  v_existing held_orders%rowtype;
  v_line jsonb;
  v_lines jsonb := '[]'::jsonb;
  v_product uuid;
  v_variant uuid;
  v_qty numeric;
  v_name text;
  v_count integer := 0;
  v_discount numeric;
  v_max integer;
  v_label text;
begin
  begin
    v_id := (p_payload->>'id')::uuid;
    v_outlet := (p_payload->>'outlet_id')::uuid;
    v_order_type := coalesce(p_payload->>'order_type', 'dine_in')::order_type;
  exception when others then
    raise exception 'Data pesanan tidak valid';
  end;
  if v_id is null then
    raise exception 'ID pesanan wajib diisi';
  end if;
  if v_outlet is null or not auth_has_outlet_access(v_outlet) then
    raise exception 'Anda tidak memiliki akses ke outlet ini' using errcode = '42501';
  end if;

  -- Idempotent replay (double tap / retry after a network error).
  select * into v_existing from held_orders where id = v_id;
  if found then
    if v_existing.cashier_id <> v_user or v_existing.outlet_id <> v_outlet then
      raise exception 'ID pesanan sudah dipakai';
    end if;
    return jsonb_build_object('held_order_id', v_id, 'replayed', true);
  end if;

  if jsonb_typeof(p_payload->'lines') is distinct from 'array'
     or jsonb_array_length(p_payload->'lines') = 0 then
    raise exception 'Pesanan masih kosong';
  end if;
  if jsonb_array_length(p_payload->'lines') > 100 then
    raise exception 'Pesanan terlalu banyak baris';
  end if;

  for v_line in select value from jsonb_array_elements(p_payload->'lines') loop
    begin
      v_product := (v_line->>'product_id')::uuid;
      v_variant := nullif(v_line->>'variant_id', '')::uuid;
      v_qty := (v_line->>'quantity')::numeric;
    exception when others then
      raise exception 'Data item pesanan tidak valid';
    end;
    if v_qty is null or v_qty <> trunc(v_qty) or v_qty < 1 or v_qty > 999 then
      raise exception 'Jumlah item harus bilangan bulat 1–999';
    end if;

    select p.name into v_name from products p where p.id = v_product and p.is_active;
    if v_name is null then
      raise exception 'Produk tidak ditemukan atau tidak aktif';
    end if;
    if v_variant is not null then
      select v_name || ' - ' || v.name into v_name
      from product_variants v
      where v.id = v_variant and v.product_id = v_product and v.is_active;
      if not found then
        raise exception 'Varian produk tidak ditemukan atau tidak aktif';
      end if;
    end if;

    v_lines := v_lines || jsonb_build_object(
      'product_id', v_product,
      'variant_id', v_variant,
      'name', v_name,
      'quantity', v_qty::integer,
      'notes', left(trim(coalesce(v_line->>'notes', '')), 200)
    );
    v_count := v_count + v_qty::integer;
  end loop;

  v_discount := coalesce(nullif(p_payload->>'discount', '')::numeric, 0);
  if v_discount < 0 then
    raise exception 'Diskon tidak boleh negatif';
  end if;

  -- Serialise holds per outlet so the cap cannot be exceeded concurrently.
  perform 1 from outlets where id = v_outlet for update;
  select coalesce((value #>> '{}')::integer, 30) into v_max from app_settings where key = 'pos.max_held_orders';
  if (select count(*) from held_orders where outlet_id = v_outlet and status = 'held') >= coalesce(v_max, 30) then
    raise exception 'Terlalu banyak pesanan ditahan di outlet ini. Selesaikan atau batalkan pesanan lama.';
  end if;

  v_label := nullif(left(trim(coalesce(p_payload->>'label', '')), 60), '');

  insert into held_orders (id, outlet_id, cashier_id, order_type, table_number, label, item_count, cart_snapshot)
  values (
    v_id, v_outlet, v_user, v_order_type,
    case when v_order_type = 'dine_in'
      then nullif(left(trim(coalesce(p_payload->>'table_number', '')), 20), '') end,
    v_label,
    v_count,
    jsonb_build_object(
      'lines', v_lines,
      'order_notes', left(trim(coalesce(p_payload->>'order_notes', '')), 300),
      'discount', round(v_discount, 0)
    )
  );

  return jsonb_build_object('held_order_id', v_id, 'replayed', false);
end;
$$;

revoke all on function hold_pos_order(jsonb) from public;
grant execute on function hold_pos_order(jsonb) to authenticated;

-- ---------------------------------------------------------------------

create or replace function resume_held_order(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := _require_active_user();
  v_row held_orders%rowtype;
begin
  select * into v_row from held_orders where id = p_id for update;
  if not found or not auth_has_outlet_access(v_row.outlet_id) then
    raise exception 'Pesanan ditahan tidak ditemukan';
  end if;
  if v_row.status <> 'held' then
    raise exception 'Pesanan ini sudah dilanjutkan atau dibatalkan';
  end if;

  update held_orders
  set status = 'resumed', resumed_by = v_user, resumed_at = now()
  where id = p_id;

  if v_row.cashier_id <> v_user then
    insert into audit_logs (actor_id, action, entity_type, entity_id, outlet_id, after_data)
    values (v_user, 'held_order.resume', 'held_order', p_id, v_row.outlet_id,
      jsonb_build_object('held_by', v_row.cashier_id, 'item_count', v_row.item_count));
  end if;

  return jsonb_build_object(
    'id', v_row.id,
    'outlet_id', v_row.outlet_id,
    'order_type', v_row.order_type,
    'table_number', v_row.table_number,
    'label', v_row.label,
    'cart', v_row.cart_snapshot
  );
end;
$$;

revoke all on function resume_held_order(uuid) from public;
grant execute on function resume_held_order(uuid) to authenticated;

-- ---------------------------------------------------------------------

create or replace function cancel_held_order(p_id uuid, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := _require_active_user();
  v_row held_orders%rowtype;
  v_reason text := nullif(left(trim(coalesce(p_reason, '')), 200), '');
begin
  select * into v_row from held_orders where id = p_id for update;
  if not found or not auth_has_outlet_access(v_row.outlet_id) then
    raise exception 'Pesanan ditahan tidak ditemukan';
  end if;
  if v_row.status <> 'held' then
    raise exception 'Pesanan ini sudah dilanjutkan atau dibatalkan';
  end if;

  update held_orders
  set status = 'cancelled', cancelled_by = v_user, cancelled_at = now(), cancel_reason = v_reason
  where id = p_id;

  insert into audit_logs (actor_id, action, entity_type, entity_id, outlet_id, before_data, after_data)
  values (v_user, 'held_order.cancel', 'held_order', p_id, v_row.outlet_id,
    jsonb_build_object('held_by', v_row.cashier_id, 'cart', v_row.cart_snapshot),
    jsonb_build_object('reason', v_reason));
end;
$$;

revoke all on function cancel_held_order(uuid, text) from public;
grant execute on function cancel_held_order(uuid, text) to authenticated;

-- 0017: Stock-transfer workflow, checkout hardening, POS availability,
-- HPP column lock-down and default payment methods.
--
-- Fixes found while wiring the UI:
--   * dispatch never snapshotted the source average cost into
--     stock_transfer_items.unit_cost, so transfers arrived at cost 0.
--   * transfer RPCs trusted a caller-supplied user id and had no role check.
--   * receive accepted partial payloads / over-receipt and silently lost
--     shortages; shortages are now recognised as inventory losses.
--   * checkout_sale trusted client-supplied unit prices and cashier id,
--     ignored recipe units (recipe in kg vs stock in gram) and outlet
--     availability.
--   * column-level REVOKE of total_hpp/unit_hpp_snapshot was a no-op while
--     table-level SELECT was granted (0015), so cashiers could read HPP.

-- ---------------------------------------------------------------------
-- 1. HPP column lock-down (sales / sale_items)
-- ---------------------------------------------------------------------

revoke select on sales from authenticated, anon;
grant select (
  id, invoice_number, outlet_id, cashier_id, shift_id, order_type, table_number,
  order_notes, idempotency_key, subtotal, discount, tax, service_charge,
  grand_total, cash_received, change_amount, status, sold_at, created_at
) on sales to authenticated;

revoke select on sale_items from authenticated, anon;
grant select (
  id, sale_id, product_id, variant_id, product_name_snapshot, quantity,
  unit_price, discount, line_total, notes, created_at
) on sale_items to authenticated;

-- ---------------------------------------------------------------------
-- 2. Default payment methods (configurable afterwards)
-- ---------------------------------------------------------------------

insert into payment_methods (code, name, type, sort_order) values
  ('cash', 'Tunai', 'cash', 1),
  ('qris', 'QRIS', 'qris', 2),
  ('bank_transfer', 'Transfer Bank', 'bank_transfer', 3),
  ('debit', 'Debit', 'debit', 4)
on conflict (code) do nothing;

-- ---------------------------------------------------------------------
-- 3. Location access helpers
-- ---------------------------------------------------------------------

-- Central warehouse locations are visible to every signed-in user (names
-- only; balances stay owner/admin-only) so admins can pick them as a
-- transfer source/destination.
drop policy if exists inventory_locations_select on inventory_locations;
create policy inventory_locations_select on inventory_locations for select
  using (
    outlet_id is null
    or auth_has_outlet_access(outlet_id)
    or exists (select 1 from outlets o where o.id = outlet_id and o.is_central_warehouse)
  );

-- Owner: every location. Admin: central warehouse / non-outlet locations
-- plus outlets they are assigned to. Cashier: never (inventory management).
create or replace function auth_can_manage_location(p_location_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth_is_owner_or_admin() and exists (
    select 1
    from inventory_locations il
    left join outlets o on o.id = il.outlet_id
    where il.id = p_location_id
      and il.is_active
      and (
        il.outlet_id is null
        or coalesce(o.is_central_warehouse, false)
        or auth_has_outlet_access(il.outlet_id)
      )
  );
$$;

grant execute on function auth_can_manage_location(uuid) to authenticated;

-- Converts a quantity expressed in p_unit_id into the inventory item's base
-- unit using unit_conversions (either direction). Raises when no
-- conversion exists so stock is never deducted in the wrong unit.
create or replace function convert_to_base_quantity(p_item_id uuid, p_unit_id uuid, p_quantity numeric, p_strict boolean default true)
returns numeric
language plpgsql
stable
set search_path = public
as $$
declare
  v_base_unit uuid;
  v_factor numeric;
begin
  select base_unit_id into v_base_unit from inventory_items where id = p_item_id;

  if v_base_unit is null then
    raise exception 'Item inventory tidak ditemukan';
  end if;

  if p_unit_id is null or p_unit_id = v_base_unit then
    return p_quantity;
  end if;

  select factor into v_factor from unit_conversions
    where from_unit_id = p_unit_id and to_unit_id = v_base_unit;
  if v_factor is not null then
    return p_quantity * v_factor;
  end if;

  select factor into v_factor from unit_conversions
    where from_unit_id = v_base_unit and to_unit_id = p_unit_id;
  if v_factor is not null then
    return p_quantity / v_factor;
  end if;

  if not p_strict then
    return null;
  end if;

  raise exception 'Konversi satuan untuk item % belum diatur', (select name from inventory_items where id = p_item_id)
    using errcode = 'P0001';
end;
$$;

-- ---------------------------------------------------------------------
-- 4. Stock transfer workflow
-- ---------------------------------------------------------------------

alter table stock_transfers
  add column if not exists cancelled_by uuid references profiles(id),
  add column if not exists cancelled_at timestamptz,
  add column if not exists cancel_reason text;

drop function if exists dispatch_stock_transfer(uuid, uuid);

-- Internal: deducts source stock and snapshots average cost per line.
create or replace function dispatch_stock_transfer(p_transfer_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_transfer stock_transfers%rowtype;
  v_line record;
  v_on_hand numeric(18,4);
  v_avg numeric(16,6);
begin
  if v_user is null or not auth_is_owner_or_admin() then
    raise exception 'Hanya owner atau admin yang dapat mengirim transfer stok' using errcode = '42501';
  end if;

  select * into v_transfer from stock_transfers where id = p_transfer_id for update;

  if v_transfer.id is null then
    raise exception 'Transfer stok tidak ditemukan';
  end if;

  if not auth_can_manage_location(v_transfer.source_location_id) then
    raise exception 'Anda tidak memiliki akses ke lokasi sumber' using errcode = '42501';
  end if;

  if v_transfer.status <> 'draft' then
    raise exception 'Transfer % sudah diproses (status: %)', v_transfer.transfer_number, v_transfer.status
      using errcode = 'P0001';
  end if;

  -- Lock balances in a stable order to avoid deadlocks with concurrent sales.
  for v_line in
    select sti.id, sti.inventory_item_id, sti.quantity_sent, ii.name
    from stock_transfer_items sti
    join inventory_items ii on ii.id = sti.inventory_item_id
    where sti.transfer_id = p_transfer_id
    order by sti.inventory_item_id
  loop
    select quantity_on_hand, average_unit_cost into v_on_hand, v_avg
      from inventory_balances
      where inventory_item_id = v_line.inventory_item_id
        and location_id = v_transfer.source_location_id
      for update;

    if coalesce(v_on_hand, 0) < v_line.quantity_sent then
      raise exception 'Stok % di lokasi sumber tidak mencukupi (tersedia %, dikirim %)',
        v_line.name, coalesce(v_on_hand, 0), v_line.quantity_sent
        using errcode = 'P0001';
    end if;

    update stock_transfer_items set unit_cost = coalesce(v_avg, 0) where id = v_line.id;

    perform record_inventory_movement(
      v_line.inventory_item_id, v_transfer.source_location_id, 'transfer_out',
      -v_line.quantity_sent, coalesce(v_avg, 0), 'stock_transfer', p_transfer_id, v_user,
      'Transfer keluar ' || v_transfer.transfer_number
    );
  end loop;

  update stock_transfers
    set status = 'in_transit', dispatched_by = v_user, dispatched_at = now()
    where id = p_transfer_id;

  insert into audit_logs (actor_id, action, entity_type, entity_id, after_data)
  values (v_user, 'stock_transfer.dispatch', 'stock_transfer', p_transfer_id,
    jsonb_build_object('transfer_number', v_transfer.transfer_number));

  return jsonb_build_object('transfer_id', p_transfer_id, 'status', 'in_transit');
end;
$$;

revoke all on function dispatch_stock_transfer(uuid) from public;
grant execute on function dispatch_stock_transfer(uuid) to authenticated;

-- p_payload: { source_location_id, destination_location_id, transfer_date,
--              notes, dispatch: bool, items: [{inventory_item_id, quantity, notes}] }
create or replace function create_stock_transfer(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_source uuid := nullif(p_payload ->> 'source_location_id', '')::uuid;
  v_dest uuid := nullif(p_payload ->> 'destination_location_id', '')::uuid;
  v_date date := coalesce(
    nullif(p_payload ->> 'transfer_date', '')::date,
    (now() at time zone 'Asia/Jakarta')::date
  );
  v_transfer_id uuid;
  v_number text;
  v_item jsonb;
  v_qty numeric(18,4);
  v_count integer := 0;
begin
  if v_user is null or not auth_is_owner_or_admin() then
    raise exception 'Hanya owner atau admin yang dapat membuat transfer stok' using errcode = '42501';
  end if;

  if v_source is null or v_dest is null then
    raise exception 'Lokasi sumber dan tujuan wajib diisi';
  end if;

  if v_source = v_dest then
    raise exception 'Lokasi sumber dan tujuan tidak boleh sama';
  end if;

  if not auth_can_manage_location(v_source) then
    raise exception 'Lokasi sumber tidak valid atau tidak dapat Anda akses' using errcode = '42501';
  end if;

  if not auth_can_manage_location(v_dest) then
    raise exception 'Lokasi tujuan tidak valid atau tidak dapat Anda akses' using errcode = '42501';
  end if;

  if coalesce(jsonb_typeof(p_payload -> 'items'), '') <> 'array' or jsonb_array_length(p_payload -> 'items') = 0 then
    raise exception 'Minimal satu item harus ditransfer';
  end if;

  if (
    select count(*) <> count(distinct value ->> 'inventory_item_id')
    from jsonb_array_elements(p_payload -> 'items')
  ) then
    raise exception 'Item yang sama tidak boleh diinput lebih dari sekali';
  end if;

  v_number := next_document_number('TRF');

  insert into stock_transfers (transfer_number, source_location_id, destination_location_id,
    transfer_date, status, notes, requested_by)
  values (v_number, v_source, v_dest, v_date, 'draft', nullif(p_payload ->> 'notes', ''), v_user)
  returning id into v_transfer_id;

  for v_item in select * from jsonb_array_elements(p_payload -> 'items')
  loop
    v_qty := (v_item ->> 'quantity')::numeric;

    if v_qty is null or v_qty <= 0 then
      raise exception 'Kuantitas transfer harus lebih dari 0';
    end if;

    if not exists (
      select 1 from inventory_items where id = (v_item ->> 'inventory_item_id')::uuid and is_active
    ) then
      raise exception 'Item inventory tidak valid atau nonaktif';
    end if;

    insert into stock_transfer_items (transfer_id, inventory_item_id, quantity_sent, notes)
    values (v_transfer_id, (v_item ->> 'inventory_item_id')::uuid, v_qty, nullif(v_item ->> 'notes', ''));

    v_count := v_count + 1;
  end loop;

  insert into audit_logs (actor_id, action, entity_type, entity_id, after_data)
  values (v_user, 'stock_transfer.create', 'stock_transfer', v_transfer_id,
    jsonb_build_object('transfer_number', v_number, 'items', v_count));

  if coalesce((p_payload ->> 'dispatch')::boolean, false) then
    perform dispatch_stock_transfer(v_transfer_id);
  end if;

  return jsonb_build_object(
    'transfer_id', v_transfer_id,
    'transfer_number', v_number,
    'status', case when coalesce((p_payload ->> 'dispatch')::boolean, false) then 'in_transit' else 'draft' end
  );
end;
$$;

revoke all on function create_stock_transfer(jsonb) from public;
grant execute on function create_stock_transfer(jsonb) to authenticated;

-- p_payload: { transfer_id, notes, items: [{transfer_item_id, quantity_received, notes}] }
-- Every line must be present. 0 <= received <= sent. Shortages are recorded
-- as an inventory loss at the source location (the stock already left it
-- on dispatch), so the cost is recognised instead of silently vanishing.
create or replace function receive_stock_transfer(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_transfer_id uuid := (p_payload ->> 'transfer_id')::uuid;
  v_transfer stock_transfers%rowtype;
  v_line record;
  v_payload_item jsonb;
  v_received numeric(18,4);
  v_shortage_value numeric(16,2) := 0;
  v_line_count integer;
begin
  if v_user is null or not auth_is_owner_or_admin() then
    raise exception 'Hanya owner atau admin yang dapat menerima transfer stok' using errcode = '42501';
  end if;

  select * into v_transfer from stock_transfers where id = v_transfer_id for update;

  if v_transfer.id is null then
    raise exception 'Transfer stok tidak ditemukan';
  end if;

  if not auth_can_manage_location(v_transfer.destination_location_id) then
    raise exception 'Anda tidak memiliki akses ke lokasi tujuan' using errcode = '42501';
  end if;

  if v_transfer.status <> 'in_transit' then
    raise exception 'Transfer % tidak dapat diterima (status: %)', v_transfer.transfer_number, v_transfer.status
      using errcode = 'P0001';
  end if;

  select count(*) into v_line_count from stock_transfer_items where transfer_id = v_transfer_id;

  if coalesce(jsonb_typeof(p_payload -> 'items'), '') <> 'array'
     or jsonb_array_length(p_payload -> 'items') <> v_line_count
     or (select count(distinct value ->> 'transfer_item_id') from jsonb_array_elements(p_payload -> 'items')) <> v_line_count then
    raise exception 'Jumlah diterima wajib diisi untuk setiap item transfer';
  end if;

  for v_line in
    select sti.*, ii.name as item_name
    from stock_transfer_items sti
    join inventory_items ii on ii.id = sti.inventory_item_id
    where sti.transfer_id = v_transfer_id
    order by sti.inventory_item_id
    for update of sti
  loop
    v_payload_item := null;
    select value into v_payload_item
      from jsonb_array_elements(p_payload -> 'items')
      where (value ->> 'transfer_item_id')::uuid = v_line.id;

    if v_payload_item is null then
      raise exception 'Item transfer % tidak ada pada data penerimaan', v_line.item_name;
    end if;

    v_received := (v_payload_item ->> 'quantity_received')::numeric;

    if v_received is null or v_received < 0 then
      raise exception 'Jumlah diterima untuk % tidak valid', v_line.item_name;
    end if;

    if v_received > v_line.quantity_sent then
      raise exception 'Jumlah diterima % (%) melebihi jumlah dikirim (%)',
        v_line.item_name, v_received, v_line.quantity_sent;
    end if;

    update stock_transfer_items
      set quantity_received = v_received,
          notes = coalesce(nullif(v_payload_item ->> 'notes', ''), notes)
      where id = v_line.id;

    if v_received > 0 then
      perform record_inventory_movement(
        v_line.inventory_item_id, v_transfer.destination_location_id, 'transfer_in',
        v_received, v_line.unit_cost, 'stock_transfer', v_transfer_id, v_user,
        'Transfer masuk ' || v_transfer.transfer_number
      );
    end if;

    if v_received < v_line.quantity_sent then
      insert into inventory_wastes (inventory_item_id, location_id, quantity, unit_cost, reason, notes, recorded_by)
      values (
        v_line.inventory_item_id, v_transfer.source_location_id,
        v_line.quantity_sent - v_received, v_line.unit_cost, 'lainnya',
        'Selisih penerimaan transfer ' || v_transfer.transfer_number
          || coalesce(': ' || nullif(v_payload_item ->> 'notes', ''), ''),
        v_user
      );
      v_shortage_value := v_shortage_value + round((v_line.quantity_sent - v_received) * v_line.unit_cost, 2);
    end if;
  end loop;

  update stock_transfers
    set status = 'received', received_by = v_user, received_at = now(),
        notes = case
          when nullif(p_payload ->> 'notes', '') is null then notes
          else concat_ws(E'\n', notes, 'Penerimaan: ' || (p_payload ->> 'notes'))
        end
    where id = v_transfer_id;

  insert into audit_logs (actor_id, action, entity_type, entity_id, after_data)
  values (v_user, 'stock_transfer.receive', 'stock_transfer', v_transfer_id,
    jsonb_build_object('transfer_number', v_transfer.transfer_number, 'shortage_value', v_shortage_value));

  return jsonb_build_object('transfer_id', v_transfer_id, 'status', 'received', 'shortage_value', v_shortage_value);
end;
$$;

revoke all on function receive_stock_transfer(jsonb) from public;
grant execute on function receive_stock_transfer(jsonb) to authenticated;

-- Draft: simply cancelled. In transit: stock is returned to the source at
-- the dispatched cost (reversal movement). Received/cancelled: rejected.
create or replace function cancel_stock_transfer(p_transfer_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_transfer stock_transfers%rowtype;
  v_line record;
begin
  if v_user is null or not auth_is_owner_or_admin() then
    raise exception 'Hanya owner atau admin yang dapat membatalkan transfer stok' using errcode = '42501';
  end if;

  if nullif(trim(coalesce(p_reason, '')), '') is null then
    raise exception 'Alasan pembatalan wajib diisi';
  end if;

  select * into v_transfer from stock_transfers where id = p_transfer_id for update;

  if v_transfer.id is null then
    raise exception 'Transfer stok tidak ditemukan';
  end if;

  if not auth_can_manage_location(v_transfer.source_location_id) then
    raise exception 'Anda tidak memiliki akses ke lokasi sumber' using errcode = '42501';
  end if;

  if v_transfer.status not in ('draft', 'in_transit') then
    raise exception 'Transfer % tidak dapat dibatalkan (status: %)', v_transfer.transfer_number, v_transfer.status
      using errcode = 'P0001';
  end if;

  if v_transfer.status = 'in_transit' then
    for v_line in
      select * from stock_transfer_items where transfer_id = p_transfer_id order by inventory_item_id
    loop
      perform record_inventory_movement(
        v_line.inventory_item_id, v_transfer.source_location_id, 'transfer_in',
        v_line.quantity_sent, v_line.unit_cost, 'stock_transfer_cancel', p_transfer_id, v_user,
        'Pembatalan transfer ' || v_transfer.transfer_number
      );
    end loop;
  end if;

  update stock_transfers
    set status = 'cancelled', cancelled_by = v_user, cancelled_at = now(), cancel_reason = trim(p_reason)
    where id = p_transfer_id;

  insert into audit_logs (actor_id, action, entity_type, entity_id, before_data, after_data)
  values (v_user, 'stock_transfer.cancel', 'stock_transfer', p_transfer_id,
    jsonb_build_object('status', v_transfer.status),
    jsonb_build_object('status', 'cancelled', 'reason', trim(p_reason)));

  return jsonb_build_object('transfer_id', p_transfer_id, 'status', 'cancelled');
end;
$$;

revoke all on function cancel_stock_transfer(uuid, text) from public;
grant execute on function cancel_stock_transfer(uuid, text) to authenticated;

-- Transfers are written only through the RPCs above.
drop policy if exists stock_transfers_write on stock_transfers;
drop policy if exists stock_transfers_update on stock_transfers;
drop policy if exists stock_transfer_items_write on stock_transfer_items;

-- ---------------------------------------------------------------------
-- 5. POS availability (servings per product, quantity only, no cost)
-- ---------------------------------------------------------------------

create or replace function pos_product_availability(p_outlet_id uuid)
returns table (product_id uuid, variant_id uuid, for_order_type order_type, available_quantity numeric)
language sql
stable
security definer
set search_path = public
as $$
  select
    r.product_id,
    r.variant_id,
    ot.ot as for_order_type,
    min(floor(
      coalesce(ib.quantity_on_hand, 0)
      / nullif(convert_to_base_quantity(ri.inventory_item_id, ri.unit_id, ri.quantity, false), 0)
    )) as available_quantity
  from product_recipes r
  join product_recipe_items ri on ri.recipe_id = r.id
  cross join lateral unnest(enum_range(null::order_type)) as ot(ot)
  join inventory_locations il on il.outlet_id = p_outlet_id and il.is_active
  left join inventory_balances ib
    on ib.inventory_item_id = ri.inventory_item_id and ib.location_id = il.id
  where auth_has_outlet_access(p_outlet_id)
    and r.is_active
    and ot.ot = any (ri.applies_to_order_types)
  group by r.product_id, r.variant_id, ot.ot;
$$;

revoke all on function pos_product_availability(uuid) from public;
grant execute on function pos_product_availability(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 6. Hardened checkout
-- ---------------------------------------------------------------------
--
-- p_payload:
-- {
--   "outlet_id": uuid, "shift_id": uuid|null,
--   "order_type": "dine_in"|"takeaway"|"delivery", "table_number": text|null,
--   "order_notes": text|null, "idempotency_key": text,
--   "discount": number, "tax": number, "service_charge": number,
--   "cash_received": number|null,
--   "payments": [{"payment_method": text, "amount": number, "reference_number": text|null}],
--   "items": [{"product_id": uuid, "variant_id": uuid|null, "quantity": number,
--              "discount": number, "notes": text|null}]
-- }
-- Prices are resolved server-side (outlet price override > base price, plus
-- variant delta). Any client "unit_price" is ignored. Cashier = auth.uid().
create or replace function checkout_sale(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_outlet_id uuid := (p_payload ->> 'outlet_id')::uuid;
  v_shift_id uuid := nullif(p_payload ->> 'shift_id', '')::uuid;
  v_order_type order_type := (p_payload ->> 'order_type')::order_type;
  v_idempotency_key text := p_payload ->> 'idempotency_key';
  v_discount numeric(14,2) := coalesce((p_payload ->> 'discount')::numeric, 0);
  v_tax numeric(14,2) := coalesce((p_payload ->> 'tax')::numeric, 0);
  v_service_charge numeric(14,2) := coalesce((p_payload ->> 'service_charge')::numeric, 0);
  v_cash_received numeric(14,2) := nullif(p_payload ->> 'cash_received', '')::numeric;
  v_location_id uuid;
  v_sale_id uuid;
  v_existing record;
  v_invoice_number text;
  v_subtotal numeric(14,2) := 0;
  v_grand_total numeric(14,2);
  v_total_hpp numeric(14,2) := 0;
  v_item jsonb;
  v_payment jsonb;
  v_sale_item_id uuid;
  v_recipe_id uuid;
  v_recipe_item record;
  v_qty numeric(10,2);
  v_qty_needed numeric(18,4);
  v_unit_cost numeric(16,6);
  v_unit_price numeric(14,2);
  v_line_discount numeric(14,2);
  v_item_hpp numeric(16,6);
  v_line_total numeric(14,2);
  v_total_payments numeric(14,2) := 0;
  v_cash_paid numeric(14,2) := 0;
  v_product record;
  v_variant_id uuid;
  v_variant_name text;
  v_variant_delta numeric(14,2);
  v_variant_active boolean;
  v_on_hand numeric(18,4);
  v_need record;
  v_lines jsonb := '[]'::jsonb;
  v_line jsonb;
begin
  if v_user is null then
    raise exception 'Sesi tidak valid, silakan login ulang' using errcode = '42501';
  end if;

  if v_idempotency_key is null or v_idempotency_key = '' then
    raise exception 'Idempotency key wajib diisi' using errcode = 'P0001';
  end if;

  select id, invoice_number, grand_total, change_amount into v_existing
    from sales where idempotency_key = v_idempotency_key;
  if v_existing.id is not null then
    return jsonb_build_object(
      'sale_id', v_existing.id, 'invoice_number', v_existing.invoice_number,
      'grand_total', v_existing.grand_total, 'change_amount', v_existing.change_amount,
      'idempotent_replay', true
    );
  end if;

  if not exists (select 1 from profiles where id = v_user and is_active) then
    raise exception 'Akun Anda tidak aktif' using errcode = '42501';
  end if;

  if not auth_has_outlet_access(v_outlet_id) then
    raise exception 'Anda tidak memiliki akses ke outlet ini' using errcode = '42501';
  end if;

  if not exists (select 1 from outlets where id = v_outlet_id and is_active and not is_central_warehouse) then
    raise exception 'Outlet tidak aktif atau bukan outlet penjualan';
  end if;

  select id into v_location_id from inventory_locations where outlet_id = v_outlet_id and is_active;
  if v_location_id is null then
    raise exception 'Lokasi inventory untuk outlet ini tidak ditemukan';
  end if;

  if v_shift_id is not null and not exists (
    select 1 from cashier_shifts
    where id = v_shift_id and outlet_id = v_outlet_id and cashier_id = v_user and status = 'open'
  ) then
    raise exception 'Shift kasir tidak valid atau sudah ditutup';
  end if;

  if coalesce(jsonb_typeof(p_payload -> 'items'), '') <> 'array' or jsonb_array_length(p_payload -> 'items') = 0 then
    raise exception 'Keranjang tidak boleh kosong';
  end if;

  if v_discount < 0 or v_tax < 0 or v_service_charge < 0 then
    raise exception 'Diskon, pajak dan service charge tidak boleh negatif';
  end if;

  -- Resolve every line server-side ---------------------------------------
  for v_item in select * from jsonb_array_elements(p_payload -> 'items')
  loop
    v_qty := (v_item ->> 'quantity')::numeric;
    if v_qty is null or v_qty <= 0 then
      raise exception 'Jumlah item harus lebih dari 0';
    end if;

    select p.id, p.name, p.is_active, coalesce(pop.selling_price, p.selling_price) as price,
           exists (select 1 from product_outlets po where po.product_id = p.id) as has_outlet_rules,
           exists (select 1 from product_outlets po where po.product_id = p.id
                   and po.outlet_id = v_outlet_id and po.is_available) as available_here
      into v_product
      from products p
      left join product_outlet_prices pop on pop.product_id = p.id and pop.outlet_id = v_outlet_id
      where p.id = (v_item ->> 'product_id')::uuid;

    if v_product.id is null or not v_product.is_active then
      raise exception 'Produk tidak ditemukan atau nonaktif';
    end if;

    if v_product.has_outlet_rules and not v_product.available_here then
      raise exception 'Produk % tidak tersedia di outlet ini', v_product.name;
    end if;

    v_unit_price := v_product.price;
    v_variant_id := null;
    v_variant_name := null;

    if nullif(v_item ->> 'variant_id', '') is not null then
      v_variant_active := null;
      select id, name, price_delta, is_active
        into v_variant_id, v_variant_name, v_variant_delta, v_variant_active
        from product_variants
        where id = (v_item ->> 'variant_id')::uuid and product_id = v_product.id;

      if v_variant_id is null or not v_variant_active then
        raise exception 'Varian produk % tidak valid', v_product.name;
      end if;

      v_unit_price := v_unit_price + v_variant_delta;
    end if;

    v_line_discount := coalesce((v_item ->> 'discount')::numeric, 0);
    if v_line_discount < 0 or v_line_discount > v_unit_price * v_qty then
      raise exception 'Diskon item % tidak valid', v_product.name;
    end if;

    v_line_total := v_unit_price * v_qty - v_line_discount;
    v_subtotal := v_subtotal + v_line_total;

    v_lines := v_lines || jsonb_build_object(
      'product_id', v_product.id,
      'variant_id', v_variant_id,
      'name', v_product.name || coalesce(' - ' || v_variant_name, ''),
      'quantity', v_qty,
      'unit_price', v_unit_price,
      'discount', v_line_discount,
      'line_total', v_line_total,
      'notes', nullif(v_item ->> 'notes', '')
    );
  end loop;

  if v_discount > v_subtotal then
    raise exception 'Diskon tidak boleh melebihi subtotal';
  end if;

  v_grand_total := v_subtotal - v_discount + v_tax + v_service_charge;

  -- Payments ----------------------------------------------------------------
  if coalesce(jsonb_typeof(p_payload -> 'payments'), '') <> 'array' or jsonb_array_length(p_payload -> 'payments') = 0 then
    raise exception 'Metode pembayaran wajib diisi';
  end if;

  for v_payment in select * from jsonb_array_elements(p_payload -> 'payments')
  loop
    if coalesce((v_payment ->> 'amount')::numeric, 0) <= 0 then
      raise exception 'Nominal pembayaran harus lebih dari 0';
    end if;
    v_total_payments := v_total_payments + (v_payment ->> 'amount')::numeric;
    if (v_payment ->> 'payment_method') = 'cash' then
      v_cash_paid := v_cash_paid + (v_payment ->> 'amount')::numeric;
    end if;
  end loop;

  if round(v_total_payments, 2) <> round(v_grand_total, 2) then
    raise exception 'Total pembayaran (%) tidak sama dengan total tagihan (%)', v_total_payments, v_grand_total
      using errcode = 'P0001';
  end if;

  if v_cash_paid > 0 and coalesce(v_cash_received, 0) < v_cash_paid then
    raise exception 'Uang tunai yang diterima kurang dari nominal pembayaran tunai';
  end if;

  if v_cash_paid = 0 then
    v_cash_received := null;
  end if;

  -- Stock pre-check with deterministic lock order (prevents deadlocks and
  -- overselling when several cashiers sell the same ingredients). ----------
  for v_need in
    with lines as (
      select (l ->> 'product_id')::uuid as product_id,
             nullif(l ->> 'variant_id', '')::uuid as variant_id,
             (l ->> 'quantity')::numeric as quantity
      from jsonb_array_elements(v_lines) l
    ),
    recipes as (
      select ln.quantity, rr.id as recipe_id
      from lines ln
      cross join lateral (
        select r.id from product_recipes r
        where r.product_id = ln.product_id and r.is_active
          and (r.variant_id = ln.variant_id or (r.variant_id is null and ln.variant_id is null))
        order by r.created_at, r.id
        limit 1
      ) rr
    )
    select ri.inventory_item_id, ii.name,
           sum(convert_to_base_quantity(ri.inventory_item_id, ri.unit_id, ri.quantity) * rc.quantity) as needed
    from recipes rc
    join product_recipe_items ri on ri.recipe_id = rc.recipe_id
    join inventory_items ii on ii.id = ri.inventory_item_id
    where v_order_type = any (ri.applies_to_order_types)
    group by ri.inventory_item_id, ii.name
    order by ri.inventory_item_id
  loop
    v_on_hand := null;
    select quantity_on_hand into v_on_hand from inventory_balances
      where inventory_item_id = v_need.inventory_item_id and location_id = v_location_id
      for update;

    if coalesce(v_on_hand, 0) < v_need.needed then
      raise exception 'Stok % tidak mencukupi', v_need.name using errcode = 'P0001';
    end if;
  end loop;

  -- Persist -----------------------------------------------------------------
  v_invoice_number := next_document_number('INV');

  insert into sales (
    invoice_number, outlet_id, cashier_id, shift_id, order_type, table_number,
    order_notes, idempotency_key, subtotal, discount, tax, service_charge,
    grand_total, cash_received, change_amount, status, total_hpp
  ) values (
    v_invoice_number, v_outlet_id, v_user, v_shift_id, v_order_type,
    nullif(p_payload ->> 'table_number', ''), nullif(p_payload ->> 'order_notes', ''), v_idempotency_key,
    v_subtotal, v_discount, v_tax, v_service_charge, v_grand_total,
    v_cash_received,
    case when v_cash_received is not null then v_cash_received - v_cash_paid else null end,
    'completed', 0
  ) returning id into v_sale_id;

  for v_line in select * from jsonb_array_elements(v_lines)
  loop
    v_qty := (v_line ->> 'quantity')::numeric;

    insert into sale_items (
      sale_id, product_id, variant_id, product_name_snapshot, quantity,
      unit_price, discount, line_total, unit_hpp_snapshot, notes
    ) values (
      v_sale_id, (v_line ->> 'product_id')::uuid, nullif(v_line ->> 'variant_id', '')::uuid,
      v_line ->> 'name', v_qty, (v_line ->> 'unit_price')::numeric,
      (v_line ->> 'discount')::numeric, (v_line ->> 'line_total')::numeric, 0, v_line ->> 'notes'
    ) returning id into v_sale_item_id;

    v_recipe_id := null;
    select id into v_recipe_id
      from product_recipes
      where product_id = (v_line ->> 'product_id')::uuid
        and is_active
        and (variant_id = nullif(v_line ->> 'variant_id', '')::uuid
             or (variant_id is null and nullif(v_line ->> 'variant_id', '') is null))
      order by created_at, id
      limit 1;

    v_item_hpp := 0;

    if v_recipe_id is not null then
      for v_recipe_item in
        select ri.inventory_item_id, ri.unit_id, ri.quantity
        from product_recipe_items ri
        where ri.recipe_id = v_recipe_id
          and v_order_type = any (ri.applies_to_order_types)
      loop
        v_qty_needed := convert_to_base_quantity(v_recipe_item.inventory_item_id, v_recipe_item.unit_id, v_recipe_item.quantity) * v_qty;

        select average_unit_cost into v_unit_cost
          from inventory_balances
          where inventory_item_id = v_recipe_item.inventory_item_id and location_id = v_location_id;

        perform record_inventory_movement(
          v_recipe_item.inventory_item_id, v_location_id, 'sales_deduction',
          -v_qty_needed, coalesce(v_unit_cost, 0), 'sale', v_sale_id, v_user,
          'Penjualan ' || v_invoice_number
        );

        insert into sale_item_ingredients (sale_item_id, inventory_item_id, quantity_consumed, unit_cost_snapshot)
        values (v_sale_item_id, v_recipe_item.inventory_item_id, v_qty_needed, coalesce(v_unit_cost, 0));

        v_item_hpp := v_item_hpp + (v_qty_needed * coalesce(v_unit_cost, 0));
      end loop;
    end if;

    update sale_items set unit_hpp_snapshot = round(v_item_hpp / v_qty, 2) where id = v_sale_item_id;

    v_total_hpp := v_total_hpp + v_item_hpp;
  end loop;

  update sales set total_hpp = round(v_total_hpp, 2) where id = v_sale_id;

  for v_payment in select * from jsonb_array_elements(p_payload -> 'payments')
  loop
    insert into sale_payments (sale_id, payment_method, amount, reference_number)
    values (
      v_sale_id, (v_payment ->> 'payment_method')::payment_method_type,
      (v_payment ->> 'amount')::numeric, nullif(v_payment ->> 'reference_number', '')
    );

    if (v_payment ->> 'payment_method') = 'cash' then
      insert into cash_movements (outlet_id, direction, amount, source_type, source_id, description, created_by)
      values (v_outlet_id, 'in', (v_payment ->> 'amount')::numeric, 'sale', v_sale_id, 'Penjualan ' || v_invoice_number, v_user);
    end if;
  end loop;

  return jsonb_build_object(
    'sale_id', v_sale_id,
    'invoice_number', v_invoice_number,
    'subtotal', v_subtotal,
    'grand_total', v_grand_total,
    'change_amount', case when v_cash_received is not null then v_cash_received - v_cash_paid else null end,
    'idempotent_replay', false
  );
end;
$$;

revoke all on function checkout_sale(jsonb) from public;
grant execute on function checkout_sale(jsonb) to authenticated;

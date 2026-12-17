-- 0029: Stock opname and waste through RPCs only; outlet scoping for
-- inventory reads.
--
-- Problems before this migration:
--   * stock_opnames / stock_opname_items / inventory_wastes had direct
--     insert/update policies. An admin could insert an opname line with an
--     arbitrary system quantity and unit cost, then approve it (stock gain at
--     an invented cost), or flip status columns by hand. Waste rows could be
--     inserted without touching stock, inflating reported losses.
--   * purchase_payments still had a direct insert policy, bypassing the
--     checks in record_purchase_payment (0027) and the status update.
--   * Inventory reads (balances, movements, batches, opname, waste) only
--     checked "owner or admin", so an admin saw every outlet's stock and
--     cost, not just assigned outlets.
--   * record_inventory_movement / apply_inventory_movement /
--     next_document_number were executable by any API user (Postgres grants
--     execute to PUBLIC by default). RLS blocked their writes, but they are
--     internal helpers and should not be reachable.
--
-- New flow:
--   submit_stock_opname(payload)       owner/admin with location access.
--                                      System quantity and average cost are
--                                      snapshotted by the database at submit
--                                      time -> 'submitted'.
--   approve_stock_opname(id)           applies each line's difference as a
--                                      'stock_opname' movement. Losses leave
--                                      at the current average cost; gains
--                                      enter at the snapshot cost.
--   reject_stock_opname(id, reason)    -> 'rejected', no stock change.
--   record_inventory_waste(payload)    deducts stock at the current average
--                                      cost ('waste' movement) and records
--                                      the waste row in one transaction.
-- All are idempotent where a client submits a form, and audited.

-- ---------------------------------------------------------------- columns

alter table stock_opnames
  add column idempotency_key uuid unique,
  add column rejected_by uuid references profiles(id),
  add column rejected_at timestamptz,
  add column rejection_reason text;

alter table stock_opname_items
  add constraint stock_opname_items_unique_item unique (opname_id, inventory_item_id);

alter table inventory_wastes
  add column idempotency_key uuid unique,
  add column movement_id uuid references inventory_movements(id);

create index if not exists idx_inventory_wastes_location_time on inventory_wastes(location_id, wasted_at desc);
create index if not exists idx_stock_opnames_date on stock_opnames(opname_date desc);

-- ------------------------------------------------------- lock down writes

drop policy if exists stock_opnames_write on stock_opnames;
drop policy if exists stock_opnames_update on stock_opnames;
drop policy if exists stock_opname_items_write on stock_opname_items;
drop policy if exists inventory_wastes_write on inventory_wastes;
drop policy if exists purchase_payments_write on purchase_payments;

revoke insert, update, delete on stock_opnames, stock_opname_items, inventory_wastes, purchase_payments
  from authenticated, anon;
revoke insert, update, delete on inventory_balances, inventory_movements from authenticated, anon;

revoke all on function record_inventory_movement(uuid, uuid, movement_type, numeric, numeric, text, uuid, uuid, text)
  from public, authenticated, anon;
revoke all on function apply_inventory_movement(uuid, uuid, numeric, numeric) from public, authenticated, anon;
revoke all on function next_document_number(text) from public, authenticated, anon;

-- ------------------------------------------------ outlet-scoped reads

-- Owner: every location. Admin: assigned outlets plus central locations
-- (auth_can_manage_location). Cashiers: none (they read quantities only
-- through the POS availability RPC).
drop policy if exists inventory_balances_select on inventory_balances;
create policy inventory_balances_select on inventory_balances
  for select using (auth_can_manage_location(location_id));

drop policy if exists inventory_movements_select on inventory_movements;
create policy inventory_movements_select on inventory_movements
  for select using (auth_can_manage_location(location_id));

drop policy if exists inventory_batches_select on inventory_batches;
create policy inventory_batches_select on inventory_batches
  for select using (auth_can_manage_location(location_id));

drop policy if exists stock_opnames_select on stock_opnames;
create policy stock_opnames_select on stock_opnames
  for select using (auth_can_manage_location(location_id));

drop policy if exists stock_opname_items_select on stock_opname_items;
create policy stock_opname_items_select on stock_opname_items
  for select using (exists (
    select 1 from stock_opnames o where o.id = opname_id and auth_can_manage_location(o.location_id)
  ));

drop policy if exists inventory_wastes_select on inventory_wastes;
create policy inventory_wastes_select on inventory_wastes
  for select using (auth_can_manage_location(location_id));

-- ------------------------------------------------------------ helpers

create or replace function _require_location_manager(p_location_id uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_user uuid := _require_active_user();
begin
  if not auth_is_owner_or_admin() then
    raise exception 'Hanya owner atau admin yang dapat mengelola stok' using errcode = '42501';
  end if;
  if p_location_id is null or not auth_can_manage_location(p_location_id) then
    raise exception 'Anda tidak memiliki akses ke lokasi ini' using errcode = '42501';
  end if;
  return v_user;
end;
$$;
revoke all on function _require_location_manager(uuid) from public, authenticated, anon;

-- ------------------------------------------------------ submit opname
-- p_payload:
--   idempotency_key  uuid
--   location_id      uuid
--   opname_date      date (not in the future)
--   notes            text
--   items            [{inventory_item_id, actual_quantity, reason}]
-- A line whose count differs from the system quantity needs a reason.

create or replace function submit_stock_opname(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid;
  v_key uuid;
  v_location uuid;
  v_date date;
  v_existing stock_opnames%rowtype;
  v_id uuid;
  v_number text;
  v_line jsonb;
  v_item uuid;
  v_actual numeric;
  v_reason text;
  v_name text;
  v_system numeric;
  v_cost numeric;
  v_lines integer := 0;
  v_diff_lines integer := 0;
  v_conflict text;
begin
  begin
    v_key := (p_payload->>'idempotency_key')::uuid;
    v_location := (p_payload->>'location_id')::uuid;
    v_date := coalesce(nullif(p_payload->>'opname_date', '')::date, (now() at time zone 'Asia/Jakarta')::date);
  exception when others then
    raise exception 'Data stok opname tidak valid';
  end;

  v_user := _require_location_manager(v_location);

  if v_key is null then
    raise exception 'Kunci idempotensi wajib diisi';
  end if;
  select * into v_existing from stock_opnames where idempotency_key = v_key;
  if found then
    if v_existing.created_by <> v_user then
      raise exception 'Kunci idempotensi sudah dipakai';
    end if;
    return jsonb_build_object('opname_id', v_existing.id, 'opname_number', v_existing.opname_number, 'replayed', true);
  end if;

  if v_date > (now() at time zone 'Asia/Jakarta')::date then
    raise exception 'Tanggal stok opname tidak boleh di masa depan';
  end if;
  if jsonb_typeof(p_payload->'items') is distinct from 'array' or jsonb_array_length(p_payload->'items') = 0 then
    raise exception 'Isi jumlah fisik minimal satu item';
  end if;
  if jsonb_array_length(p_payload->'items') > 500 then
    raise exception 'Terlalu banyak item dalam satu stok opname';
  end if;

  -- Serialise submissions per location so the pending-item check below
  -- cannot be raced.
  perform 1 from inventory_locations where id = v_location for update;

  v_number := next_document_number('SO');
  insert into stock_opnames (opname_number, location_id, opname_date, status, notes, created_by, idempotency_key)
  values (v_number, v_location, v_date, 'submitted',
    nullif(left(trim(coalesce(p_payload->>'notes', '')), 500), ''), v_user, v_key)
  returning id into v_id;

  for v_line in select value from jsonb_array_elements(p_payload->'items') loop
    begin
      v_item := (v_line->>'inventory_item_id')::uuid;
      v_actual := (v_line->>'actual_quantity')::numeric;
    exception when others then
      raise exception 'Data item stok opname tidak valid';
    end;
    v_reason := nullif(left(trim(coalesce(v_line->>'reason', '')), 300), '');

    select name into v_name from inventory_items where id = v_item and is_active;
    if v_name is null then
      raise exception 'Item persediaan tidak ditemukan atau tidak aktif';
    end if;
    if v_actual is null or v_actual < 0 or v_actual > 99999999 then
      raise exception 'Jumlah fisik % tidak valid', v_name;
    end if;

    select o.opname_number into v_conflict
    from stock_opname_items i join stock_opnames o on o.id = i.opname_id
    where o.location_id = v_location and o.status = 'submitted' and o.id <> v_id
      and i.inventory_item_id = v_item
    limit 1;
    if v_conflict is not null then
      raise exception '% masih ada di stok opname % yang belum disetujui', v_name, v_conflict;
    end if;

    select quantity_on_hand, average_unit_cost into v_system, v_cost
    from inventory_balances where inventory_item_id = v_item and location_id = v_location;
    v_system := coalesce(v_system, 0);
    v_cost := coalesce(v_cost, 0);

    if round(v_actual, 4) <> v_system and v_reason is null then
      raise exception 'Alasan selisih % wajib diisi', v_name;
    end if;

    begin
      insert into stock_opname_items (opname_id, inventory_item_id, system_quantity, actual_quantity, unit_cost, adjustment_reason)
      values (v_id, v_item, v_system, round(v_actual, 4), v_cost, v_reason);
    exception when unique_violation then
      raise exception '% tercantum lebih dari sekali', v_name;
    end;

    v_lines := v_lines + 1;
    if round(v_actual, 4) <> v_system then
      v_diff_lines := v_diff_lines + 1;
    end if;
  end loop;

  insert into audit_logs (actor_id, action, entity_type, entity_id, outlet_id, after_data)
  values (v_user, 'stock_opname.submit', 'stock_opname', v_id,
    (select outlet_id from inventory_locations where id = v_location),
    jsonb_build_object('opname_number', v_number, 'location_id', v_location, 'opname_date', v_date,
      'lines', v_lines, 'lines_with_difference', v_diff_lines,
      'difference_value', (select coalesce(sum(difference_value), 0) from stock_opname_items where opname_id = v_id)));

  return jsonb_build_object('opname_id', v_id, 'opname_number', v_number, 'replayed', false);
end;
$$;
revoke all on function submit_stock_opname(jsonb) from public;
grant execute on function submit_stock_opname(jsonb) to authenticated;

-- ----------------------------------------------------- approve opname

drop function if exists approve_stock_opname(uuid);
drop function if exists approve_stock_opname_impl(uuid, uuid);

create function approve_stock_opname(p_opname_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid;
  v_opname stock_opnames%rowtype;
  v_line record;
  v_on_hand numeric;
  v_cost numeric;
  v_moves integer := 0;
begin
  select * into v_opname from stock_opnames where id = p_opname_id for update;
  if not found then
    raise exception 'Stok opname tidak ditemukan';
  end if;
  v_user := _require_location_manager(v_opname.location_id);

  if v_opname.status <> 'submitted' then
    raise exception 'Stok opname ini sudah diproses sebelumnya';
  end if;

  for v_line in
    select i.*, ii.name as item_name
    from stock_opname_items i join inventory_items ii on ii.id = i.inventory_item_id
    where i.opname_id = p_opname_id and i.difference_quantity <> 0
    order by i.inventory_item_id  -- consistent lock order
  loop
    select quantity_on_hand, average_unit_cost into v_on_hand, v_cost
    from inventory_balances
    where inventory_item_id = v_line.inventory_item_id and location_id = v_opname.location_id
    for update;
    v_on_hand := coalesce(v_on_hand, 0);

    if v_line.difference_quantity < 0 then
      if v_on_hand + v_line.difference_quantity < 0 then
        raise exception 'Stok % saat ini (%) lebih kecil dari selisih opname (%). Tolak opname ini dan hitung ulang.',
          v_line.item_name, round(v_on_hand, 2), round(-v_line.difference_quantity, 2);
      end if;
      -- Write the loss off at the cost actually leaving stock, so the
      -- opname value matches the P&L.
      update stock_opname_items set unit_cost = coalesce(v_cost, 0) where id = v_line.id;
      perform record_inventory_movement(
        v_line.inventory_item_id, v_opname.location_id, 'stock_opname',
        v_line.difference_quantity, coalesce(v_cost, 0),
        'stock_opname', p_opname_id, v_user,
        coalesce(v_line.adjustment_reason, 'Selisih stok opname') || ' (' || v_opname.opname_number || ')'
      );
    else
      perform record_inventory_movement(
        v_line.inventory_item_id, v_opname.location_id, 'stock_opname',
        v_line.difference_quantity, v_line.unit_cost,
        'stock_opname', p_opname_id, v_user,
        coalesce(v_line.adjustment_reason, 'Selisih stok opname') || ' (' || v_opname.opname_number || ')'
      );
    end if;
    v_moves := v_moves + 1;
  end loop;

  update stock_opnames set status = 'approved', approved_by = v_user, approved_at = now()
  where id = p_opname_id;

  insert into audit_logs (actor_id, action, entity_type, entity_id, outlet_id, before_data, after_data)
  values (v_user, 'stock_opname.approve', 'stock_opname', p_opname_id,
    (select outlet_id from inventory_locations where id = v_opname.location_id),
    jsonb_build_object('status', v_opname.status),
    jsonb_build_object('status', 'approved', 'movements', v_moves,
      'difference_value', (select coalesce(sum(difference_value), 0) from stock_opname_items where opname_id = p_opname_id)));

  return jsonb_build_object('opname_id', p_opname_id, 'status', 'approved', 'movements', v_moves);
end;
$$;
revoke all on function approve_stock_opname(uuid) from public;
grant execute on function approve_stock_opname(uuid) to authenticated;

-- ------------------------------------------------------ reject opname

create or replace function reject_stock_opname(p_opname_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid;
  v_opname stock_opnames%rowtype;
  v_reason text := trim(coalesce(p_reason, ''));
begin
  select * into v_opname from stock_opnames where id = p_opname_id for update;
  if not found then
    raise exception 'Stok opname tidak ditemukan';
  end if;
  v_user := _require_location_manager(v_opname.location_id);
  if v_opname.status <> 'submitted' then
    raise exception 'Stok opname ini sudah diproses sebelumnya';
  end if;
  if length(v_reason) < 3 then
    raise exception 'Alasan penolakan minimal 3 karakter';
  end if;

  update stock_opnames
    set status = 'rejected', rejected_by = v_user, rejected_at = now(), rejection_reason = left(v_reason, 300)
  where id = p_opname_id;

  insert into audit_logs (actor_id, action, entity_type, entity_id, outlet_id, before_data, after_data)
  values (v_user, 'stock_opname.reject', 'stock_opname', p_opname_id,
    (select outlet_id from inventory_locations where id = v_opname.location_id),
    jsonb_build_object('status', v_opname.status),
    jsonb_build_object('status', 'rejected', 'reason', left(v_reason, 300)));

  return jsonb_build_object('opname_id', p_opname_id, 'status', 'rejected');
end;
$$;
revoke all on function reject_stock_opname(uuid, text) from public;
grant execute on function reject_stock_opname(uuid, text) to authenticated;

-- -------------------------------------------------------- record waste
-- p_payload:
--   idempotency_key    uuid
--   location_id        uuid
--   inventory_item_id  uuid
--   quantity           numeric > 0, in the item's base unit
--   reason             waste_reason
--   notes              text (required for 'lainnya')

create or replace function record_inventory_waste(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid;
  v_key uuid;
  v_location uuid;
  v_item uuid;
  v_qty numeric;
  v_reason waste_reason;
  v_notes text := nullif(left(trim(coalesce(p_payload->>'notes', '')), 300), '');
  v_existing inventory_wastes%rowtype;
  v_name text;
  v_on_hand numeric;
  v_cost numeric;
  v_movement uuid;
  v_id uuid;
begin
  begin
    v_key := (p_payload->>'idempotency_key')::uuid;
    v_location := (p_payload->>'location_id')::uuid;
    v_item := (p_payload->>'inventory_item_id')::uuid;
    v_qty := (p_payload->>'quantity')::numeric;
    v_reason := (p_payload->>'reason')::waste_reason;
  exception when others then
    raise exception 'Data barang terbuang tidak valid';
  end;

  v_user := _require_location_manager(v_location);

  if v_key is null then
    raise exception 'Kunci idempotensi wajib diisi';
  end if;
  select * into v_existing from inventory_wastes where idempotency_key = v_key;
  if found then
    if v_existing.recorded_by <> v_user then
      raise exception 'Kunci idempotensi sudah dipakai';
    end if;
    return jsonb_build_object('waste_id', v_existing.id, 'replayed', true);
  end if;

  select name into v_name from inventory_items where id = v_item and is_active;
  if v_name is null then
    raise exception 'Item persediaan tidak ditemukan atau tidak aktif';
  end if;
  if v_qty is null or v_qty <= 0 or v_qty > 99999999 then
    raise exception 'Jumlah terbuang harus lebih dari 0';
  end if;
  if v_reason is null then
    raise exception 'Alasan wajib dipilih';
  end if;
  if v_reason = 'lainnya' and v_notes is null then
    raise exception 'Keterangan wajib diisi untuk alasan Lainnya';
  end if;

  select quantity_on_hand, average_unit_cost into v_on_hand, v_cost
  from inventory_balances where inventory_item_id = v_item and location_id = v_location
  for update;
  if coalesce(v_on_hand, 0) < round(v_qty, 4) then
    raise exception 'Stok % tidak mencukupi (tersedia %)', v_name, round(coalesce(v_on_hand, 0), 2);
  end if;

  v_movement := record_inventory_movement(
    v_item, v_location, 'waste', -round(v_qty, 4), v_cost,
    'inventory_waste', null, v_user,
    'Terbuang: ' || v_reason::text || coalesce(' - ' || v_notes, '')
  );

  insert into inventory_wastes (inventory_item_id, location_id, quantity, unit_cost, reason, notes, recorded_by,
    idempotency_key, movement_id)
  values (v_item, v_location, round(v_qty, 4), v_cost, v_reason, v_notes, v_user, v_key, v_movement)
  returning id into v_id;

  update inventory_movements set reference_id = v_id where id = v_movement;

  insert into audit_logs (actor_id, action, entity_type, entity_id, outlet_id, after_data)
  values (v_user, 'inventory.waste', 'inventory_waste', v_id,
    (select outlet_id from inventory_locations where id = v_location),
    jsonb_build_object('inventory_item_id', v_item, 'location_id', v_location, 'quantity', round(v_qty, 4),
      'unit_cost', v_cost, 'total_cost', round(round(v_qty, 4) * v_cost, 2), 'reason', v_reason, 'notes', v_notes));

  return jsonb_build_object('waste_id', v_id, 'total_cost', round(round(v_qty, 4) * v_cost, 2), 'replayed', false);
end;
$$;
revoke all on function record_inventory_waste(jsonb) from public;
grant execute on function record_inventory_waste(jsonb) to authenticated;

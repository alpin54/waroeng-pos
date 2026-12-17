-- 0034: Opening balances (saldo awal).
--
-- The 'opening_balance' movement type existed since 0001, but nothing could
-- create one. Starting stock could only be entered through a stock opname,
-- whose gains enter at the current average cost: 0 for an item that has
-- never been stocked. Those pieces then sell with HPP 0 and overstate gross
-- profit (the demo data shows exactly this).
--
-- record_opening_balance(payload) books starting stock with its unit cost:
--   * owner/admin with access to the location;
--   * only for items with no stock history at that location (a true
--     opening; later corrections go through stock opname);
--   * unit cost > 0 per base unit, so sold stock always has a cost;
--   * idempotent on idempotency_key (advisory lock, as in 0033), audited;
--   * one 'opening_balance' movement per line, referenced to the document.
-- It is neither a purchase nor an expense: no cash moves and nothing reaches
-- the P&L until the stock is sold (COGS) or written off.

create table opening_balances (
  id uuid primary key default gen_random_uuid(),
  document_number text not null unique,
  location_id uuid not null references inventory_locations(id),
  notes text,
  idempotency_key uuid not null unique,
  created_by uuid not null references profiles(id),
  created_at timestamptz not null default now()
);

create index idx_opening_balances_location on opening_balances(location_id, created_at desc);

alter table opening_balances enable row level security;
create policy opening_balances_select on opening_balances
  for select using (auth_can_manage_location(location_id));
revoke insert, update, delete on opening_balances from authenticated, anon;

-- p_payload:
--   idempotency_key  uuid
--   location_id      uuid
--   notes            text
--   items            [{inventory_item_id, quantity, unit_cost}]  (base unit)

create or replace function record_opening_balance(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid;
  v_key uuid;
  v_location uuid;
  v_existing opening_balances%rowtype;
  v_id uuid;
  v_number text;
  v_line jsonb;
  v_item uuid;
  v_qty numeric;
  v_cost numeric;
  v_name text;
  v_seen uuid[] := '{}';
  v_lines integer := 0;
  v_value numeric := 0;
begin
  perform _idempotency_lock('record_opening_balance', p_payload ->> 'idempotency_key');

  begin
    v_key := (p_payload->>'idempotency_key')::uuid;
    v_location := (p_payload->>'location_id')::uuid;
  exception when others then
    raise exception 'Data saldo awal tidak valid';
  end;

  v_user := _require_location_manager(v_location);

  if v_key is null then
    raise exception 'Kunci idempotensi wajib diisi';
  end if;
  select * into v_existing from opening_balances where idempotency_key = v_key;
  if found then
    if v_existing.created_by <> v_user then
      raise exception 'Kunci idempotensi sudah dipakai';
    end if;
    return jsonb_build_object('opening_balance_id', v_existing.id, 'document_number', v_existing.document_number,
      'replayed', true);
  end if;

  if not exists (select 1 from inventory_locations where id = v_location and is_active) then
    raise exception 'Lokasi tidak aktif';
  end if;
  if jsonb_typeof(p_payload->'items') is distinct from 'array' or jsonb_array_length(p_payload->'items') = 0 then
    raise exception 'Isi minimal satu item saldo awal';
  end if;
  if jsonb_array_length(p_payload->'items') > 500 then
    raise exception 'Terlalu banyak item dalam satu saldo awal';
  end if;

  -- Serialise per location: two documents for the same item cannot both pass
  -- the "no history" check below.
  perform 1 from inventory_locations where id = v_location for update;

  v_number := next_document_number('SA');
  insert into opening_balances (document_number, location_id, notes, idempotency_key, created_by)
  values (v_number, v_location, nullif(left(trim(coalesce(p_payload->>'notes', '')), 500), ''), v_key, v_user)
  returning id into v_id;

  for v_line in
    select value from jsonb_array_elements(p_payload->'items')
    order by value->>'inventory_item_id'  -- consistent lock order
  loop
    begin
      v_item := (v_line->>'inventory_item_id')::uuid;
      v_qty := round((v_line->>'quantity')::numeric, 4);
      v_cost := round((v_line->>'unit_cost')::numeric, 6);
    exception when others then
      raise exception 'Data item saldo awal tidak valid';
    end;

    select name into v_name from inventory_items where id = v_item and is_active;
    if v_name is null then
      raise exception 'Item persediaan tidak ditemukan atau tidak aktif';
    end if;
    if v_item = any (v_seen) then
      raise exception '% tercantum lebih dari sekali', v_name;
    end if;
    v_seen := v_seen || v_item;
    if v_qty is null or v_qty <= 0 or v_qty > 99999999 then
      raise exception 'Jumlah saldo awal % harus lebih dari 0', v_name;
    end if;
    if v_cost is null or v_cost <= 0 or v_cost > 999999999 then
      raise exception 'Harga pokok per satuan % wajib diisi (lebih dari 0)', v_name;
    end if;
    if exists (
      select 1 from inventory_movements where inventory_item_id = v_item and location_id = v_location
    ) then
      raise exception '% sudah memiliki riwayat stok di lokasi ini. Gunakan stok opname untuk koreksi.', v_name;
    end if;

    perform record_inventory_movement(
      v_item, v_location, 'opening_balance', v_qty, v_cost,
      'opening_balance', v_id, v_user, 'Saldo awal ' || v_number
    );
    v_lines := v_lines + 1;
    v_value := v_value + round(v_qty * v_cost, 2);
  end loop;

  insert into audit_logs (actor_id, action, entity_type, entity_id, outlet_id, after_data)
  values (v_user, 'inventory.opening_balance', 'opening_balance', v_id,
    (select outlet_id from inventory_locations where id = v_location),
    jsonb_build_object('document_number', v_number, 'location_id', v_location, 'lines', v_lines, 'total_value', v_value));

  return jsonb_build_object('opening_balance_id', v_id, 'document_number', v_number, 'lines', v_lines,
    'total_value', v_value, 'replayed', false);
end;
$$;
revoke all on function record_opening_balance(jsonb) from public;
grant execute on function record_opening_balance(jsonb) to authenticated;

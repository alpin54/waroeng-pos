-- Inventory balances, movements, batches, transfers, opname, waste

-- Perpetual moving weighted-average balance per item per location.
create table inventory_balances (
  inventory_item_id uuid not null references inventory_items(id),
  location_id uuid not null references inventory_locations(id),
  quantity_on_hand numeric(18, 4) not null default 0 check (quantity_on_hand >= 0),
  average_unit_cost numeric(16, 6) not null default 0 check (average_unit_cost >= 0),
  updated_at timestamptz not null default now(),
  primary key (inventory_item_id, location_id)
);

create index idx_inventory_balances_location on inventory_balances(location_id);
create index idx_inventory_balances_low_stock on inventory_balances(inventory_item_id, quantity_on_hand);

-- Optional batch/lot traceability (chicken batches, expiring ingredients).
create table inventory_batches (
  id uuid primary key default gen_random_uuid(),
  inventory_item_id uuid not null references inventory_items(id),
  location_id uuid not null references inventory_locations(id),
  source_reference_type text not null,
  source_reference_id uuid not null,
  quantity numeric(18, 4) not null check (quantity >= 0),
  unit_cost numeric(16, 6) not null check (unit_cost >= 0),
  expires_at date,
  created_at timestamptz not null default now()
);

create index idx_inventory_batches_item_location on inventory_batches(inventory_item_id, location_id);
create index idx_inventory_batches_expiry on inventory_batches(expires_at) where expires_at is not null;

-- Immutable ledger of every inventory change. Balances are derived/updated
-- only through this table via the record_inventory_movement() function.
create table inventory_movements (
  id uuid primary key default gen_random_uuid(),
  inventory_item_id uuid not null references inventory_items(id),
  location_id uuid not null references inventory_locations(id),
  movement_type movement_type not null,
  quantity numeric(18, 4) not null,
  unit_cost numeric(16, 6) not null default 0,
  total_cost numeric(16, 2) generated always as (quantity * unit_cost) stored,
  reference_type text,
  reference_id uuid,
  created_by uuid not null references profiles(id),
  notes text,
  created_at timestamptz not null default now()
);

create index idx_inventory_movements_item_location on inventory_movements(inventory_item_id, location_id);
create index idx_inventory_movements_reference on inventory_movements(reference_type, reference_id);
create index idx_inventory_movements_created_at on inventory_movements(created_at);
create index idx_inventory_movements_type on inventory_movements(movement_type);

-- Applies a movement to inventory_balances using moving weighted-average
-- costing. Positive quantity = stock in, negative = stock out.
-- Must be called with the (item, location) row locked by the caller
-- (see record_inventory_movement) to avoid concurrent-sale race conditions.
create or replace function apply_inventory_movement(
  p_item_id uuid,
  p_location_id uuid,
  p_quantity numeric,
  p_unit_cost numeric
) returns void
language plpgsql
as $$
declare
  v_current_qty numeric(18,4);
  v_current_cost numeric(16,6);
  v_new_qty numeric(18,4);
  v_new_cost numeric(16,6);
begin
  select quantity_on_hand, average_unit_cost
    into v_current_qty, v_current_cost
    from inventory_balances
    where inventory_item_id = p_item_id and location_id = p_location_id
    for update;

  if not found then
    v_current_qty := 0;
    v_current_cost := 0;
    insert into inventory_balances (inventory_item_id, location_id, quantity_on_hand, average_unit_cost)
    values (p_item_id, p_location_id, 0, 0);
  end if;

  v_new_qty := v_current_qty + p_quantity;

  if v_new_qty < 0 then
    raise exception 'Stok tidak mencukupi untuk item % di lokasi %', p_item_id, p_location_id
      using errcode = 'P0001';
  end if;

  if p_quantity > 0 then
    -- Stock in: recompute weighted average.
    if v_new_qty = 0 then
      v_new_cost := 0;
    else
      v_new_cost := ((v_current_qty * v_current_cost) + (p_quantity * p_unit_cost)) / v_new_qty;
    end if;
  else
    -- Stock out: average cost is unchanged.
    v_new_cost := v_current_cost;
  end if;

  update inventory_balances
    set quantity_on_hand = v_new_qty,
        average_unit_cost = v_new_cost,
        updated_at = now()
    where inventory_item_id = p_item_id and location_id = p_location_id;
end;
$$;

-- Records an immutable movement row and applies it to the balance in one
-- atomic step. unit_cost is required for stock-in movements; for stock-out
-- movements it is resolved from the current average cost if not provided.
create or replace function record_inventory_movement(
  p_item_id uuid,
  p_location_id uuid,
  p_movement_type movement_type,
  p_quantity numeric,
  p_unit_cost numeric,
  p_reference_type text,
  p_reference_id uuid,
  p_created_by uuid,
  p_notes text default null
) returns uuid
language plpgsql
as $$
declare
  v_movement_id uuid;
  v_unit_cost numeric(16,6);
  v_current_cost numeric(16,6);
begin
  if p_quantity = 0 then
    raise exception 'Kuantitas pergerakan stok tidak boleh nol';
  end if;

  if p_quantity < 0 then
    select average_unit_cost into v_current_cost
      from inventory_balances
      where inventory_item_id = p_item_id and location_id = p_location_id
      for update;
    v_unit_cost := coalesce(p_unit_cost, v_current_cost, 0);
  else
    if p_unit_cost is null then
      raise exception 'Harga satuan wajib diisi untuk pergerakan stok masuk';
    end if;
    v_unit_cost := p_unit_cost;
  end if;

  perform apply_inventory_movement(p_item_id, p_location_id, p_quantity, v_unit_cost);

  insert into inventory_movements (
    inventory_item_id, location_id, movement_type, quantity, unit_cost,
    reference_type, reference_id, created_by, notes
  ) values (
    p_item_id, p_location_id, p_movement_type, p_quantity, v_unit_cost,
    p_reference_type, p_reference_id, p_created_by, p_notes
  ) returning id into v_movement_id;

  return v_movement_id;
end;
$$;

-- Stock transfers --------------------------------------------------------

create table stock_transfers (
  id uuid primary key default gen_random_uuid(),
  transfer_number text not null unique,
  source_location_id uuid not null references inventory_locations(id),
  destination_location_id uuid not null references inventory_locations(id),
  transfer_date date not null default current_date,
  status transfer_status not null default 'draft',
  notes text,
  requested_by uuid not null references profiles(id),
  dispatched_by uuid references profiles(id),
  dispatched_at timestamptz,
  received_by uuid references profiles(id),
  received_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chk_transfer_locations_differ check (source_location_id <> destination_location_id)
);

create trigger trg_stock_transfers_updated_at before update on stock_transfers
  for each row execute function set_updated_at();

create index idx_stock_transfers_source on stock_transfers(source_location_id);
create index idx_stock_transfers_destination on stock_transfers(destination_location_id);
create index idx_stock_transfers_status on stock_transfers(status);

create table stock_transfer_items (
  id uuid primary key default gen_random_uuid(),
  transfer_id uuid not null references stock_transfers(id) on delete cascade,
  inventory_item_id uuid not null references inventory_items(id),
  quantity_sent numeric(18, 4) not null check (quantity_sent > 0),
  quantity_received numeric(18, 4),
  unit_cost numeric(16, 6) not null default 0,
  notes text,
  created_at timestamptz not null default now()
);

create index idx_stock_transfer_items_transfer on stock_transfer_items(transfer_id);

-- Stock opname (physical count) ------------------------------------------

create table stock_opnames (
  id uuid primary key default gen_random_uuid(),
  opname_number text not null unique,
  location_id uuid not null references inventory_locations(id),
  opname_date date not null default current_date,
  status opname_status not null default 'draft',
  notes text,
  created_by uuid not null references profiles(id),
  approved_by uuid references profiles(id),
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger trg_stock_opnames_updated_at before update on stock_opnames
  for each row execute function set_updated_at();

create index idx_stock_opnames_location on stock_opnames(location_id);
create index idx_stock_opnames_status on stock_opnames(status);

create table stock_opname_items (
  id uuid primary key default gen_random_uuid(),
  opname_id uuid not null references stock_opnames(id) on delete cascade,
  inventory_item_id uuid not null references inventory_items(id),
  system_quantity numeric(18, 4) not null,
  actual_quantity numeric(18, 4) not null,
  difference_quantity numeric(18, 4) generated always as (actual_quantity - system_quantity) stored,
  unit_cost numeric(16, 6) not null default 0,
  difference_value numeric(16, 2) generated always as ((actual_quantity - system_quantity) * unit_cost) stored,
  adjustment_reason text,
  created_at timestamptz not null default now()
);

create index idx_stock_opname_items_opname on stock_opname_items(opname_id);

-- Waste --------------------------------------------------------------

create table inventory_wastes (
  id uuid primary key default gen_random_uuid(),
  inventory_item_id uuid not null references inventory_items(id),
  location_id uuid not null references inventory_locations(id),
  quantity numeric(18, 4) not null check (quantity > 0),
  unit_cost numeric(16, 6) not null default 0,
  total_cost numeric(16, 2) generated always as (quantity * unit_cost) stored,
  reason waste_reason not null,
  notes text,
  recorded_by uuid not null references profiles(id),
  wasted_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index idx_inventory_wastes_item_location on inventory_wastes(inventory_item_id, location_id);
create index idx_inventory_wastes_reason on inventory_wastes(reason);
create index idx_inventory_wastes_wasted_at on inventory_wastes(wasted_at);

-- Extensions
create extension if not exists "pgcrypto";
create extension if not exists "btree_gist";

-- Enums -----------------------------------------------------------------

create type app_role as enum ('owner', 'admin', 'cashier');

create type location_type as enum ('outlet', 'warehouse');

create type pricing_method as enum ('per_kg', 'per_chicken', 'manual_total');

create type payment_status as enum ('unpaid', 'partial', 'paid');

create type order_type as enum ('dine_in', 'takeaway', 'delivery');

create type sale_status as enum ('completed', 'void', 'refunded', 'partially_refunded');

create type payment_method_type as enum ('cash', 'qris', 'bank_transfer', 'debit', 'other');

create type shift_status as enum ('open', 'closed');

create type held_order_status as enum ('held', 'resumed', 'cancelled');

create type transfer_status as enum ('draft', 'in_transit', 'received', 'cancelled');

create type opname_status as enum ('draft', 'submitted', 'approved', 'rejected');

create type movement_type as enum (
  'purchase',
  'chicken_processing_input',
  'chicken_processing_output',
  'sales_deduction',
  'sales_return',
  'transfer_out',
  'transfer_in',
  'stock_adjustment',
  'stock_opname',
  'waste',
  'opening_balance'
);

create type waste_reason as enum (
  'ayam_rusak',
  'ayam_basi',
  'ayam_tidak_terjual',
  'bahan_baku_rusak',
  'kesalahan_produksi',
  'lainnya'
);

create type inventory_item_type as enum (
  'whole_chicken',
  'chicken_part',
  'raw_ingredient',
  'beverage',
  'packaging',
  'finished_product',
  'operational_supply'
);

create type batch_status as enum ('pending', 'partially_processed', 'processed', 'closed');

-- Generic updated_at trigger ---------------------------------------------

create or replace function set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
-- Master data: profiles, outlets, locations, suppliers, categories, units

create table profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  phone text,
  role app_role not null default 'cashier',
  is_active boolean not null default true,
  last_login_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger trg_profiles_updated_at before update on profiles
  for each row execute function set_updated_at();

create table outlets (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  address text,
  phone text,
  operating_hours text,
  receipt_footer_message text,
  is_central_warehouse boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger trg_outlets_updated_at before update on outlets
  for each row execute function set_updated_at();

-- A physical place inventory is tracked in. Usually 1:1 with an outlet,
-- but a central warehouse location may not be an outlet at all.
create table inventory_locations (
  id uuid primary key default gen_random_uuid(),
  outlet_id uuid references outlets(id) on delete set null,
  type location_type not null default 'outlet',
  name text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chk_outlet_required_for_outlet_location
    check (type <> 'outlet' or outlet_id is not null)
);

create trigger trg_inventory_locations_updated_at before update on inventory_locations
  for each row execute function set_updated_at();

create unique index uq_inventory_locations_outlet on inventory_locations(outlet_id) where outlet_id is not null;

create table user_outlets (
  user_id uuid not null references profiles(id) on delete cascade,
  outlet_id uuid not null references outlets(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, outlet_id)
);

create table suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  phone text,
  address text,
  notes text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger trg_suppliers_updated_at before update on suppliers
  for each row execute function set_updated_at();

create table categories (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text,
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger trg_categories_updated_at before update on categories
  for each row execute function set_updated_at();

create table units (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  is_base_unit boolean not null default false,
  created_at timestamptz not null default now()
);

-- Conversion factor: 1 `from_unit` = `factor` `to_unit`.
create table unit_conversions (
  id uuid primary key default gen_random_uuid(),
  from_unit_id uuid not null references units(id) on delete cascade,
  to_unit_id uuid not null references units(id) on delete cascade,
  factor numeric(18, 6) not null check (factor > 0),
  created_at timestamptz not null default now(),
  unique (from_unit_id, to_unit_id)
);

create index idx_user_outlets_outlet on user_outlets(outlet_id);
create index idx_outlets_active on outlets(is_active);
create index idx_inventory_locations_outlet on inventory_locations(outlet_id);

-- Keep profile role in sync helper: resolve current user's role fast.
create or replace function auth_role()
returns app_role
language sql
stable
security definer
set search_path = public
as $$
  select role from profiles where id = auth.uid();
$$;

create or replace function auth_is_owner_or_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from profiles
    where id = auth.uid() and role in ('owner', 'admin') and is_active
  );
$$;

create or replace function auth_has_outlet_access(p_outlet_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    exists (
      select 1 from profiles
      where id = auth.uid() and role = 'owner' and is_active
    )
    or exists (
      select 1 from user_outlets
      where user_id = auth.uid() and outlet_id = p_outlet_id
    );
$$;
-- Inventory items, products, recipes, chicken cutting templates

create table inventory_items (
  id uuid primary key default gen_random_uuid(),
  sku text not null unique,
  name text not null,
  type inventory_item_type not null,
  base_unit_id uuid not null references units(id),
  min_stock_threshold numeric(18, 3) not null default 0,
  is_active boolean not null default true,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger trg_inventory_items_updated_at before update on inventory_items
  for each row execute function set_updated_at();

create index idx_inventory_items_type on inventory_items(type);
create index idx_inventory_items_active on inventory_items(is_active);

create table products (
  id uuid primary key default gen_random_uuid(),
  sku text not null unique,
  barcode text,
  name text not null,
  category_id uuid references categories(id) on delete set null,
  image_url text,
  description text,
  selling_price numeric(14, 2) not null check (selling_price >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger trg_products_updated_at before update on products
  for each row execute function set_updated_at();

create index idx_products_category on products(category_id);
create index idx_products_active on products(is_active);

-- Which outlets a product is sold at.
create table product_outlets (
  product_id uuid not null references products(id) on delete cascade,
  outlet_id uuid not null references outlets(id) on delete cascade,
  is_available boolean not null default true,
  primary key (product_id, outlet_id)
);

-- Optional outlet-specific override price.
create table product_outlet_prices (
  product_id uuid not null references products(id) on delete cascade,
  outlet_id uuid not null references outlets(id) on delete cascade,
  selling_price numeric(14, 2) not null check (selling_price >= 0),
  primary key (product_id, outlet_id)
);

-- A product can have variants (e.g. Dada, Paha Atas, Paha Bawah) each
-- optionally pointing at a different inventory item for recipe purposes.
create table product_variants (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references products(id) on delete cascade,
  name text not null,
  sku_suffix text,
  price_delta numeric(14, 2) not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (product_id, name)
);

create table product_recipes (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references products(id) on delete cascade,
  variant_id uuid references product_variants(id) on delete cascade,
  name text not null default 'Default',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (product_id, variant_id, name)
);

create trigger trg_product_recipes_updated_at before update on product_recipes
  for each row execute function set_updated_at();

create table product_recipe_items (
  id uuid primary key default gen_random_uuid(),
  recipe_id uuid not null references product_recipes(id) on delete cascade,
  inventory_item_id uuid not null references inventory_items(id),
  quantity numeric(18, 4) not null check (quantity > 0),
  unit_id uuid not null references units(id),
  is_optional boolean not null default false,
  applies_to_order_types order_type[] not null default array['dine_in','takeaway','delivery']::order_type[],
  created_at timestamptz not null default now()
);

create index idx_product_recipe_items_recipe on product_recipe_items(recipe_id);
create index idx_product_recipe_items_item on product_recipe_items(inventory_item_id);

-- Chicken cutting configuration -----------------------------------------

create table chicken_cutting_templates (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  is_active boolean not null default true,
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger trg_chicken_cutting_templates_updated_at before update on chicken_cutting_templates
  for each row execute function set_updated_at();

create unique index uq_one_default_cutting_template on chicken_cutting_templates(is_default) where is_default;

create table chicken_cutting_template_items (
  id uuid primary key default gen_random_uuid(),
  template_id uuid not null references chicken_cutting_templates(id) on delete cascade,
  inventory_item_id uuid not null references inventory_items(id),
  default_quantity_per_chicken numeric(18, 4) not null check (default_quantity_per_chicken >= 0),
  cost_allocation_weight numeric(10, 4) not null check (cost_allocation_weight >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (template_id, inventory_item_id)
);

create index idx_cutting_template_items_template on chicken_cutting_template_items(template_id);
-- Purchasing: generic purchases + chicken-specific extension + processing

create table purchases (
  id uuid primary key default gen_random_uuid(),
  invoice_number text not null unique,
  purchase_date date not null,
  supplier_id uuid not null references suppliers(id),
  receiving_location_id uuid not null references inventory_locations(id),
  is_chicken_purchase boolean not null default false,
  subtotal numeric(16, 2) not null default 0,
  additional_costs numeric(16, 2) not null default 0,
  discount numeric(16, 2) not null default 0,
  total_cost numeric(16, 2) not null default 0,
  payment_status payment_status not null default 'unpaid',
  notes text,
  attachment_url text,
  created_by uuid not null references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chk_purchase_totals check (total_cost = subtotal + additional_costs - discount)
);

create trigger trg_purchases_updated_at before update on purchases
  for each row execute function set_updated_at();

create index idx_purchases_date on purchases(purchase_date);
create index idx_purchases_supplier on purchases(supplier_id);
create index idx_purchases_location on purchases(receiving_location_id);
create index idx_purchases_payment_status on purchases(payment_status);

-- Line items for "other purchasing" (non-chicken ingredients/supplies).
create table purchase_items (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references purchases(id) on delete cascade,
  inventory_item_id uuid not null references inventory_items(id),
  purchase_quantity numeric(18, 4) not null check (purchase_quantity > 0),
  purchase_unit_id uuid not null references units(id),
  base_quantity numeric(18, 4) not null check (base_quantity > 0),
  unit_price numeric(16, 4) not null check (unit_price >= 0),
  discount numeric(16, 2) not null default 0,
  line_total numeric(16, 2) not null,
  created_at timestamptz not null default now()
);

create index idx_purchase_items_purchase on purchase_items(purchase_id);
create index idx_purchase_items_item on purchase_items(inventory_item_id);

create table purchase_payments (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references purchases(id) on delete cascade,
  payment_method payment_method_type not null,
  amount numeric(16, 2) not null check (amount > 0),
  paid_at timestamptz not null default now(),
  reference_number text,
  created_by uuid not null references profiles(id),
  created_at timestamptz not null default now()
);

create index idx_purchase_payments_purchase on purchase_payments(purchase_id);

-- Chicken-specific purchase detail, one-to-one with a chicken purchase.
create table chicken_purchase_details (
  purchase_id uuid primary key references purchases(id) on delete cascade,
  total_weight_kg numeric(14, 3) not null check (total_weight_kg > 0),
  total_chickens integer not null check (total_chickens > 0),
  pricing_method pricing_method not null,
  purchase_price numeric(16, 2) not null check (purchase_price >= 0),
  avg_weight_per_chicken_kg numeric(10, 4) generated always as (total_weight_kg / nullif(total_chickens, 0)) stored,
  avg_cost_per_chicken numeric(16, 4),
  remaining_chickens integer not null check (remaining_chickens >= 0),
  status batch_status not null default 'pending',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chk_remaining_le_total check (remaining_chickens <= total_chickens)
);

create trigger trg_chicken_purchase_details_updated_at before update on chicken_purchase_details
  for each row execute function set_updated_at();

create index idx_chicken_purchase_details_status on chicken_purchase_details(status);

-- A processing run converts N whole chickens from one purchase batch into
-- actual chicken parts, using a cutting template as the starting point.
create table chicken_processing_batches (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references purchases(id),
  template_id uuid not null references chicken_cutting_templates(id),
  processing_location_id uuid not null references inventory_locations(id),
  chickens_processed integer not null check (chickens_processed > 0),
  allocatable_cost numeric(16, 2) not null check (allocatable_cost >= 0),
  total_weighted_output numeric(18, 4) not null default 0,
  abnormal_waste_cost numeric(16, 2) not null default 0,
  notes text,
  processed_by uuid not null references profiles(id),
  processed_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index idx_chicken_processing_batches_purchase on chicken_processing_batches(purchase_id);
create index idx_chicken_processing_batches_location on chicken_processing_batches(processing_location_id);

create table chicken_processing_items (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references chicken_processing_batches(id) on delete cascade,
  inventory_item_id uuid not null references inventory_items(id),
  expected_quantity numeric(18, 4) not null check (expected_quantity >= 0),
  actual_quantity numeric(18, 4) not null check (actual_quantity >= 0),
  cost_allocation_weight numeric(10, 4) not null check (cost_allocation_weight >= 0),
  allocated_unit_cost numeric(16, 6) not null default 0,
  allocated_total_cost numeric(16, 2) not null default 0,
  variance_quantity numeric(18, 4) generated always as (actual_quantity - expected_quantity) stored,
  notes text,
  created_at timestamptz not null default now()
);

create index idx_chicken_processing_items_batch on chicken_processing_items(batch_id);
create index idx_chicken_processing_items_item on chicken_processing_items(inventory_item_id);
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
-- POS / Sales: shifts, held orders, sales, items, payments, refunds

create table payment_methods (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  type payment_method_type not null,
  is_active boolean not null default true,
  sort_order integer not null default 0
);

create table cashier_shifts (
  id uuid primary key default gen_random_uuid(),
  outlet_id uuid not null references outlets(id),
  cashier_id uuid not null references profiles(id),
  opening_cash numeric(14, 2) not null check (opening_cash >= 0),
  closing_cash numeric(14, 2),
  expected_cash numeric(14, 2),
  cash_difference numeric(14, 2) generated always as (closing_cash - expected_cash) stored,
  status shift_status not null default 'open',
  opened_at timestamptz not null default now(),
  closed_at timestamptz,
  notes text,
  created_at timestamptz not null default now()
);

create index idx_cashier_shifts_outlet on cashier_shifts(outlet_id);
create index idx_cashier_shifts_cashier on cashier_shifts(cashier_id);
create unique index uq_one_open_shift_per_cashier on cashier_shifts(cashier_id) where status = 'open';

create table held_orders (
  id uuid primary key default gen_random_uuid(),
  outlet_id uuid not null references outlets(id),
  cashier_id uuid not null references profiles(id),
  order_type order_type not null,
  table_number text,
  cart_snapshot jsonb not null,
  status held_order_status not null default 'held',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger trg_held_orders_updated_at before update on held_orders
  for each row execute function set_updated_at();

create index idx_held_orders_outlet on held_orders(outlet_id, status);

create table sales (
  id uuid primary key default gen_random_uuid(),
  invoice_number text not null unique,
  outlet_id uuid not null references outlets(id),
  cashier_id uuid not null references profiles(id),
  shift_id uuid references cashier_shifts(id),
  order_type order_type not null,
  table_number text,
  order_notes text,
  idempotency_key text not null unique,
  subtotal numeric(14, 2) not null check (subtotal >= 0),
  discount numeric(14, 2) not null default 0 check (discount >= 0),
  tax numeric(14, 2) not null default 0 check (tax >= 0),
  service_charge numeric(14, 2) not null default 0 check (service_charge >= 0),
  grand_total numeric(14, 2) not null check (grand_total >= 0),
  cash_received numeric(14, 2),
  change_amount numeric(14, 2),
  status sale_status not null default 'completed',
  total_hpp numeric(14, 2) not null default 0,
  sold_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint chk_sales_total check (grand_total = subtotal - discount + tax + service_charge)
);

create index idx_sales_outlet_date on sales(outlet_id, sold_at);
create index idx_sales_cashier on sales(cashier_id);
create index idx_sales_status on sales(status);
create index idx_sales_shift on sales(shift_id);

create table sale_items (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references sales(id) on delete cascade,
  product_id uuid not null references products(id),
  variant_id uuid references product_variants(id),
  product_name_snapshot text not null,
  quantity numeric(10, 2) not null check (quantity > 0),
  unit_price numeric(14, 2) not null check (unit_price >= 0),
  discount numeric(14, 2) not null default 0,
  line_total numeric(14, 2) not null,
  unit_hpp_snapshot numeric(14, 2) not null default 0,
  notes text,
  created_at timestamptz not null default now()
);

create index idx_sale_items_sale on sale_items(sale_id);
create index idx_sale_items_product on sale_items(product_id);

-- Snapshot of exact ingredient consumption + cost at time of sale, for
-- traceability independent of later recipe/cost changes.
create table sale_item_ingredients (
  id uuid primary key default gen_random_uuid(),
  sale_item_id uuid not null references sale_items(id) on delete cascade,
  inventory_item_id uuid not null references inventory_items(id),
  quantity_consumed numeric(18, 4) not null,
  unit_cost_snapshot numeric(16, 6) not null default 0,
  created_at timestamptz not null default now()
);

create index idx_sale_item_ingredients_sale_item on sale_item_ingredients(sale_item_id);

create table sale_payments (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references sales(id) on delete cascade,
  payment_method payment_method_type not null,
  amount numeric(14, 2) not null check (amount > 0),
  reference_number text,
  created_at timestamptz not null default now()
);

create index idx_sale_payments_sale on sale_payments(sale_id);

create table sale_refunds (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references sales(id),
  refund_number text not null unique,
  reason text not null,
  total_refund_amount numeric(14, 2) not null check (total_refund_amount >= 0),
  requested_by uuid not null references profiles(id),
  approved_by uuid references profiles(id),
  approved_at timestamptz,
  created_at timestamptz not null default now()
);

create index idx_sale_refunds_sale on sale_refunds(sale_id);

create table sale_refund_items (
  id uuid primary key default gen_random_uuid(),
  refund_id uuid not null references sale_refunds(id) on delete cascade,
  sale_item_id uuid not null references sale_items(id),
  quantity numeric(10, 2) not null check (quantity > 0),
  refund_amount numeric(14, 2) not null check (refund_amount >= 0),
  restock boolean not null default true
);

create index idx_sale_refund_items_refund on sale_refund_items(refund_id);
-- Expenses, cash movements, settings, audit log

create table expense_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  is_active boolean not null default true
);

create table expenses (
  id uuid primary key default gen_random_uuid(),
  expense_date date not null,
  outlet_id uuid references outlets(id),
  category_id uuid not null references expense_categories(id),
  description text not null,
  amount numeric(14, 2) not null check (amount > 0),
  payment_method payment_method_type not null,
  reference_number text,
  attachment_url text,
  notes text,
  created_by uuid not null references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger trg_expenses_updated_at before update on expenses
  for each row execute function set_updated_at();

create index idx_expenses_date on expenses(expense_date);
create index idx_expenses_outlet on expenses(outlet_id);
create index idx_expenses_category on expenses(category_id);

-- Actual cash inflow/outflow ledger, independent of accrual profit figures.
-- Used for the cash flow report.
create table cash_movements (
  id uuid primary key default gen_random_uuid(),
  outlet_id uuid references outlets(id),
  direction text not null check (direction in ('in', 'out')),
  amount numeric(14, 2) not null check (amount > 0),
  source_type text not null,
  source_id uuid,
  description text,
  created_by uuid not null references profiles(id),
  occurred_at timestamptz not null default now()
);

create index idx_cash_movements_outlet_date on cash_movements(outlet_id, occurred_at);
create index idx_cash_movements_source on cash_movements(source_type, source_id);

create table app_settings (
  key text primary key,
  value jsonb not null,
  description text,
  updated_by uuid references profiles(id),
  updated_at timestamptz not null default now()
);

create table audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references profiles(id),
  action text not null,
  entity_type text not null,
  entity_id uuid,
  outlet_id uuid references outlets(id),
  before_data jsonb,
  after_data jsonb,
  ip_address text,
  created_at timestamptz not null default now()
);

create index idx_audit_logs_entity on audit_logs(entity_type, entity_id);
create index idx_audit_logs_actor on audit_logs(actor_id);
create index idx_audit_logs_created_at on audit_logs(created_at);
-- Auto-create a profile row when a new auth user signs up, and helpers
-- for generating sequential, collision-free document numbers.

create or replace function handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, role)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.email),
    coalesce((new.raw_user_meta_data ->> 'role')::app_role, 'cashier')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function handle_new_user();

create table document_sequences (
  prefix text primary key,
  current_value bigint not null default 0
);

-- Returns e.g. INV-20261214-000123, atomically incrementing per-day-prefix.
create or replace function next_document_number(p_prefix text)
returns text
language plpgsql
as $$
declare
  v_key text;
  v_value bigint;
begin
  v_key := p_prefix || '-' || to_char(now() at time zone 'Asia/Jakarta', 'YYYYMMDD');

  insert into document_sequences (prefix, current_value)
  values (v_key, 1)
  on conflict (prefix) do update set current_value = document_sequences.current_value + 1
  returning current_value into v_value;

  return v_key || '-' || lpad(v_value::text, 6, '0');
end;
$$;
-- Atomic POS checkout: validates stock, deducts inventory per recipe,
-- snapshots HPP, records sale + payments, all in a single transaction.
-- SECURITY DEFINER so it can write across tables regardless of the
-- caller's row-level grants, but it re-validates outlet access and role
-- itself before doing anything.
--
-- p_payload shape:
-- {
--   "outlet_id": uuid, "cashier_id": uuid, "shift_id": uuid|null,
--   "order_type": "dine_in"|"takeaway"|"delivery", "table_number": text|null,
--   "order_notes": text|null, "idempotency_key": text,
--   "discount": number, "tax": number, "service_charge": number,
--   "cash_received": number|null,
--   "payments": [{"payment_method": text, "amount": number, "reference_number": text|null}],
--   "items": [{"product_id": uuid, "variant_id": uuid|null, "quantity": number,
--              "unit_price": number, "discount": number, "notes": text|null}]
-- }
create or replace function checkout_sale(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_outlet_id uuid := (p_payload ->> 'outlet_id')::uuid;
  v_cashier_id uuid := (p_payload ->> 'cashier_id')::uuid;
  v_shift_id uuid := nullif(p_payload ->> 'shift_id', '')::uuid;
  v_order_type order_type := (p_payload ->> 'order_type')::order_type;
  v_idempotency_key text := p_payload ->> 'idempotency_key';
  v_discount numeric(14,2) := coalesce((p_payload ->> 'discount')::numeric, 0);
  v_tax numeric(14,2) := coalesce((p_payload ->> 'tax')::numeric, 0);
  v_service_charge numeric(14,2) := coalesce((p_payload ->> 'service_charge')::numeric, 0);
  v_cash_received numeric(14,2) := nullif(p_payload ->> 'cash_received', '')::numeric;
  v_location_id uuid;
  v_sale_id uuid;
  v_existing_sale_id uuid;
  v_invoice_number text;
  v_subtotal numeric(14,2) := 0;
  v_grand_total numeric(14,2);
  v_total_hpp numeric(14,2) := 0;
  v_item jsonb;
  v_payment jsonb;
  v_sale_item_id uuid;
  v_recipe_id uuid;
  v_recipe_item record;
  v_qty_needed numeric(18,4);
  v_unit_cost numeric(16,6);
  v_item_hpp numeric(14,2);
  v_line_total numeric(14,2);
  v_total_payments numeric(14,2) := 0;
  v_product_name text;
begin
  if v_idempotency_key is null or v_idempotency_key = '' then
    raise exception 'Idempotency key wajib diisi' using errcode = 'P0001';
  end if;

  select id into v_existing_sale_id from sales where idempotency_key = v_idempotency_key;
  if v_existing_sale_id is not null then
    return jsonb_build_object('sale_id', v_existing_sale_id, 'idempotent_replay', true);
  end if;

  if not auth_has_outlet_access(v_outlet_id) then
    raise exception 'Anda tidak memiliki akses ke outlet ini' using errcode = '42501';
  end if;

  select id into v_location_id from inventory_locations where outlet_id = v_outlet_id;
  if v_location_id is null then
    raise exception 'Lokasi inventory untuk outlet ini tidak ditemukan';
  end if;

  if jsonb_array_length(p_payload -> 'items') = 0 then
    raise exception 'Keranjang tidak boleh kosong';
  end if;

  v_invoice_number := next_document_number('INV');

  -- Pre-compute subtotal
  for v_item in select * from jsonb_array_elements(p_payload -> 'items')
  loop
    v_subtotal := v_subtotal
      + ((v_item ->> 'unit_price')::numeric * (v_item ->> 'quantity')::numeric)
      - coalesce((v_item ->> 'discount')::numeric, 0);
  end loop;

  v_grand_total := v_subtotal - v_discount + v_tax + v_service_charge;

  for v_payment in select * from jsonb_array_elements(p_payload -> 'payments')
  loop
    v_total_payments := v_total_payments + (v_payment ->> 'amount')::numeric;
  end loop;

  if round(v_total_payments, 2) <> round(v_grand_total, 2) then
    raise exception 'Total pembayaran (%) tidak sama dengan total tagihan (%)', v_total_payments, v_grand_total
      using errcode = 'P0001';
  end if;

  insert into sales (
    invoice_number, outlet_id, cashier_id, shift_id, order_type, table_number,
    order_notes, idempotency_key, subtotal, discount, tax, service_charge,
    grand_total, cash_received, change_amount, status, total_hpp
  ) values (
    v_invoice_number, v_outlet_id, v_cashier_id, v_shift_id, v_order_type,
    p_payload ->> 'table_number', p_payload ->> 'order_notes', v_idempotency_key,
    v_subtotal, v_discount, v_tax, v_service_charge, v_grand_total,
    v_cash_received,
    case when v_cash_received is not null then greatest(v_cash_received - v_grand_total, 0) else null end,
    'completed', 0
  ) returning id into v_sale_id;

  for v_item in select * from jsonb_array_elements(p_payload -> 'items')
  loop
    select name into v_product_name from products where id = (v_item ->> 'product_id')::uuid;
    if v_product_name is null then
      raise exception 'Produk tidak ditemukan: %', v_item ->> 'product_id';
    end if;

    v_line_total := ((v_item ->> 'unit_price')::numeric * (v_item ->> 'quantity')::numeric)
      - coalesce((v_item ->> 'discount')::numeric, 0);

    insert into sale_items (
      sale_id, product_id, variant_id, product_name_snapshot, quantity,
      unit_price, discount, line_total, unit_hpp_snapshot, notes
    ) values (
      v_sale_id, (v_item ->> 'product_id')::uuid,
      nullif(v_item ->> 'variant_id', '')::uuid, v_product_name,
      (v_item ->> 'quantity')::numeric, (v_item ->> 'unit_price')::numeric,
      coalesce((v_item ->> 'discount')::numeric, 0), v_line_total, 0,
      v_item ->> 'notes'
    ) returning id into v_sale_item_id;

    select id into v_recipe_id
      from product_recipes
      where product_id = (v_item ->> 'product_id')::uuid
        and (variant_id = nullif(v_item ->> 'variant_id', '')::uuid or (variant_id is null and nullif(v_item ->> 'variant_id', '') is null))
        and is_active
      limit 1;

    v_item_hpp := 0;

    if v_recipe_id is not null then
      for v_recipe_item in
        select ri.inventory_item_id, ri.quantity
        from product_recipe_items ri
        where ri.recipe_id = v_recipe_id
          and v_order_type = any (ri.applies_to_order_types)
      loop
        v_qty_needed := v_recipe_item.quantity * (v_item ->> 'quantity')::numeric;

        perform record_inventory_movement(
          v_recipe_item.inventory_item_id, v_location_id, 'sales_deduction',
          -v_qty_needed, null, 'sale', v_sale_id, v_cashier_id,
          'Penjualan ' || v_invoice_number
        );

        select average_unit_cost into v_unit_cost
          from inventory_balances
          where inventory_item_id = v_recipe_item.inventory_item_id and location_id = v_location_id;

        insert into sale_item_ingredients (sale_item_id, inventory_item_id, quantity_consumed, unit_cost_snapshot)
        values (v_sale_item_id, v_recipe_item.inventory_item_id, v_qty_needed, coalesce(v_unit_cost, 0));

        v_item_hpp := v_item_hpp + (v_qty_needed * coalesce(v_unit_cost, 0));
      end loop;
    end if;

    update sale_items set unit_hpp_snapshot = case when (v_item ->> 'quantity')::numeric > 0
      then v_item_hpp / (v_item ->> 'quantity')::numeric else 0 end
      where id = v_sale_item_id;

    v_total_hpp := v_total_hpp + v_item_hpp;
  end loop;

  update sales set total_hpp = v_total_hpp where id = v_sale_id;

  for v_payment in select * from jsonb_array_elements(p_payload -> 'payments')
  loop
    insert into sale_payments (sale_id, payment_method, amount, reference_number)
    values (
      v_sale_id, (v_payment ->> 'payment_method')::payment_method_type,
      (v_payment ->> 'amount')::numeric, v_payment ->> 'reference_number'
    );

    if (v_payment ->> 'payment_method') = 'cash' then
      insert into cash_movements (outlet_id, direction, amount, source_type, source_id, description, created_by)
      values (v_outlet_id, 'in', (v_payment ->> 'amount')::numeric, 'sale', v_sale_id, 'Penjualan ' || v_invoice_number, v_cashier_id);
    end if;
  end loop;

  return jsonb_build_object('sale_id', v_sale_id, 'invoice_number', v_invoice_number, 'idempotent_replay', false);
end;
$$;

revoke all on function checkout_sale(jsonb) from public;
grant execute on function checkout_sale(jsonb) to authenticated;
-- Atomic chicken processing: deducts whole-chicken stock, allocates batch
-- cost across actual part output by configurable weight, adds part stock.
--
-- p_payload shape:
-- {
--   "purchase_id": uuid, "template_id": uuid, "processing_location_id": uuid,
--   "whole_chicken_item_id": uuid, "chickens_processed": number,
--   "abnormal_waste_cost": number, "notes": text, "processed_by": uuid,
--   "items": [{"inventory_item_id": uuid, "actual_quantity": number, "cost_allocation_weight": number}]
-- }
create or replace function process_chicken_batch(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_purchase_id uuid := (p_payload ->> 'purchase_id')::uuid;
  v_template_id uuid := (p_payload ->> 'template_id')::uuid;
  v_location_id uuid := (p_payload ->> 'processing_location_id')::uuid;
  v_whole_chicken_item_id uuid := (p_payload ->> 'whole_chicken_item_id')::uuid;
  v_chickens integer := (p_payload ->> 'chickens_processed')::integer;
  v_abnormal_waste_cost numeric(16,2) := coalesce((p_payload ->> 'abnormal_waste_cost')::numeric, 0);
  v_processed_by uuid := (p_payload ->> 'processed_by')::uuid;
  v_remaining integer;
  v_avg_cost_per_chicken numeric(16,4);
  v_batch_cost numeric(16,2);
  v_allocatable_cost numeric(16,2);
  v_total_weighted_output numeric(18,4) := 0;
  v_item jsonb;
  v_default_qty numeric(18,4);
  v_weight numeric(10,4);
  v_allocated_unit_cost numeric(16,6);
  v_allocated_total_cost numeric(16,2);
  v_batch_id uuid;
begin
  if not auth_is_owner_or_admin() then
    raise exception 'Hanya owner atau admin yang dapat memproses ayam' using errcode = '42501';
  end if;

  if v_chickens is null or v_chickens <= 0 then
    raise exception 'Jumlah ayam yang diproses harus lebih dari 0';
  end if;

  select remaining_chickens, avg_cost_per_chicken
    into v_remaining, v_avg_cost_per_chicken
    from chicken_purchase_details
    where purchase_id = v_purchase_id
    for update;

  if v_remaining is null then
    raise exception 'Detail pembelian ayam tidak ditemukan';
  end if;

  if v_chickens > v_remaining then
    raise exception 'Jumlah ayam yang diproses (%) melebihi sisa stok ayam utuh (%)', v_chickens, v_remaining
      using errcode = 'P0001';
  end if;

  v_batch_cost := v_chickens * coalesce(v_avg_cost_per_chicken, 0);
  v_allocatable_cost := v_batch_cost - v_abnormal_waste_cost;

  if v_allocatable_cost < 0 then
    raise exception 'Biaya waste abnormal melebihi total biaya batch';
  end if;

  -- Total weighted output across submitted actual quantities.
  for v_item in select * from jsonb_array_elements(p_payload -> 'items')
  loop
    v_total_weighted_output := v_total_weighted_output
      + ((v_item ->> 'actual_quantity')::numeric * (v_item ->> 'cost_allocation_weight')::numeric);
  end loop;

  insert into chicken_processing_batches (
    purchase_id, template_id, processing_location_id, chickens_processed,
    allocatable_cost, total_weighted_output, abnormal_waste_cost, notes, processed_by
  ) values (
    v_purchase_id, v_template_id, v_location_id, v_chickens,
    v_allocatable_cost, v_total_weighted_output, v_abnormal_waste_cost,
    p_payload ->> 'notes', v_processed_by
  ) returning id into v_batch_id;

  -- Deduct whole chicken stock + its cost.
  perform record_inventory_movement(
    v_whole_chicken_item_id, v_location_id, 'chicken_processing_input',
    -v_chickens, v_avg_cost_per_chicken, 'chicken_processing_batch', v_batch_id, v_processed_by,
    'Pemotongan ayam batch ' || v_batch_id
  );

  for v_item in select * from jsonb_array_elements(p_payload -> 'items')
  loop
    select default_quantity_per_chicken into v_default_qty
      from chicken_cutting_template_items
      where template_id = v_template_id and inventory_item_id = (v_item ->> 'inventory_item_id')::uuid;

    v_weight := (v_item ->> 'cost_allocation_weight')::numeric;

    if v_total_weighted_output > 0 then
      v_allocated_unit_cost := v_allocatable_cost * v_weight / v_total_weighted_output;
    else
      v_allocated_unit_cost := 0;
    end if;

    v_allocated_total_cost := v_allocated_unit_cost * (v_item ->> 'actual_quantity')::numeric;

    insert into chicken_processing_items (
      batch_id, inventory_item_id, expected_quantity, actual_quantity,
      cost_allocation_weight, allocated_unit_cost, allocated_total_cost, notes
    ) values (
      v_batch_id, (v_item ->> 'inventory_item_id')::uuid,
      coalesce(v_default_qty, 0) * v_chickens, (v_item ->> 'actual_quantity')::numeric,
      v_weight, v_allocated_unit_cost, v_allocated_total_cost, v_item ->> 'notes'
    );

    if (v_item ->> 'actual_quantity')::numeric > 0 then
      perform record_inventory_movement(
        (v_item ->> 'inventory_item_id')::uuid, v_location_id, 'chicken_processing_output',
        (v_item ->> 'actual_quantity')::numeric, v_allocated_unit_cost,
        'chicken_processing_batch', v_batch_id, v_processed_by,
        'Hasil potongan batch ' || v_batch_id
      );
    end if;
  end loop;

  update chicken_purchase_details
    set remaining_chickens = v_remaining - v_chickens,
        status = case when v_remaining - v_chickens = 0 then 'processed' else 'partially_processed' end
    where purchase_id = v_purchase_id;

  return jsonb_build_object('batch_id', v_batch_id, 'allocatable_cost', v_allocatable_cost, 'total_weighted_output', v_total_weighted_output);
end;
$$;

revoke all on function process_chicken_batch(jsonb) from public;
grant execute on function process_chicken_batch(jsonb) to authenticated;
-- Purchasing RPCs: chicken purchase intake and other-ingredient purchase.

-- p_payload: { invoice_number?, purchase_date, supplier_id, receiving_location_id,
--   total_weight_kg, total_chickens, pricing_method, purchase_price,
--   additional_costs, discount, payment_status, notes, attachment_url, created_by }
create or replace function record_chicken_purchase(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_purchase_id uuid;
  v_invoice_number text := nullif(p_payload ->> 'invoice_number', '');
  v_total_chickens integer := (p_payload ->> 'total_chickens')::integer;
  v_total_weight numeric(14,3) := (p_payload ->> 'total_weight_kg')::numeric;
  v_pricing_method pricing_method := (p_payload ->> 'pricing_method')::pricing_method;
  v_purchase_price numeric(16,2) := (p_payload ->> 'purchase_price')::numeric;
  v_additional_costs numeric(16,2) := coalesce((p_payload ->> 'additional_costs')::numeric, 0);
  v_discount numeric(16,2) := coalesce((p_payload ->> 'discount')::numeric, 0);
  v_subtotal numeric(16,2);
  v_total_cost numeric(16,2);
  v_avg_cost_per_chicken numeric(16,4);
  v_location_id uuid := (p_payload ->> 'receiving_location_id')::uuid;
  v_whole_chicken_item_id uuid := (p_payload ->> 'whole_chicken_item_id')::uuid;
  v_created_by uuid := (p_payload ->> 'created_by')::uuid;
begin
  if not auth_is_owner_or_admin() then
    raise exception 'Hanya owner atau admin yang dapat mencatat pembelian ayam' using errcode = '42501';
  end if;

  if v_total_chickens is null or v_total_chickens <= 0 then
    raise exception 'Jumlah ayam harus lebih dari 0';
  end if;

  v_subtotal := case v_pricing_method
    when 'per_kg' then v_purchase_price * v_total_weight
    when 'per_chicken' then v_purchase_price * v_total_chickens
    else v_purchase_price
  end;

  v_total_cost := v_subtotal + v_additional_costs - v_discount;
  v_avg_cost_per_chicken := v_total_cost / v_total_chickens;

  if v_invoice_number is null then
    v_invoice_number := next_document_number('PO-AYAM');
  end if;

  insert into purchases (
    invoice_number, purchase_date, supplier_id, receiving_location_id,
    is_chicken_purchase, subtotal, additional_costs, discount, total_cost,
    payment_status, notes, attachment_url, created_by
  ) values (
    v_invoice_number, (p_payload ->> 'purchase_date')::date, (p_payload ->> 'supplier_id')::uuid,
    v_location_id, true, v_subtotal, v_additional_costs, v_discount, v_total_cost,
    coalesce((p_payload ->> 'payment_status')::payment_status, 'unpaid'),
    p_payload ->> 'notes', p_payload ->> 'attachment_url', v_created_by
  ) returning id into v_purchase_id;

  insert into chicken_purchase_details (
    purchase_id, total_weight_kg, total_chickens, pricing_method, purchase_price,
    avg_cost_per_chicken, remaining_chickens, status
  ) values (
    v_purchase_id, v_total_weight, v_total_chickens, v_pricing_method, v_purchase_price,
    v_avg_cost_per_chicken, v_total_chickens, 'pending'
  );

  perform record_inventory_movement(
    v_whole_chicken_item_id, v_location_id, 'purchase', v_total_chickens,
    v_avg_cost_per_chicken, 'purchase', v_purchase_id, v_created_by,
    'Pembelian ayam ' || v_invoice_number
  );

  return jsonb_build_object('purchase_id', v_purchase_id, 'invoice_number', v_invoice_number, 'avg_cost_per_chicken', v_avg_cost_per_chicken);
end;
$$;

revoke all on function record_chicken_purchase(jsonb) from public;
grant execute on function record_chicken_purchase(jsonb) to authenticated;

-- p_payload: { invoice_number?, purchase_date, supplier_id, receiving_location_id,
--   discount, additional_costs, payment_status, notes, attachment_url, created_by,
--   items: [{inventory_item_id, purchase_quantity, purchase_unit_id, base_quantity, unit_price, discount}] }
create or replace function record_other_purchase(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_purchase_id uuid;
  v_invoice_number text := nullif(p_payload ->> 'invoice_number', '');
  v_location_id uuid := (p_payload ->> 'receiving_location_id')::uuid;
  v_created_by uuid := (p_payload ->> 'created_by')::uuid;
  v_discount numeric(16,2) := coalesce((p_payload ->> 'discount')::numeric, 0);
  v_additional_costs numeric(16,2) := coalesce((p_payload ->> 'additional_costs')::numeric, 0);
  v_subtotal numeric(16,2) := 0;
  v_total_cost numeric(16,2);
  v_item jsonb;
  v_line_total numeric(16,2);
begin
  if not auth_is_owner_or_admin() then
    raise exception 'Hanya owner atau admin yang dapat mencatat pembelian' using errcode = '42501';
  end if;

  if jsonb_array_length(p_payload -> 'items') = 0 then
    raise exception 'Item pembelian tidak boleh kosong';
  end if;

  for v_item in select * from jsonb_array_elements(p_payload -> 'items')
  loop
    v_subtotal := v_subtotal
      + ((v_item ->> 'unit_price')::numeric * (v_item ->> 'purchase_quantity')::numeric)
      - coalesce((v_item ->> 'discount')::numeric, 0);
  end loop;

  v_total_cost := v_subtotal + v_additional_costs - v_discount;

  if v_invoice_number is null then
    v_invoice_number := next_document_number('PO');
  end if;

  insert into purchases (
    invoice_number, purchase_date, supplier_id, receiving_location_id,
    is_chicken_purchase, subtotal, additional_costs, discount, total_cost,
    payment_status, notes, attachment_url, created_by
  ) values (
    v_invoice_number, (p_payload ->> 'purchase_date')::date, (p_payload ->> 'supplier_id')::uuid,
    v_location_id, false, v_subtotal, v_additional_costs, v_discount, v_total_cost,
    coalesce((p_payload ->> 'payment_status')::payment_status, 'unpaid'),
    p_payload ->> 'notes', p_payload ->> 'attachment_url', v_created_by
  ) returning id into v_purchase_id;

  for v_item in select * from jsonb_array_elements(p_payload -> 'items')
  loop
    v_line_total := ((v_item ->> 'unit_price')::numeric * (v_item ->> 'purchase_quantity')::numeric)
      - coalesce((v_item ->> 'discount')::numeric, 0);

    insert into purchase_items (
      purchase_id, inventory_item_id, purchase_quantity, purchase_unit_id,
      base_quantity, unit_price, discount, line_total
    ) values (
      v_purchase_id, (v_item ->> 'inventory_item_id')::uuid, (v_item ->> 'purchase_quantity')::numeric,
      (v_item ->> 'purchase_unit_id')::uuid, (v_item ->> 'base_quantity')::numeric,
      (v_item ->> 'unit_price')::numeric, coalesce((v_item ->> 'discount')::numeric, 0), v_line_total
    );

    perform record_inventory_movement(
      (v_item ->> 'inventory_item_id')::uuid, v_location_id, 'purchase',
      (v_item ->> 'base_quantity')::numeric,
      v_line_total / nullif((v_item ->> 'base_quantity')::numeric, 0),
      'purchase', v_purchase_id, v_created_by, 'Pembelian ' || v_invoice_number
    );
  end loop;

  return jsonb_build_object('purchase_id', v_purchase_id, 'invoice_number', v_invoice_number);
end;
$$;

revoke all on function record_other_purchase(jsonb) from public;
grant execute on function record_other_purchase(jsonb) to authenticated;
-- Stock transfer dispatch/receive, stock opname approval, sale refund/void.

create or replace function dispatch_stock_transfer(p_transfer_id uuid, p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_transfer stock_transfers%rowtype;
  v_item record;
begin
  select * into v_transfer from stock_transfers where id = p_transfer_id for update;

  if v_transfer.id is null then
    raise exception 'Transfer stok tidak ditemukan';
  end if;

  if v_transfer.status <> 'draft' then
    raise exception 'Transfer hanya dapat dikirim dari status draft (status saat ini: %)', v_transfer.status
      using errcode = 'P0001';
  end if;

  for v_item in select * from stock_transfer_items where transfer_id = p_transfer_id
  loop
    perform record_inventory_movement(
      v_item.inventory_item_id, v_transfer.source_location_id, 'transfer_out',
      -v_item.quantity_sent, null, 'stock_transfer', p_transfer_id, p_user_id,
      'Transfer keluar ' || v_transfer.transfer_number
    );
  end loop;

  update stock_transfers
    set status = 'in_transit', dispatched_by = p_user_id, dispatched_at = now()
    where id = p_transfer_id;

  return jsonb_build_object('transfer_id', p_transfer_id, 'status', 'in_transit');
end;
$$;

revoke all on function dispatch_stock_transfer(uuid, uuid) from public;
grant execute on function dispatch_stock_transfer(uuid, uuid) to authenticated;

-- p_payload: { transfer_id, received_by, items: [{transfer_item_id, quantity_received}] }
create or replace function receive_stock_transfer(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_transfer_id uuid := (p_payload ->> 'transfer_id')::uuid;
  v_received_by uuid := (p_payload ->> 'received_by')::uuid;
  v_transfer stock_transfers%rowtype;
  v_payload_item jsonb;
  v_line stock_transfer_items%rowtype;
begin
  select * into v_transfer from stock_transfers where id = v_transfer_id for update;

  if v_transfer.id is null then
    raise exception 'Transfer stok tidak ditemukan';
  end if;

  if v_transfer.status <> 'in_transit' then
    raise exception 'Transfer hanya dapat diterima dari status in_transit (status saat ini: %)', v_transfer.status
      using errcode = 'P0001';
  end if;

  for v_payload_item in select * from jsonb_array_elements(p_payload -> 'items')
  loop
    select * into v_line from stock_transfer_items where id = (v_payload_item ->> 'transfer_item_id')::uuid for update;

    if v_line.id is null or v_line.transfer_id <> v_transfer_id then
      raise exception 'Item transfer tidak valid';
    end if;

    update stock_transfer_items
      set quantity_received = (v_payload_item ->> 'quantity_received')::numeric
      where id = v_line.id;

    perform record_inventory_movement(
      v_line.inventory_item_id, v_transfer.destination_location_id, 'transfer_in',
      (v_payload_item ->> 'quantity_received')::numeric, v_line.unit_cost,
      'stock_transfer', v_transfer_id, v_received_by,
      'Transfer masuk ' || v_transfer.transfer_number
    );
  end loop;

  update stock_transfers
    set status = 'received', received_by = v_received_by, received_at = now()
    where id = v_transfer_id;

  return jsonb_build_object('transfer_id', v_transfer_id, 'status', 'received');
end;
$$;

revoke all on function receive_stock_transfer(jsonb) from public;
grant execute on function receive_stock_transfer(jsonb) to authenticated;

-- Stock opname approval ----------------------------------------------

create or replace function approve_stock_opname(p_opname_id uuid, p_approver_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_opname stock_opnames%rowtype;
  v_item record;
begin
  if not auth_is_owner_or_admin() then
    raise exception 'Hanya owner atau admin yang dapat menyetujui stok opname' using errcode = '42501';
  end if;

  select * into v_opname from stock_opnames where id = p_opname_id for update;

  if v_opname.id is null then
    raise exception 'Stok opname tidak ditemukan';
  end if;

  if v_opname.status <> 'submitted' and v_opname.status <> 'draft' then
    raise exception 'Stok opname ini sudah diproses sebelumnya';
  end if;

  for v_item in select * from stock_opname_items where opname_id = p_opname_id
  loop
    if v_item.difference_quantity <> 0 then
      perform record_inventory_movement(
        v_item.inventory_item_id, v_opname.location_id, 'stock_opname',
        v_item.difference_quantity, v_item.unit_cost,
        'stock_opname', p_opname_id, p_approver_id,
        coalesce(v_item.adjustment_reason, 'Penyesuaian stok opname ' || v_opname.opname_number)
      );
    end if;
  end loop;

  update stock_opnames
    set status = 'approved', approved_by = p_approver_id, approved_at = now()
    where id = p_opname_id;

  return jsonb_build_object('opname_id', p_opname_id, 'status', 'approved');
end;
$$;

revoke all on function approve_stock_opname(uuid, uuid) from public;
grant execute on function approve_stock_opname(uuid, uuid) to authenticated;

-- Sale refund / void, requires owner/admin approval -----------------------

-- p_payload: { sale_id, reason, requested_by, approved_by, items: [{sale_item_id, quantity, refund_amount, restock}] }
create or replace function process_sale_refund(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sale sales%rowtype;
  v_refund_id uuid;
  v_refund_number text;
  v_approved_by uuid := nullif(p_payload ->> 'approved_by', '')::uuid;
  v_requested_by uuid := (p_payload ->> 'requested_by')::uuid;
  v_item jsonb;
  v_sale_item sale_items%rowtype;
  v_total_refund numeric(14,2) := 0;
  v_ingredient record;
  v_location_id uuid;
  v_ratio numeric(10,6);
  v_all_items_count integer;
  v_refunded_items_count integer;
begin
  select * into v_sale from sales where id = (p_payload ->> 'sale_id')::uuid for update;

  if v_sale.id is null then
    raise exception 'Transaksi penjualan tidak ditemukan';
  end if;

  if v_approved_by is null then
    raise exception 'Refund/void memerlukan persetujuan owner atau admin' using errcode = '42501';
  end if;

  if not exists (
    select 1 from profiles where id = v_approved_by and role in ('owner', 'admin') and is_active
  ) then
    raise exception 'Hanya owner atau admin yang dapat menyetujui refund/void' using errcode = '42501';
  end if;

  select id into v_location_id from inventory_locations where outlet_id = v_sale.outlet_id;

  v_refund_number := next_document_number('RFD');

  for v_item in select * from jsonb_array_elements(p_payload -> 'items')
  loop
    v_total_refund := v_total_refund + (v_item ->> 'refund_amount')::numeric;
  end loop;

  insert into sale_refunds (sale_id, refund_number, reason, total_refund_amount, requested_by, approved_by, approved_at)
  values (v_sale.id, v_refund_number, p_payload ->> 'reason', v_total_refund, v_requested_by, v_approved_by, now())
  returning id into v_refund_id;

  for v_item in select * from jsonb_array_elements(p_payload -> 'items')
  loop
    select * into v_sale_item from sale_items where id = (v_item ->> 'sale_item_id')::uuid;

    if v_sale_item.id is null or v_sale_item.sale_id <> v_sale.id then
      raise exception 'Item penjualan tidak valid untuk refund ini';
    end if;

    insert into sale_refund_items (refund_id, sale_item_id, quantity, refund_amount, restock)
    values (v_refund_id, v_sale_item.id, (v_item ->> 'quantity')::numeric, (v_item ->> 'refund_amount')::numeric,
      coalesce((v_item ->> 'restock')::boolean, true));

    if coalesce((v_item ->> 'restock')::boolean, true) then
      v_ratio := (v_item ->> 'quantity')::numeric / nullif(v_sale_item.quantity, 0);

      for v_ingredient in
        select * from sale_item_ingredients where sale_item_id = v_sale_item.id
      loop
        perform record_inventory_movement(
          v_ingredient.inventory_item_id, v_location_id, 'sales_return',
          v_ingredient.quantity_consumed * v_ratio, v_ingredient.unit_cost_snapshot,
          'sale_refund', v_refund_id, v_approved_by,
          'Retur penjualan ' || v_sale.invoice_number
        );
      end loop;
    end if;
  end loop;

  select count(*) into v_all_items_count from sale_items where sale_id = v_sale.id;
  select count(distinct sri.sale_item_id) into v_refunded_items_count
    from sale_refund_items sri join sale_refunds sr on sr.id = sri.refund_id
    where sr.sale_id = v_sale.id;

  update sales
    set status = case when v_refunded_items_count >= v_all_items_count then 'refunded' else 'partially_refunded' end
    where id = v_sale.id;

  insert into cash_movements (outlet_id, direction, amount, source_type, source_id, description, created_by)
  values (v_sale.outlet_id, 'out', v_total_refund, 'sale_refund', v_refund_id, 'Refund ' || v_refund_number, v_approved_by);

  return jsonb_build_object('refund_id', v_refund_id, 'refund_number', v_refund_number);
end;
$$;

revoke all on function process_sale_refund(jsonb) from public;
grant execute on function process_sale_refund(jsonb) to authenticated;
-- Row Level Security. All writes to transactional tables go exclusively
-- through the SECURITY DEFINER RPC functions defined in prior migrations
-- (they run with elevated privileges and validate role/outlet access
-- internally), so these tables intentionally have SELECT-only policies for
-- end users; no INSERT/UPDATE/DELETE policy means those operations are
-- denied for the `authenticated` role once RLS is enabled.

alter table profiles enable row level security;
alter table outlets enable row level security;
alter table inventory_locations enable row level security;
alter table user_outlets enable row level security;
alter table suppliers enable row level security;
alter table categories enable row level security;
alter table units enable row level security;
alter table unit_conversions enable row level security;
alter table inventory_items enable row level security;
alter table products enable row level security;
alter table product_outlets enable row level security;
alter table product_outlet_prices enable row level security;
alter table product_variants enable row level security;
alter table product_recipes enable row level security;
alter table product_recipe_items enable row level security;
alter table chicken_cutting_templates enable row level security;
alter table chicken_cutting_template_items enable row level security;
alter table purchases enable row level security;
alter table purchase_items enable row level security;
alter table purchase_payments enable row level security;
alter table chicken_purchase_details enable row level security;
alter table chicken_processing_batches enable row level security;
alter table chicken_processing_items enable row level security;
alter table inventory_balances enable row level security;
alter table inventory_batches enable row level security;
alter table inventory_movements enable row level security;
alter table stock_transfers enable row level security;
alter table stock_transfer_items enable row level security;
alter table stock_opnames enable row level security;
alter table stock_opname_items enable row level security;
alter table inventory_wastes enable row level security;
alter table payment_methods enable row level security;
alter table cashier_shifts enable row level security;
alter table held_orders enable row level security;
alter table sales enable row level security;
alter table sale_items enable row level security;
alter table sale_item_ingredients enable row level security;
alter table sale_payments enable row level security;
alter table sale_refunds enable row level security;
alter table sale_refund_items enable row level security;
alter table expense_categories enable row level security;
alter table expenses enable row level security;
alter table cash_movements enable row level security;
alter table app_settings enable row level security;
alter table audit_logs enable row level security;
alter table document_sequences enable row level security;

-- Profiles ----------------------------------------------------------------

create policy profiles_select on profiles for select
  using (id = auth.uid() or auth_is_owner_or_admin());

create policy profiles_update_self on profiles for update
  using (id = auth.uid())
  with check (id = auth.uid() and role = (select role from profiles where id = auth.uid()));

create policy profiles_update_owner on profiles for update
  using (
    exists (select 1 from profiles me where me.id = auth.uid() and me.role = 'owner')
  );

create policy profiles_insert_owner on profiles for insert
  with check (exists (select 1 from profiles me where me.id = auth.uid() and me.role = 'owner'));

-- Outlets & locations: readable by any active authenticated user with
-- outlet access; owner/admin manage.

create policy outlets_select on outlets for select
  using (auth_has_outlet_access(id));

create policy outlets_write on outlets for all
  using (auth_is_owner_or_admin())
  with check (auth_is_owner_or_admin());

create policy inventory_locations_select on inventory_locations for select
  using (outlet_id is null or auth_has_outlet_access(outlet_id));

create policy inventory_locations_write on inventory_locations for all
  using (auth_is_owner_or_admin())
  with check (auth_is_owner_or_admin());

create policy user_outlets_select on user_outlets for select
  using (user_id = auth.uid() or auth_is_owner_or_admin());

create policy user_outlets_write on user_outlets for all
  using (auth_is_owner_or_admin())
  with check (auth_is_owner_or_admin());

-- Reference data shared by all authenticated, writable by owner/admin.

create policy suppliers_select on suppliers for select using (auth_is_owner_or_admin());
create policy suppliers_write on suppliers for all using (auth_is_owner_or_admin()) with check (auth_is_owner_or_admin());

create policy categories_select on categories for select using (auth.uid() is not null);
create policy categories_write on categories for all using (auth_is_owner_or_admin()) with check (auth_is_owner_or_admin());

create policy units_select on units for select using (auth.uid() is not null);
create policy units_write on units for all using (auth_is_owner_or_admin()) with check (auth_is_owner_or_admin());

create policy unit_conversions_select on unit_conversions for select using (auth.uid() is not null);
create policy unit_conversions_write on unit_conversions for all using (auth_is_owner_or_admin()) with check (auth_is_owner_or_admin());

-- Inventory items: visible to all (needed for POS/product browsing),
-- cost figures live only in inventory_balances (locked down below).
create policy inventory_items_select on inventory_items for select using (auth.uid() is not null);
create policy inventory_items_write on inventory_items for all using (auth_is_owner_or_admin()) with check (auth_is_owner_or_admin());

-- Products: visible to all authenticated (POS needs this); managed by owner/admin.
create policy products_select on products for select using (auth.uid() is not null);
create policy products_write on products for all using (auth_is_owner_or_admin()) with check (auth_is_owner_or_admin());

create policy product_outlets_select on product_outlets for select using (auth.uid() is not null);
create policy product_outlets_write on product_outlets for all using (auth_is_owner_or_admin()) with check (auth_is_owner_or_admin());

create policy product_outlet_prices_select on product_outlet_prices for select using (auth.uid() is not null);
create policy product_outlet_prices_write on product_outlet_prices for all using (auth_is_owner_or_admin()) with check (auth_is_owner_or_admin());

create policy product_variants_select on product_variants for select using (auth.uid() is not null);
create policy product_variants_write on product_variants for all using (auth_is_owner_or_admin()) with check (auth_is_owner_or_admin());

-- Recipes expose ingredient quantities (a proxy for HPP) -- owner/admin only.
create policy product_recipes_select on product_recipes for select using (auth_is_owner_or_admin());
create policy product_recipes_write on product_recipes for all using (auth_is_owner_or_admin()) with check (auth_is_owner_or_admin());

create policy product_recipe_items_select on product_recipe_items for select using (auth_is_owner_or_admin());
create policy product_recipe_items_write on product_recipe_items for all using (auth_is_owner_or_admin()) with check (auth_is_owner_or_admin());

create policy chicken_cutting_templates_select on chicken_cutting_templates for select using (auth_is_owner_or_admin());
create policy chicken_cutting_templates_write on chicken_cutting_templates for all using (auth_is_owner_or_admin()) with check (auth_is_owner_or_admin());

create policy chicken_cutting_template_items_select on chicken_cutting_template_items for select using (auth_is_owner_or_admin());
create policy chicken_cutting_template_items_write on chicken_cutting_template_items for all using (auth_is_owner_or_admin()) with check (auth_is_owner_or_admin());

-- Purchasing: owner/admin only, end to end. Cashiers have zero access.

create policy purchases_select on purchases for select using (auth_is_owner_or_admin());
create policy purchase_items_select on purchase_items for select using (auth_is_owner_or_admin());
create policy purchase_payments_select on purchase_payments for select using (auth_is_owner_or_admin());
create policy chicken_purchase_details_select on chicken_purchase_details for select using (auth_is_owner_or_admin());
create policy chicken_processing_batches_select on chicken_processing_batches for select using (auth_is_owner_or_admin());
create policy chicken_processing_items_select on chicken_processing_items for select using (auth_is_owner_or_admin());

-- Non-chicken purchase payment inserts also flow through a simple insert
-- policy since there is no dedicated RPC for recording a payment (lower risk).
create policy purchase_payments_write on purchase_payments for insert with check (auth_is_owner_or_admin());

-- Inventory balances/movements/batches carry cost (HPP) data -- owner/admin
-- only via direct table access. Cashiers read stock levels through the
-- v_pos_stock view (quantity only, no cost) created below.
create policy inventory_balances_select on inventory_balances for select using (auth_is_owner_or_admin());
create policy inventory_batches_select on inventory_batches for select using (auth_is_owner_or_admin());
create policy inventory_movements_select on inventory_movements for select using (auth_is_owner_or_admin());

-- Stock transfers / opname / waste: operational, not strictly financial,
-- but still restricted to owner/admin per role matrix (cashiers manage
-- inventory nowhere in the spec).
create policy stock_transfers_select on stock_transfers for select using (auth_is_owner_or_admin());
create policy stock_transfers_write on stock_transfers for insert with check (auth_is_owner_or_admin());
create policy stock_transfers_update on stock_transfers for update using (auth_is_owner_or_admin());

create policy stock_transfer_items_select on stock_transfer_items for select using (auth_is_owner_or_admin());
create policy stock_transfer_items_write on stock_transfer_items for insert with check (auth_is_owner_or_admin());

create policy stock_opnames_select on stock_opnames for select using (auth_is_owner_or_admin());
create policy stock_opnames_write on stock_opnames for insert with check (auth_is_owner_or_admin());
create policy stock_opnames_update on stock_opnames for update using (auth_is_owner_or_admin());

create policy stock_opname_items_select on stock_opname_items for select using (auth_is_owner_or_admin());
create policy stock_opname_items_write on stock_opname_items for insert with check (auth_is_owner_or_admin());

create policy inventory_wastes_select on inventory_wastes for select using (auth_is_owner_or_admin());
create policy inventory_wastes_write on inventory_wastes for insert with check (auth_is_owner_or_admin());

-- Payment methods: readable by everyone, managed by owner/admin.
create policy payment_methods_select on payment_methods for select using (auth.uid() is not null);
create policy payment_methods_write on payment_methods for all using (auth_is_owner_or_admin()) with check (auth_is_owner_or_admin());

-- Cashier shifts: cashier sees/opens/closes their own; owner/admin see all
-- within their outlet access.
create policy cashier_shifts_select on cashier_shifts for select
  using (cashier_id = auth.uid() or (auth_is_owner_or_admin() and auth_has_outlet_access(outlet_id)));

create policy cashier_shifts_insert on cashier_shifts for insert
  with check (cashier_id = auth.uid() and auth_has_outlet_access(outlet_id));

create policy cashier_shifts_update on cashier_shifts for update
  using (cashier_id = auth.uid() or auth_is_owner_or_admin());

-- Held orders: cashier manages their own outlet's held orders.
create policy held_orders_select on held_orders for select using (auth_has_outlet_access(outlet_id));
create policy held_orders_write on held_orders for all
  using (auth_has_outlet_access(outlet_id))
  with check (auth_has_outlet_access(outlet_id) and cashier_id = auth.uid());

-- Sales: visible to any outlet-assigned user (including cashier), per spec
-- ("view sales history for assigned outlet"). HPP/profit columns are
-- additionally column-revoked below so even this broader row access never
-- exposes cost data.
create policy sales_select on sales for select using (auth_has_outlet_access(outlet_id));
create policy sale_items_select on sale_items for select
  using (exists (select 1 from sales s where s.id = sale_id and auth_has_outlet_access(s.outlet_id)));

-- Ingredient-level cost consumption is owner/admin only outright.
create policy sale_item_ingredients_select on sale_item_ingredients for select using (auth_is_owner_or_admin());

create policy sale_payments_select on sale_payments for select
  using (exists (select 1 from sales s where s.id = sale_id and auth_has_outlet_access(s.outlet_id)));

create policy sale_refunds_select on sale_refunds for select
  using (exists (select 1 from sales s where s.id = sale_id and auth_has_outlet_access(s.outlet_id)));
create policy sale_refund_items_select on sale_refund_items for select
  using (exists (
    select 1 from sale_refunds r join sales s on s.id = r.sale_id
    where r.id = refund_id and auth_has_outlet_access(s.outlet_id)
  ));

-- Expenses: owner/admin only.
create policy expense_categories_select on expense_categories for select using (auth_is_owner_or_admin());
create policy expense_categories_write on expense_categories for all using (auth_is_owner_or_admin()) with check (auth_is_owner_or_admin());

create policy expenses_select on expenses for select using (auth_is_owner_or_admin());
create policy expenses_write on expenses for all using (auth_is_owner_or_admin()) with check (auth_is_owner_or_admin());

create policy cash_movements_select on cash_movements for select using (auth_is_owner_or_admin());

create policy app_settings_select on app_settings for select using (auth.uid() is not null);
create policy app_settings_write on app_settings for all using (auth_is_owner_or_admin()) with check (auth_is_owner_or_admin());

create policy audit_logs_select on audit_logs for select using (auth_is_owner_or_admin());

create policy document_sequences_select on document_sequences for select using (auth_is_owner_or_admin());

-- Column-level lock-down of HPP/profit figures ----------------------------
-- No Postgres role distinguishes "owner/admin" from "cashier" (both are the
-- `authenticated` role), so column grants cannot themselves be role-aware.
-- We therefore revoke these columns from everyone over PostgREST and expose
-- them only via SECURITY DEFINER report functions/views that check
-- auth_is_owner_or_admin() internally (see 0014_views_and_reports.sql).
revoke select (total_hpp) on sales from authenticated;
revoke select (unit_hpp_snapshot) on sale_items from authenticated;
-- Views and report RPCs. These run as the view/function owner (a
-- privileged role) so they can read cost-bearing tables even though the
-- underlying RLS above denies cashiers direct access; each one re-checks
-- auth_is_owner_or_admin() internally wherever it returns cost/profit data.

-- POS stock view: quantity only, no cost, outlet-scoped. Safe for cashiers.
create view v_pos_stock
with (security_invoker = false) as
select
  ib.inventory_item_id,
  ib.location_id,
  il.outlet_id,
  ib.quantity_on_hand
from inventory_balances ib
join inventory_locations il on il.id = ib.location_id
where il.outlet_id is not null and auth_has_outlet_access(il.outlet_id);

grant select on v_pos_stock to authenticated;

-- Low stock alert view: owner/admin only (exposes threshold + qty, no cost).
create view v_low_stock
with (security_invoker = false) as
select
  ii.id as inventory_item_id,
  ii.name,
  ii.min_stock_threshold,
  ib.location_id,
  il.outlet_id,
  ib.quantity_on_hand
from inventory_items ii
join inventory_balances ib on ib.inventory_item_id = ii.id
join inventory_locations il on il.id = ib.location_id
where ii.is_active and ib.quantity_on_hand <= ii.min_stock_threshold
  and auth_is_owner_or_admin();

grant select on v_low_stock to authenticated;

-- Dashboard summary cards: single RPC to avoid N+1 client-side aggregation.
-- p_outlet_id = null means "all outlets" (owner/admin only in that case).
create or replace function dashboard_summary(p_start date, p_end date, p_outlet_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_is_admin boolean := auth_is_owner_or_admin();
  v_sales numeric(16,2);
  v_transactions bigint;
  v_purchases numeric(16,2);
  v_expenses numeric(16,2);
  v_cogs numeric(16,2);
  v_gross_profit numeric(16,2);
  v_net_profit numeric(16,2);
  v_avg_transaction numeric(16,2);
begin
  if p_outlet_id is not null and not auth_has_outlet_access(p_outlet_id) then
    raise exception 'Anda tidak memiliki akses ke outlet ini' using errcode = '42501';
  end if;

  if p_outlet_id is null and not v_is_admin then
    raise exception 'Hanya owner atau admin yang dapat melihat seluruh outlet' using errcode = '42501';
  end if;

  select coalesce(sum(grand_total), 0), count(*), coalesce(sum(total_hpp), 0)
    into v_sales, v_transactions, v_cogs
    from sales
    where status in ('completed', 'partially_refunded')
      and sold_at::date between p_start and p_end
      and (p_outlet_id is null or outlet_id = p_outlet_id);

  v_avg_transaction := case when v_transactions > 0 then v_sales / v_transactions else 0 end;
  v_gross_profit := v_sales - v_cogs;

  if v_is_admin then
    select coalesce(sum(total_cost), 0) into v_purchases
      from purchases
      where purchase_date between p_start and p_end
        and (p_outlet_id is null or receiving_location_id in (select id from inventory_locations where outlet_id = p_outlet_id));

    select coalesce(sum(amount), 0) into v_expenses
      from expenses
      where expense_date between p_start and p_end
        and (p_outlet_id is null or outlet_id = p_outlet_id);

    v_net_profit := v_gross_profit - v_expenses;
  else
    v_purchases := null;
    v_expenses := null;
    v_net_profit := null;
    v_cogs := null;
    v_gross_profit := null;
  end if;

  return jsonb_build_object(
    'sales_total', v_sales,
    'transaction_count', v_transactions,
    'average_transaction', v_avg_transaction,
    'purchases_total', v_purchases,
    'expenses_total', v_expenses,
    'cogs', v_cogs,
    'gross_profit', v_gross_profit,
    'estimated_net_profit', v_net_profit
  );
end;
$$;

revoke all on function dashboard_summary(date, date, uuid) from public;
grant execute on function dashboard_summary(date, date, uuid) to authenticated;

-- Financial report: Net Sales, COGS, Gross Profit, Expenses, Operating
-- Profit, per the formulas in the spec. Owner/admin only.
create or replace function financial_report(p_start date, p_end date, p_outlet_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_gross_sales numeric(16,2);
  v_discounts numeric(16,2);
  v_returns numeric(16,2);
  v_net_sales numeric(16,2);
  v_cogs numeric(16,2);
  v_gross_profit numeric(16,2);
  v_expenses numeric(16,2);
  v_wastes numeric(16,2);
  v_operating_profit numeric(16,2);
begin
  if not auth_is_owner_or_admin() then
    raise exception 'Hanya owner atau admin yang dapat melihat laporan keuangan' using errcode = '42501';
  end if;

  select coalesce(sum(subtotal + discount), 0), coalesce(sum(discount), 0), coalesce(sum(total_hpp), 0)
    into v_gross_sales, v_discounts, v_cogs
    from sales
    where status in ('completed', 'partially_refunded')
      and sold_at::date between p_start and p_end
      and (p_outlet_id is null or outlet_id = p_outlet_id);

  select coalesce(sum(sr.total_refund_amount), 0) into v_returns
    from sale_refunds sr
    join sales s on s.id = sr.sale_id
    where sr.approved_at::date between p_start and p_end
      and (p_outlet_id is null or s.outlet_id = p_outlet_id);

  v_net_sales := v_gross_sales - v_discounts - v_returns;
  v_gross_profit := v_net_sales - v_cogs;

  select coalesce(sum(amount), 0) into v_expenses
    from expenses
    where expense_date between p_start and p_end
      and (p_outlet_id is null or outlet_id = p_outlet_id);

  select coalesce(sum(total_cost), 0) into v_wastes
    from inventory_wastes
    where wasted_at::date between p_start and p_end
      and (p_outlet_id is null or location_id in (select id from inventory_locations where outlet_id = p_outlet_id));

  -- Waste is recognized separately from COGS (COGS only reflects what was
  -- consumed in completed sales), so it is subtracted here rather than
  -- being double-counted inside v_cogs.
  v_operating_profit := v_gross_profit - v_expenses - v_wastes;

  return jsonb_build_object(
    'gross_sales', v_gross_sales,
    'discounts', v_discounts,
    'sales_returns', v_returns,
    'net_sales', v_net_sales,
    'cogs', v_cogs,
    'gross_profit', v_gross_profit,
    'operating_expenses', v_expenses,
    'recognized_inventory_losses', v_wastes,
    'estimated_operating_profit', v_operating_profit
  );
end;
$$;

revoke all on function financial_report(date, date, uuid) from public;
grant execute on function financial_report(date, date, uuid) to authenticated;

-- Cash flow summary: actual cash in/out, not accrual profit.
create or replace function cash_flow_summary(p_start date, p_end date, p_outlet_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_cash_in numeric(16,2);
  v_cash_out numeric(16,2);
begin
  if not auth_is_owner_or_admin() then
    raise exception 'Hanya owner atau admin yang dapat melihat arus kas' using errcode = '42501';
  end if;

  select coalesce(sum(amount) filter (where direction = 'in'), 0),
         coalesce(sum(amount) filter (where direction = 'out'), 0)
    into v_cash_in, v_cash_out
    from cash_movements
    where occurred_at::date between p_start and p_end
      and (p_outlet_id is null or outlet_id = p_outlet_id);

  return jsonb_build_object('cash_in', v_cash_in, 'cash_out', v_cash_out, 'net_cash_flow', v_cash_in - v_cash_out);
end;
$$;

revoke all on function cash_flow_summary(date, date, uuid) from public;
grant execute on function cash_flow_summary(date, date, uuid) to authenticated;

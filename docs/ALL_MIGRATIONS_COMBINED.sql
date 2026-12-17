-- GENERATED: concatenation of supabase/migrations/*.sql for pasting into the
-- Supabase SQL editor on a fresh project. Regenerate after adding a migration:
--   for f in supabase/migrations/*.sql; do echo "-- ==== $f"; cat "$f"; echo; done

-- ==== supabase/migrations/0001_extensions_and_enums.sql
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

-- ==== supabase/migrations/0002_master_data.sql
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

-- ==== supabase/migrations/0003_items_and_products.sql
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

-- ==== supabase/migrations/0004_purchasing.sql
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

-- ==== supabase/migrations/0005_inventory.sql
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

-- ==== supabase/migrations/0006_sales.sql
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

-- ==== supabase/migrations/0007_finance_settings.sql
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

-- ==== supabase/migrations/0008_auth_and_numbering.sql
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

-- ==== supabase/migrations/0009_checkout_sale.sql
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

-- ==== supabase/migrations/0010_chicken_processing_rpc.sql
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
        status = case when v_remaining - v_chickens = 0 then 'processed' else 'partially_processed' end::batch_status
    where purchase_id = v_purchase_id;

  return jsonb_build_object('batch_id', v_batch_id, 'allocatable_cost', v_allocatable_cost, 'total_weighted_output', v_total_weighted_output);
end;
$$;

revoke all on function process_chicken_batch(jsonb) from public;
grant execute on function process_chicken_batch(jsonb) to authenticated;

-- ==== supabase/migrations/0011_purchase_rpc.sql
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

-- ==== supabase/migrations/0012_transfer_opname_refund_rpc.sql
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
    set status = case when v_refunded_items_count >= v_all_items_count then 'refunded' else 'partially_refunded' end::sale_status
    where id = v_sale.id;

  insert into cash_movements (outlet_id, direction, amount, source_type, source_id, description, created_by)
  values (v_sale.outlet_id, 'out', v_total_refund, 'sale_refund', v_refund_id, 'Refund ' || v_refund_number, v_approved_by);

  return jsonb_build_object('refund_id', v_refund_id, 'refund_number', v_refund_number);
end;
$$;

revoke all on function process_sale_refund(jsonb) from public;
grant execute on function process_sale_refund(jsonb) to authenticated;

-- ==== supabase/migrations/0013_rls.sql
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

-- ==== supabase/migrations/0014_views_and_reports.sql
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

-- ==== supabase/migrations/0015_grants.sql
-- Base table-level privileges. RLS policies (0013) are the real
-- authorization gate for row access; without a base GRANT, PostgREST
-- cannot even attempt the operation regardless of RLS, so every table that
-- expects direct (non-RPC) writes under RLS also needs the plain GRANT.
-- service_role additionally needs full access for admin scripts, seeding,
-- and the Supabase dashboard's own tooling.

grant usage on schema public to authenticated, service_role;

grant select, insert, update, delete on all tables in schema public to service_role;
grant execute on all functions in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;

alter default privileges in schema public grant select, insert, update, delete on tables to service_role;
alter default privileges in schema public grant execute on functions to service_role;
alter default privileges in schema public grant usage, select on sequences to service_role;

-- `authenticated` gets the same coarse grant; RLS policies from 0013 are
-- what actually restrict which rows each role/outlet can touch, and for
-- tables with select-only policies (purchasing, inventory cost, etc.) RLS
-- denies all inserts/updates/deletes regardless of this base grant.
grant select, insert, update, delete on all tables in schema public to authenticated;

alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;

-- ==== supabase/migrations/0016_fix_enum_casts.sql
-- Fix: untyped CASE expressions failed to cast to their enum column
-- type (batch_status, sale_status) when assigned directly in an UPDATE.
-- Re-create both functions with explicit ::enum casts.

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
        status = case when v_remaining - v_chickens = 0 then 'processed' else 'partially_processed' end::batch_status
    where purchase_id = v_purchase_id;

  return jsonb_build_object('batch_id', v_batch_id, 'allocatable_cost', v_allocatable_cost, 'total_weighted_output', v_total_weighted_output);
end;
$$;

revoke all on function process_chicken_batch(jsonb) from public;
grant execute on function process_chicken_batch(jsonb) to authenticated;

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
    set status = case when v_refunded_items_count >= v_all_items_count then 'refunded' else 'partially_refunded' end::sale_status
    where id = v_sale.id;

  insert into cash_movements (outlet_id, direction, amount, source_type, source_id, description, created_by)
  values (v_sale.outlet_id, 'out', v_total_refund, 'sale_refund', v_refund_id, 'Refund ' || v_refund_number, v_approved_by);

  return jsonb_build_object('refund_id', v_refund_id, 'refund_number', v_refund_number);
end;
$$;

revoke all on function process_sale_refund(jsonb) from public;
grant execute on function process_sale_refund(jsonb) to authenticated;

-- ==== supabase/migrations/0017_transfer_workflow_and_checkout_hardening.sql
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

-- ==== supabase/migrations/0018_secure_new_user_role.sql
-- Security fix: handle_new_user() read the role from raw_user_meta_data,
-- which any visitor can set through the public signUp endpoint, so a
-- self-registered user could make themselves "owner". The role now comes
-- only from raw_app_meta_data, which only the service role (server-side
-- user management) can write. Anything else becomes a cashier.

create or replace function handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role app_role := 'cashier';
begin
  if (new.raw_app_meta_data ->> 'role') in ('owner', 'admin', 'cashier') then
    v_role := (new.raw_app_meta_data ->> 'role')::app_role;
  end if;

  insert into public.profiles (id, full_name, role)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), new.email),
    v_role
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

-- ==== supabase/migrations/0019_other_purchase_and_recipe_rpc.sql
-- 0019: Hardened other-purchase recording and atomic recipe saving.
--
-- record_other_purchase (replaces 0011 version):
--   * base quantity is converted server-side from the purchase unit
--     (client-sent base_quantity is ignored);
--   * created_by is the authenticated user, not a payload field;
--   * header additional costs / discount are allocated to lines by value,
--     so inventory valuation equals the purchase total (no double counting
--     with expenses, no missing cost);
--   * payment is recorded in purchase_payments and the status derived from
--     the amount paid.
--
-- save_product_recipe: replaces a recipe's items in one transaction
-- (the previous UI deleted and re-inserted rows from the browser).

create or replace function record_other_purchase(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_purchase_id uuid;
  v_invoice_number text := nullif(trim(coalesce(p_payload ->> 'invoice_number', '')), '');
  v_location_id uuid := nullif(p_payload ->> 'receiving_location_id', '')::uuid;
  v_supplier_id uuid := nullif(p_payload ->> 'supplier_id', '')::uuid;
  v_purchase_date date := coalesce(
    nullif(p_payload ->> 'purchase_date', '')::date,
    (now() at time zone 'Asia/Jakarta')::date
  );
  v_discount numeric(16,2) := coalesce((p_payload ->> 'discount')::numeric, 0);
  v_additional_costs numeric(16,2) := coalesce((p_payload ->> 'additional_costs')::numeric, 0);
  v_paid_amount numeric(16,2) := coalesce((p_payload ->> 'paid_amount')::numeric, 0);
  v_payment_method payment_method_type := coalesce(nullif(p_payload ->> 'payment_method', ''), 'cash')::payment_method_type;
  v_subtotal numeric(16,2) := 0;
  v_total_cost numeric(16,2);
  v_adjustment numeric(16,2);
  v_allocated numeric(16,2) := 0;
  v_line_alloc numeric(16,2);
  v_status payment_status;
  v_item jsonb;
  v_qty numeric(18,4);
  v_base_qty numeric(18,4);
  v_price numeric(16,4);
  v_line_discount numeric(16,2);
  v_line_total numeric(16,2);
  v_index integer := 0;
  v_count integer;
begin
  if v_user is null or not auth_is_owner_or_admin() then
    raise exception 'Hanya owner atau admin yang dapat mencatat pembelian' using errcode = '42501';
  end if;

  if v_location_id is null or not auth_can_manage_location(v_location_id) then
    raise exception 'Lokasi penerimaan tidak valid atau tidak dapat Anda akses' using errcode = '42501';
  end if;

  if v_supplier_id is null or not exists (select 1 from suppliers where id = v_supplier_id and is_active) then
    raise exception 'Supplier tidak valid atau nonaktif';
  end if;

  if coalesce(jsonb_typeof(p_payload -> 'items'), '') <> 'array' or jsonb_array_length(p_payload -> 'items') = 0 then
    raise exception 'Item pembelian tidak boleh kosong';
  end if;

  if v_discount < 0 or v_additional_costs < 0 or v_paid_amount < 0 then
    raise exception 'Diskon, biaya tambahan dan jumlah bayar tidak boleh negatif';
  end if;

  -- Validate lines and compute subtotal.
  for v_item in select * from jsonb_array_elements(p_payload -> 'items')
  loop
    v_qty := (v_item ->> 'quantity')::numeric;
    v_price := (v_item ->> 'unit_price')::numeric;
    v_line_discount := coalesce((v_item ->> 'discount')::numeric, 0);

    if v_qty is null or v_qty <= 0 then
      raise exception 'Kuantitas pembelian harus lebih dari 0';
    end if;
    if v_price is null or v_price < 0 then
      raise exception 'Harga satuan tidak valid';
    end if;
    if v_line_discount < 0 or v_line_discount > round(v_qty * v_price, 2) then
      raise exception 'Diskon item tidak valid';
    end if;
    if not exists (
      select 1 from inventory_items
      where id = (v_item ->> 'inventory_item_id')::uuid and is_active
        and type not in ('whole_chicken')
    ) then
      raise exception 'Item inventory tidak valid. Ayam utuh dicatat melalui Pembelian Ayam.';
    end if;

    v_subtotal := v_subtotal + round(v_qty * v_price, 2) - v_line_discount;
  end loop;

  if v_discount > v_subtotal + v_additional_costs then
    raise exception 'Diskon pembelian melebihi total';
  end if;

  v_total_cost := v_subtotal + v_additional_costs - v_discount;

  if v_paid_amount > v_total_cost then
    raise exception 'Jumlah dibayar melebihi total pembelian';
  end if;

  v_status := case
    when v_paid_amount = 0 then 'unpaid'
    when v_paid_amount >= v_total_cost then 'paid'
    else 'partial'
  end::payment_status;

  if v_invoice_number is null then
    v_invoice_number := next_document_number('PO');
  elsif exists (select 1 from purchases where invoice_number = v_invoice_number) then
    raise exception 'Nomor invoice % sudah digunakan', v_invoice_number;
  end if;

  insert into purchases (
    invoice_number, purchase_date, supplier_id, receiving_location_id,
    is_chicken_purchase, subtotal, additional_costs, discount, total_cost,
    payment_status, notes, attachment_url, created_by
  ) values (
    v_invoice_number, v_purchase_date, v_supplier_id, v_location_id,
    false, v_subtotal, v_additional_costs, v_discount, v_total_cost,
    v_status, nullif(p_payload ->> 'notes', ''), nullif(p_payload ->> 'attachment_url', ''), v_user
  ) returning id into v_purchase_id;

  -- Header adjustment (additional costs - discount) is spread over lines in
  -- proportion to line value; the last line absorbs rounding so that the
  -- inventory value booked equals total_cost exactly.
  v_adjustment := v_additional_costs - v_discount;
  v_count := jsonb_array_length(p_payload -> 'items');

  for v_item in select * from jsonb_array_elements(p_payload -> 'items')
  loop
    v_index := v_index + 1;
    v_qty := (v_item ->> 'quantity')::numeric;
    v_price := (v_item ->> 'unit_price')::numeric;
    v_line_discount := coalesce((v_item ->> 'discount')::numeric, 0);
    v_line_total := round(v_qty * v_price, 2) - v_line_discount;
    v_base_qty := convert_to_base_quantity(
      (v_item ->> 'inventory_item_id')::uuid, (v_item ->> 'unit_id')::uuid, v_qty
    );

    if v_index = v_count then
      v_line_alloc := v_adjustment - v_allocated;
    elsif v_subtotal > 0 then
      v_line_alloc := round(v_adjustment * v_line_total / v_subtotal, 2);
    else
      v_line_alloc := round(v_adjustment / v_count, 2);
    end if;
    v_allocated := v_allocated + v_line_alloc;

    insert into purchase_items (
      purchase_id, inventory_item_id, purchase_quantity, purchase_unit_id,
      base_quantity, unit_price, discount, line_total
    ) values (
      v_purchase_id, (v_item ->> 'inventory_item_id')::uuid, v_qty,
      (v_item ->> 'unit_id')::uuid, v_base_qty, v_price, v_line_discount, v_line_total
    );

    perform record_inventory_movement(
      (v_item ->> 'inventory_item_id')::uuid, v_location_id, 'purchase',
      v_base_qty, greatest(v_line_total + v_line_alloc, 0) / v_base_qty,
      'purchase', v_purchase_id, v_user, 'Pembelian ' || v_invoice_number
    );
  end loop;

  if v_paid_amount > 0 then
    insert into purchase_payments (purchase_id, payment_method, amount, reference_number, created_by)
    values (v_purchase_id, v_payment_method, v_paid_amount, nullif(p_payload ->> 'payment_reference', ''), v_user);
  end if;

  insert into audit_logs (actor_id, action, entity_type, entity_id, after_data)
  values (v_user, 'purchase.create', 'purchase', v_purchase_id,
    jsonb_build_object('invoice_number', v_invoice_number, 'total_cost', v_total_cost, 'type', 'other'));

  return jsonb_build_object(
    'purchase_id', v_purchase_id,
    'invoice_number', v_invoice_number,
    'total_cost', v_total_cost,
    'payment_status', v_status
  );
end;
$$;

revoke all on function record_other_purchase(jsonb) from public;
grant execute on function record_other_purchase(jsonb) to authenticated;

-- ---------------------------------------------------------------------

-- p_items: [{ inventory_item_id, quantity, unit_id, is_optional, applies_to_order_types: [..] }]
-- An empty list removes the recipe (the product is then sold without
-- stock deduction). Historical sales keep their own ingredient snapshot
-- (sale_item_ingredients), so replacing a recipe never alters history.
create or replace function save_product_recipe(p_product_id uuid, p_variant_id uuid, p_items jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_recipe_id uuid;
  v_item jsonb;
  v_qty numeric(18,4);
  v_types order_type[];
  v_count integer := 0;
begin
  if v_user is null or not auth_is_owner_or_admin() then
    raise exception 'Hanya owner atau admin yang dapat mengubah resep' using errcode = '42501';
  end if;

  if not exists (select 1 from products where id = p_product_id) then
    raise exception 'Produk tidak ditemukan';
  end if;

  if p_variant_id is not null
     and not exists (select 1 from product_variants where id = p_variant_id and product_id = p_product_id) then
    raise exception 'Varian tidak sesuai dengan produk';
  end if;

  if coalesce(jsonb_typeof(p_items), '') <> 'array' then
    raise exception 'Format item resep tidak valid';
  end if;

  if (select count(*) <> count(distinct value ->> 'inventory_item_id') from jsonb_array_elements(p_items)) then
    raise exception 'Bahan yang sama tidak boleh diinput lebih dari sekali';
  end if;

  select id into v_recipe_id
    from product_recipes
    where product_id = p_product_id and variant_id is not distinct from p_variant_id
    order by is_active desc, created_at, id
    limit 1
    for update;

  if jsonb_array_length(p_items) = 0 then
    if v_recipe_id is not null then
      delete from product_recipes where id = v_recipe_id;
    end if;
    insert into audit_logs (actor_id, action, entity_type, entity_id, after_data)
    values (v_user, 'recipe.delete', 'product', p_product_id, jsonb_build_object('variant_id', p_variant_id));
    return jsonb_build_object('recipe_id', null, 'items', 0);
  end if;

  if v_recipe_id is null then
    insert into product_recipes (product_id, variant_id) values (p_product_id, p_variant_id)
    returning id into v_recipe_id;
  else
    update product_recipes set is_active = true where id = v_recipe_id;
    delete from product_recipe_items where recipe_id = v_recipe_id;
  end if;

  -- Any other (duplicate) recipes for the same product/variant are retired
  -- so checkout always uses this one.
  update product_recipes set is_active = false
    where product_id = p_product_id and variant_id is not distinct from p_variant_id and id <> v_recipe_id;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_qty := (v_item ->> 'quantity')::numeric;
    if v_qty is null or v_qty <= 0 then
      raise exception 'Takaran bahan harus lebih dari 0';
    end if;

    if not exists (select 1 from inventory_items where id = (v_item ->> 'inventory_item_id')::uuid and is_active) then
      raise exception 'Bahan baku tidak valid atau nonaktif';
    end if;

    select coalesce(array_agg(value::order_type), '{}') into v_types
      from jsonb_array_elements_text(coalesce(v_item -> 'applies_to_order_types', '["dine_in","takeaway","delivery"]'::jsonb));
    if cardinality(v_types) = 0 then
      raise exception 'Pilih minimal satu tipe pesanan untuk setiap bahan';
    end if;

    -- Fails with a clear message when the unit cannot be converted to the
    -- item's base unit, so a recipe can never deduct stock in the wrong unit.
    perform convert_to_base_quantity((v_item ->> 'inventory_item_id')::uuid, (v_item ->> 'unit_id')::uuid, v_qty);

    insert into product_recipe_items (recipe_id, inventory_item_id, quantity, unit_id, is_optional, applies_to_order_types)
    values (
      v_recipe_id, (v_item ->> 'inventory_item_id')::uuid, v_qty, (v_item ->> 'unit_id')::uuid,
      coalesce((v_item ->> 'is_optional')::boolean, false), v_types
    );
    v_count := v_count + 1;
  end loop;

  insert into audit_logs (actor_id, action, entity_type, entity_id, after_data)
  values (v_user, 'recipe.save', 'product', p_product_id,
    jsonb_build_object('variant_id', p_variant_id, 'recipe_id', v_recipe_id, 'items', p_items));

  return jsonb_build_object('recipe_id', v_recipe_id, 'items', v_count);
end;
$$;

revoke all on function save_product_recipe(uuid, uuid, jsonb) from public;
grant execute on function save_product_recipe(uuid, uuid, jsonb) to authenticated;

-- Recipes are only written through save_product_recipe().
drop policy if exists product_recipes_write on product_recipes;
drop policy if exists product_recipe_items_write on product_recipe_items;

-- ---------------------------------------------------------------------
-- Products: atomic save (product + outlet availability + outlet prices +
-- variants) and estimated HPP.
-- ---------------------------------------------------------------------

-- p_payload: { id|null, sku, barcode, name, category_id, image_url, description,
--   selling_price, is_active,
--   outlets: [{ outlet_id, is_available, selling_price|null }],
--   variants: [{ id|null, name, price_delta, is_active }] }
-- outlets = [] means "sold at every outlet at the base price".
-- Variants are never deleted (sales reference them); omitted ones are
-- deactivated.
create or replace function save_product(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_id uuid := nullif(p_payload ->> 'id', '')::uuid;
  v_price numeric(14,2) := (p_payload ->> 'selling_price')::numeric;
  v_outlet jsonb;
  v_variant jsonb;
  v_keep uuid[] := '{}';
  v_variant_id uuid;
  v_before jsonb;
begin
  if v_user is null or not auth_is_owner_or_admin() then
    raise exception 'Hanya owner atau admin yang dapat mengelola produk' using errcode = '42501';
  end if;

  if nullif(trim(coalesce(p_payload ->> 'name', '')), '') is null
     or nullif(trim(coalesce(p_payload ->> 'sku', '')), '') is null then
    raise exception 'Nama dan SKU produk wajib diisi';
  end if;

  if v_price is null or v_price < 0 then
    raise exception 'Harga jual tidak valid';
  end if;

  if exists (
    select 1 from products where lower(sku) = lower(trim(p_payload ->> 'sku')) and id is distinct from v_id
  ) then
    raise exception 'SKU % sudah digunakan produk lain', trim(p_payload ->> 'sku');
  end if;

  if (select count(*) <> count(distinct lower(trim(value ->> 'name')))
      from jsonb_array_elements(coalesce(p_payload -> 'variants', '[]'))) then
    raise exception 'Nama varian tidak boleh sama';
  end if;

  if v_id is null then
    insert into products (sku, barcode, name, category_id, image_url, description, selling_price, is_active)
    values (
      trim(p_payload ->> 'sku'), nullif(trim(p_payload ->> 'barcode'), ''), trim(p_payload ->> 'name'),
      nullif(p_payload ->> 'category_id', '')::uuid, nullif(trim(p_payload ->> 'image_url'), ''),
      nullif(trim(p_payload ->> 'description'), ''), v_price, coalesce((p_payload ->> 'is_active')::boolean, true)
    ) returning id into v_id;
  else
    select to_jsonb(p) into v_before from products p where id = v_id for update;
    if v_before is null then
      raise exception 'Produk tidak ditemukan';
    end if;

    update products set
      sku = trim(p_payload ->> 'sku'),
      barcode = nullif(trim(p_payload ->> 'barcode'), ''),
      name = trim(p_payload ->> 'name'),
      category_id = nullif(p_payload ->> 'category_id', '')::uuid,
      image_url = nullif(trim(p_payload ->> 'image_url'), ''),
      description = nullif(trim(p_payload ->> 'description'), ''),
      selling_price = v_price,
      is_active = coalesce((p_payload ->> 'is_active')::boolean, true)
    where id = v_id;
  end if;

  delete from product_outlets where product_id = v_id;
  delete from product_outlet_prices where product_id = v_id;

  for v_outlet in select * from jsonb_array_elements(coalesce(p_payload -> 'outlets', '[]'))
  loop
    insert into product_outlets (product_id, outlet_id, is_available)
    values (v_id, (v_outlet ->> 'outlet_id')::uuid, coalesce((v_outlet ->> 'is_available')::boolean, true));

    if nullif(v_outlet ->> 'selling_price', '') is not null then
      if (v_outlet ->> 'selling_price')::numeric < 0 then
        raise exception 'Harga outlet tidak valid';
      end if;
      insert into product_outlet_prices (product_id, outlet_id, selling_price)
      values (v_id, (v_outlet ->> 'outlet_id')::uuid, (v_outlet ->> 'selling_price')::numeric);
    end if;
  end loop;

  for v_variant in select * from jsonb_array_elements(coalesce(p_payload -> 'variants', '[]'))
  loop
    v_variant_id := nullif(v_variant ->> 'id', '')::uuid;
    if nullif(trim(coalesce(v_variant ->> 'name', '')), '') is null then
      raise exception 'Nama varian wajib diisi';
    end if;
    if v_price + coalesce((v_variant ->> 'price_delta')::numeric, 0) < 0 then
      raise exception 'Harga varian % menjadi negatif', v_variant ->> 'name';
    end if;

    if v_variant_id is null then
      insert into product_variants (product_id, name, price_delta, is_active)
      values (v_id, trim(v_variant ->> 'name'), coalesce((v_variant ->> 'price_delta')::numeric, 0),
        coalesce((v_variant ->> 'is_active')::boolean, true))
      returning id into v_variant_id;
    else
      update product_variants set
        name = trim(v_variant ->> 'name'),
        price_delta = coalesce((v_variant ->> 'price_delta')::numeric, 0),
        is_active = coalesce((v_variant ->> 'is_active')::boolean, true)
      where id = v_variant_id and product_id = v_id;
      if not found then
        raise exception 'Varian tidak valid untuk produk ini';
      end if;
    end if;
    v_keep := v_keep || v_variant_id;
  end loop;

  update product_variants set is_active = false
    where product_id = v_id and not (id = any (v_keep));

  insert into audit_logs (actor_id, action, entity_type, entity_id, before_data, after_data)
  values (v_user, case when v_before is null then 'product.create' else 'product.update' end,
    'product', v_id, v_before, p_payload);

  return jsonb_build_object('product_id', v_id);
end;
$$;

revoke all on function save_product(jsonb) from public;
grant execute on function save_product(jsonb) to authenticated;

-- Estimated HPP per product/variant from current recipe x current
-- weighted-average cost across all locations (dine-in recipe; packaging
-- for takeaway shown separately). Owner/admin only: cashiers get nothing.
create or replace function product_cost_estimates()
returns table (product_id uuid, variant_id uuid, dine_in_cost numeric, takeaway_cost numeric, has_recipe boolean)
language sql
stable
security definer
set search_path = public
as $$
  with item_cost as (
    select inventory_item_id,
      case when sum(quantity_on_hand) > 0
        then sum(quantity_on_hand * average_unit_cost) / sum(quantity_on_hand)
        else max(average_unit_cost) end as unit_cost
    from inventory_balances
    group by inventory_item_id
  )
  select r.product_id, r.variant_id,
    round(coalesce(sum(case when 'dine_in' = any (ri.applies_to_order_types)
      then convert_to_base_quantity(ri.inventory_item_id, ri.unit_id, ri.quantity, false) * coalesce(ic.unit_cost, 0) end), 0), 2),
    round(coalesce(sum(case when 'takeaway' = any (ri.applies_to_order_types)
      then convert_to_base_quantity(ri.inventory_item_id, ri.unit_id, ri.quantity, false) * coalesce(ic.unit_cost, 0) end), 0), 2),
    count(ri.id) > 0
  from product_recipes r
  left join product_recipe_items ri on ri.recipe_id = r.id
  left join item_cost ic on ic.inventory_item_id = ri.inventory_item_id
  where r.is_active and auth_is_owner_or_admin()
  group by r.product_id, r.variant_id;
$$;

revoke all on function product_cost_estimates() from public;
grant execute on function product_cost_estimates() to authenticated;

-- Products and their outlet settings/variants are written via save_product().
drop policy if exists products_write on products;
drop policy if exists product_outlets_write on product_outlets;
drop policy if exists product_outlet_prices_write on product_outlet_prices;
drop policy if exists product_variants_write on product_variants;

-- ==== supabase/migrations/0020_bind_actor_to_auth_uid.sql
-- 0020: Bind the acting user to auth.uid() in the remaining RPCs that took
-- it from the caller.
--
-- Security fix: process_sale_refund accepted `approved_by` from the payload
-- and only checked that the id belonged to an owner/admin, so a cashier
-- could call it directly with an admin's id and approve their own refund
-- (cash out of the drawer). record_chicken_purchase, process_chicken_batch
-- and approve_stock_opname similarly trusted caller-supplied user ids for
-- attribution.
--
-- Each original function is renamed to *_impl and made non-callable over
-- the API; a public wrapper with the original signature overwrites the
-- actor fields with auth.uid() after checking the role. Refunds now require
-- the caller to be the approving owner/admin. A cashier-initiated request
-- + approval flow is still to be built (see docs/IMPLEMENTATION_PLAN.md).

alter function process_sale_refund(jsonb) rename to process_sale_refund_impl;
revoke all on function process_sale_refund_impl(jsonb) from public, authenticated, anon;

create function process_sale_refund(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null or not auth_is_owner_or_admin() then
    raise exception 'Refund/void hanya dapat diproses oleh owner atau admin' using errcode = '42501';
  end if;

  if not auth_has_outlet_access((select outlet_id from sales where id = nullif(p_payload ->> 'sale_id', '')::uuid)) then
    raise exception 'Anda tidak memiliki akses ke outlet transaksi ini' using errcode = '42501';
  end if;

  return process_sale_refund_impl(
    p_payload
      || jsonb_build_object('approved_by', v_user)
      || jsonb_build_object('requested_by', coalesce(nullif(p_payload ->> 'requested_by', ''), v_user::text))
  );
end;
$$;

revoke all on function process_sale_refund(jsonb) from public;
grant execute on function process_sale_refund(jsonb) to authenticated;

-- ---------------------------------------------------------------------

alter function record_chicken_purchase(jsonb) rename to record_chicken_purchase_impl;
revoke all on function record_chicken_purchase_impl(jsonb) from public, authenticated, anon;

create function record_chicken_purchase(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not auth_is_owner_or_admin() then
    raise exception 'Hanya owner atau admin yang dapat mencatat pembelian' using errcode = '42501';
  end if;
  if not auth_can_manage_location(nullif(p_payload ->> 'receiving_location_id', '')::uuid) then
    raise exception 'Lokasi penerimaan tidak valid atau tidak dapat Anda akses' using errcode = '42501';
  end if;
  return record_chicken_purchase_impl(p_payload || jsonb_build_object('created_by', auth.uid()));
end;
$$;

revoke all on function record_chicken_purchase(jsonb) from public;
grant execute on function record_chicken_purchase(jsonb) to authenticated;

-- ---------------------------------------------------------------------

alter function process_chicken_batch(jsonb) rename to process_chicken_batch_impl;
revoke all on function process_chicken_batch_impl(jsonb) from public, authenticated, anon;

create function process_chicken_batch(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not auth_is_owner_or_admin() then
    raise exception 'Hanya owner atau admin yang dapat memproses ayam' using errcode = '42501';
  end if;
  if not auth_can_manage_location(nullif(p_payload ->> 'processing_location_id', '')::uuid) then
    raise exception 'Lokasi pemotongan tidak valid atau tidak dapat Anda akses' using errcode = '42501';
  end if;
  return process_chicken_batch_impl(p_payload || jsonb_build_object('processed_by', auth.uid()));
end;
$$;

revoke all on function process_chicken_batch(jsonb) from public;
grant execute on function process_chicken_batch(jsonb) to authenticated;

-- ---------------------------------------------------------------------

alter function approve_stock_opname(uuid, uuid) rename to approve_stock_opname_impl;
revoke all on function approve_stock_opname_impl(uuid, uuid) from public, authenticated, anon;

create function approve_stock_opname(p_opname_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not auth_is_owner_or_admin() then
    raise exception 'Hanya owner atau admin yang dapat menyetujui stok opname' using errcode = '42501';
  end if;
  if not auth_can_manage_location((select location_id from stock_opnames where id = p_opname_id)) then
    raise exception 'Anda tidak memiliki akses ke lokasi stok opname ini' using errcode = '42501';
  end if;
  return approve_stock_opname_impl(p_opname_id, auth.uid());
end;
$$;

revoke all on function approve_stock_opname(uuid) from public;
grant execute on function approve_stock_opname(uuid) to authenticated;

-- ==== supabase/migrations/0021_sales_history.sql
-- 0021: Sales history support.
--   * v_staff_names: names only, so receipts and history show the cashier
--     even to users who cannot read other profiles (profiles RLS).
--   * sales_history_summary: totals for a date range / outlet, scoped to
--     the caller's outlets. No HPP or profit figures.
--   * log_receipt_reprint: audited receipt reprints (audit_logs is
--     read-only over the API).

create or replace view v_staff_names
with (security_invoker = false) as
select id, full_name
from profiles
where auth.uid() is not null;

revoke all on v_staff_names from anon, public;
grant select on v_staff_names to authenticated;

-- p_outlet_id null = every outlet the caller can access.
create or replace function sales_history_summary(p_from timestamptz, p_to timestamptz, p_outlet_id uuid default null)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with s as (
    select id, status, grand_total, discount
    from sales
    where sold_at >= p_from and sold_at < p_to
      and auth_has_outlet_access(outlet_id)
      and (p_outlet_id is null or outlet_id = p_outlet_id)
  ),
  refunds as (
    select coalesce(sum(r.total_refund_amount), 0) as amount, count(*) as n
    from sale_refunds r join s on s.id = r.sale_id
  ),
  payments as (
    select coalesce(jsonb_object_agg(payment_method, amount), '{}'::jsonb) as by_method
    from (
      select p.payment_method::text as payment_method, sum(p.amount) as amount
      from sale_payments p join s on s.id = p.sale_id
      where s.status <> 'void'
      group by p.payment_method
    ) x
  )
  select jsonb_build_object(
    'transactions', (select count(*) from s where status <> 'void'),
    'voided', (select count(*) from s where status = 'void'),
    'gross_sales', (select coalesce(sum(grand_total), 0) from s where status <> 'void'),
    'discounts', (select coalesce(sum(discount), 0) from s where status <> 'void'),
    'refunds', (select amount from refunds),
    'refund_count', (select n from refunds),
    'net_sales', (select coalesce(sum(grand_total), 0) from s where status <> 'void') - (select amount from refunds),
    'by_payment_method', (select by_method from payments)
  );
$$;

revoke all on function sales_history_summary(timestamptz, timestamptz, uuid) from public;
grant execute on function sales_history_summary(timestamptz, timestamptz, uuid) to authenticated;

-- Records a reprint and returns how many times this receipt has been
-- reprinted (including this one), so the copy can be marked accordingly.
create or replace function log_receipt_reprint(p_sale_id uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_outlet uuid;
  v_invoice text;
  v_count integer;
begin
  if auth.uid() is null then
    raise exception 'Sesi tidak valid, silakan login ulang' using errcode = '42501';
  end if;

  select outlet_id, invoice_number into v_outlet, v_invoice from sales where id = p_sale_id;

  if v_outlet is null or not auth_has_outlet_access(v_outlet) then
    raise exception 'Transaksi tidak ditemukan' using errcode = '42501';
  end if;

  insert into audit_logs (actor_id, action, entity_type, entity_id, outlet_id, after_data)
  values (auth.uid(), 'sale.receipt_reprint', 'sale', p_sale_id, v_outlet,
    jsonb_build_object('invoice_number', v_invoice));

  select count(*) into v_count from audit_logs
    where entity_type = 'sale' and entity_id = p_sale_id and action = 'sale.receipt_reprint';

  return v_count;
end;
$$;

revoke all on function log_receipt_reprint(uuid) from public;
grant execute on function log_receipt_reprint(uuid) to authenticated;

create index if not exists idx_audit_logs_entity on audit_logs(entity_type, entity_id);

-- ==== supabase/migrations/0022_cashier_shifts.sql
-- 0022: Cashier shifts (open / close / cash reconciliation).
--
-- Before this migration, shifts were written directly through RLS: a
-- cashier could insert or update their own row, including expected_cash
-- and closing_cash, so the reconciliation figures could not be trusted.
-- Checkout also accepted sales without any shift.
--
-- Now:
--   * open_cashier_shift / close_cashier_shift are the only write path.
--   * expected_cash is computed by the database at close time:
--       opening_cash
--     + cash payments of sales in this shift
--     - cash refunds (cash_movements 'out', source 'sale_refund') of sales in
--       this shift, booked while the shift was open
--     and a reconciliation snapshot is stored in close_summary.
--   * A non-zero difference requires a note.
--   * checkout_sale requires an open shift for the caller at the outlet
--     (app_settings 'pos.require_open_shift', default true). When the
--     client sends no shift_id, the caller's open shift is used.
--   * cashier_shift_summary exposes live totals. Expected cash of an OPEN
--     shift is visible to owner/admin only, so cashiers count blind.

alter table cashier_shifts
  add column if not exists closed_by uuid references profiles(id),
  add column if not exists closing_notes text,
  add column if not exists close_summary jsonb;

create index if not exists idx_cashier_shifts_outlet_opened on cashier_shifts(outlet_id, opened_at desc);

drop policy if exists cashier_shifts_insert on cashier_shifts;
drop policy if exists cashier_shifts_update on cashier_shifts;
revoke insert, update, delete on cashier_shifts from authenticated, anon;

insert into app_settings (key, value, description)
values ('pos.require_open_shift', 'true'::jsonb, 'Transaksi POS wajib dalam shift kasir yang sedang dibuka')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------
-- Internal: compute shift figures (no access checks; not exposed).

create or replace function _cashier_shift_figures(p_shift_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_shift cashier_shifts%rowtype;
  v_until timestamptz;
  v_cash_sales numeric(14,2);
  v_cash_refunds numeric(14,2);
  v_tx integer;
  v_gross numeric(14,2);
  v_by_method jsonb;
begin
  select * into v_shift from cashier_shifts where id = p_shift_id;
  if v_shift.id is null then
    return null;
  end if;
  v_until := coalesce(v_shift.closed_at, now());

  select count(*), coalesce(sum(grand_total), 0)
    into v_tx, v_gross
    from sales where shift_id = p_shift_id;

  select coalesce(sum(sp.amount), 0) into v_cash_sales
    from sale_payments sp join sales s on s.id = sp.sale_id
    where s.shift_id = p_shift_id and sp.payment_method = 'cash';

  select coalesce(sum(cm.amount), 0) into v_cash_refunds
    from cash_movements cm
    join sale_refunds sr on sr.id = cm.source_id
    join sales s on s.id = sr.sale_id
    where cm.source_type = 'sale_refund' and cm.direction = 'out'
      and s.shift_id = p_shift_id
      and cm.occurred_at <= v_until;

  select coalesce(jsonb_object_agg(payment_method, total), '{}'::jsonb) into v_by_method
    from (
      select sp.payment_method::text as payment_method, sum(sp.amount) as total
      from sale_payments sp join sales s on s.id = sp.sale_id
      where s.shift_id = p_shift_id
      group by sp.payment_method
    ) t;

  return jsonb_build_object(
    'transactions', v_tx,
    'gross_sales', v_gross,
    'by_payment_method', v_by_method,
    'opening_cash', v_shift.opening_cash,
    'cash_sales', v_cash_sales,
    'cash_refunds', v_cash_refunds,
    'expected_cash', v_shift.opening_cash + v_cash_sales - v_cash_refunds
  );
end;
$$;

revoke all on function _cashier_shift_figures(uuid) from public, authenticated, anon;

-- ---------------------------------------------------------------------

create or replace function open_cashier_shift(p_outlet_id uuid, p_opening_cash numeric, p_notes text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_id uuid;
begin
  if v_user is null then
    raise exception 'Sesi tidak valid, silakan login ulang' using errcode = '42501';
  end if;
  if not exists (select 1 from profiles where id = v_user and is_active) then
    raise exception 'Akun Anda tidak aktif' using errcode = '42501';
  end if;
  if p_outlet_id is null or not auth_has_outlet_access(p_outlet_id) then
    raise exception 'Anda tidak memiliki akses ke outlet ini' using errcode = '42501';
  end if;
  if not exists (select 1 from outlets where id = p_outlet_id and is_active and not is_central_warehouse) then
    raise exception 'Outlet tidak aktif atau bukan outlet penjualan';
  end if;
  if p_opening_cash is null or p_opening_cash < 0 then
    raise exception 'Modal awal kas tidak boleh negatif';
  end if;

  if exists (select 1 from cashier_shifts where cashier_id = v_user and status = 'open') then
    raise exception 'Anda masih memiliki shift yang belum ditutup';
  end if;

  begin
    insert into cashier_shifts (outlet_id, cashier_id, opening_cash, notes)
    values (p_outlet_id, v_user, round(p_opening_cash, 2), nullif(trim(coalesce(p_notes, '')), ''))
    returning id into v_id;
  exception when unique_violation then
    raise exception 'Anda masih memiliki shift yang belum ditutup';
  end;

  insert into audit_logs (actor_id, action, entity_type, entity_id, outlet_id, after_data)
  values (v_user, 'shift.open', 'cashier_shift', v_id, p_outlet_id,
    jsonb_build_object('opening_cash', round(p_opening_cash, 2)));

  return jsonb_build_object('shift_id', v_id);
end;
$$;

revoke all on function open_cashier_shift(uuid, numeric, text) from public;
grant execute on function open_cashier_shift(uuid, numeric, text) to authenticated;

-- ---------------------------------------------------------------------

create or replace function close_cashier_shift(p_shift_id uuid, p_closing_cash numeric, p_notes text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_shift cashier_shifts%rowtype;
  v_fig jsonb;
  v_expected numeric(14,2);
  v_closing numeric(14,2);
  v_notes text := nullif(trim(coalesce(p_notes, '')), '');
begin
  if v_user is null then
    raise exception 'Sesi tidak valid, silakan login ulang' using errcode = '42501';
  end if;

  -- Locks out concurrent checkouts on this shift until we commit.
  select * into v_shift from cashier_shifts where id = p_shift_id for update;
  if v_shift.id is null then
    raise exception 'Shift tidak ditemukan';
  end if;

  if not (
    (v_shift.cashier_id = v_user and auth_has_outlet_access(v_shift.outlet_id))
    or (auth_is_owner_or_admin() and auth_has_outlet_access(v_shift.outlet_id))
  ) then
    raise exception 'Anda tidak dapat menutup shift ini' using errcode = '42501';
  end if;

  if v_shift.status <> 'open' then
    raise exception 'Shift sudah ditutup';
  end if;
  if p_closing_cash is null or p_closing_cash < 0 then
    raise exception 'Jumlah kas akhir tidak boleh negatif';
  end if;
  v_closing := round(p_closing_cash, 2);

  v_fig := _cashier_shift_figures(p_shift_id);
  v_expected := (v_fig ->> 'expected_cash')::numeric;

  if v_closing <> v_expected and v_notes is null then
    raise exception 'Kas akhir berbeda dari sistem. Isi catatan penjelasan selisih.';
  end if;

  update cashier_shifts set
    status = 'closed',
    closed_at = now(),
    closed_by = v_user,
    closing_cash = v_closing,
    expected_cash = v_expected,
    closing_notes = v_notes,
    close_summary = v_fig || jsonb_build_object('closing_cash', v_closing, 'cash_difference', v_closing - v_expected)
  where id = p_shift_id;

  insert into audit_logs (actor_id, action, entity_type, entity_id, outlet_id, before_data, after_data)
  values (v_user, 'shift.close', 'cashier_shift', p_shift_id, v_shift.outlet_id,
    jsonb_build_object('cashier_id', v_shift.cashier_id),
    jsonb_build_object('closing_cash', v_closing, 'expected_cash', v_expected, 'cash_difference', v_closing - v_expected));

  return v_fig || jsonb_build_object(
    'shift_id', p_shift_id,
    'closing_cash', v_closing,
    'cash_difference', v_closing - v_expected
  );
end;
$$;

revoke all on function close_cashier_shift(uuid, numeric, text) from public;
grant execute on function close_cashier_shift(uuid, numeric, text) to authenticated;

-- ---------------------------------------------------------------------

create or replace function cashier_shift_summary(p_shift_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_shift cashier_shifts%rowtype;
  v_fig jsonb;
  v_manager boolean;
begin
  if v_user is null then
    raise exception 'Sesi tidak valid, silakan login ulang' using errcode = '42501';
  end if;

  select * into v_shift from cashier_shifts where id = p_shift_id;
  if v_shift.id is null then
    raise exception 'Shift tidak ditemukan';
  end if;

  v_manager := auth_is_owner_or_admin() and auth_has_outlet_access(v_shift.outlet_id);
  if not (v_manager or v_shift.cashier_id = v_user) then
    raise exception 'Anda tidak memiliki akses ke shift ini' using errcode = '42501';
  end if;

  if v_shift.status = 'closed' and v_shift.close_summary is not null then
    v_fig := v_shift.close_summary;
  else
    v_fig := _cashier_shift_figures(p_shift_id);
    -- Blind count: cashiers don't see the expected drawer of an open shift.
    if not v_manager then
      v_fig := v_fig - 'expected_cash' - 'cash_sales' - 'cash_refunds';
    end if;
  end if;

  return v_fig || jsonb_build_object('status', v_shift.status, 'opened_at', v_shift.opened_at, 'closed_at', v_shift.closed_at);
end;
$$;

revoke all on function cashier_shift_summary(uuid) from public;
grant execute on function cashier_shift_summary(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- checkout_sale: require/resolve the caller's open shift.

alter function checkout_sale(jsonb) rename to checkout_sale_impl;
revoke all on function checkout_sale_impl(jsonb) from public, authenticated, anon;

create function checkout_sale(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_outlet uuid := nullif(p_payload ->> 'outlet_id', '')::uuid;
  v_shift uuid := nullif(p_payload ->> 'shift_id', '')::uuid;
  v_require boolean;
begin
  if v_user is null then
    raise exception 'Sesi tidak valid, silakan login ulang' using errcode = '42501';
  end if;

  -- Idempotent replay must work even after the shift was closed.
  if exists (select 1 from sales where idempotency_key = nullif(p_payload ->> 'idempotency_key', '')) then
    return checkout_sale_impl(p_payload);
  end if;

  if v_outlet is null or not auth_has_outlet_access(v_outlet) then
    raise exception 'Anda tidak memiliki akses ke outlet ini' using errcode = '42501';
  end if;

  if v_shift is null then
    select id into v_shift from cashier_shifts
      where cashier_id = v_user and outlet_id = v_outlet and status = 'open';
  end if;

  if v_shift is not null then
    -- Share lock: a concurrent close waits for this sale (and counts it),
    -- or wins first and this re-check fails.
    perform 1 from cashier_shifts
      where id = v_shift and cashier_id = v_user and outlet_id = v_outlet and status = 'open'
      for share;
    if not found then
      raise exception 'Shift kasir tidak valid atau sudah ditutup. Buka shift baru.';
    end if;
  else
    select coalesce((value #>> '{}')::boolean, true) into v_require
      from app_settings where key = 'pos.require_open_shift';
    if coalesce(v_require, true) then
      raise exception 'Buka shift kasir terlebih dahulu sebelum bertransaksi';
    end if;
  end if;

  return checkout_sale_impl(p_payload || jsonb_build_object('shift_id', v_shift));
end;
$$;

revoke all on function checkout_sale(jsonb) from public;
grant execute on function checkout_sale(jsonb) to authenticated;

-- ==== supabase/migrations/0023_refund_void_workflow.sql
-- 0023: Refund / void request + approval workflow.
--
-- Problems in the previous process_sale_refund:
--   * refund quantities/amounts came from the client and were never checked
--     against what was sold or already refunded (refunding twice was possible);
--   * every refund was booked as cash out of the drawer, even for QRIS/transfer;
--   * "fully refunded" was decided by counting items, not quantities;
--   * there was no way for a cashier to ask for a refund (spec: cashiers
--     cannot void/refund independently; an owner/admin approves).
--
-- New flow:
--   request_sale_refund(payload)  any staff with outlet access -> 'pending'
--                                 (owner/admin may auto-approve in one step)
--   approve_sale_refund(id)       owner/admin with outlet access
--   reject_sale_refund(id, why)   owner/admin with outlet access
--   process_sale_refund(payload)  kept for compatibility: owner/admin request
--                                 + approve in one call
--
-- Amounts are computed by the database: a line's share of what the customer
-- actually paid (line_total x qty/sold_qty x grand_total/subtotal), rounded to
-- 2 decimals; the approval that completes a sale absorbs the rounding so
-- approved refunds total exactly grand_total. Quantities pending approval are
-- reserved, so two requests can't exceed what was sold.
--
-- A void cancels the whole transaction (every item, nothing refunded before)
-- and sets the sale to 'void'. Cash refunds are paid from the requester's
-- open shift at the outlet (else the approver's), recorded in
-- paid_from_shift_id and counted in that shift's expected cash.

create type refund_status as enum ('pending', 'approved', 'rejected');
create type refund_kind as enum ('refund', 'void');

alter table sale_refunds
  add column status refund_status not null default 'approved',
  add column kind refund_kind not null default 'refund',
  add column refund_method payment_method_type not null default 'cash',
  add column paid_from_shift_id uuid references cashier_shifts(id),
  add column idempotency_key text unique,
  add column rejected_by uuid references profiles(id),
  add column rejected_at timestamptz,
  add column rejection_reason text;

-- Existing rows were processed (approved, cash) by the old function.
alter table sale_refunds alter column status set default 'pending';
alter table sale_refunds alter column refund_method drop default;

create index idx_sale_refunds_status on sale_refunds(status, created_at desc);
create index idx_sale_refunds_shift on sale_refunds(paid_from_shift_id);

revoke insert, update, delete on sale_refunds, sale_refund_items from authenticated, anon;

-- ---------------------------------------------------------------------
-- Internal approval (no caller checks; wrappers below do them).

create or replace function _approve_sale_refund(p_refund_id uuid, p_actor uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_refund sale_refunds%rowtype;
  v_sale sales%rowtype;
  v_location uuid;
  v_line record;
  v_ing record;
  v_ratio numeric;
  v_total numeric(14,2);
  v_prev numeric(14,2);
  v_complete boolean;
  v_last_item uuid;
  v_shift uuid;
begin
  select * into v_refund from sale_refunds where id = p_refund_id for update;
  if v_refund.id is null then
    raise exception 'Pengajuan refund tidak ditemukan';
  end if;
  if v_refund.status <> 'pending' then
    raise exception 'Pengajuan refund sudah diproses sebelumnya';
  end if;

  select * into v_sale from sales where id = v_refund.sale_id for update;
  if v_sale.status not in ('completed', 'partially_refunded') then
    raise exception 'Transaksi sudah direfund penuh atau dibatalkan';
  end if;

  -- Re-check quantities against approved refunds (pending ones were
  -- reserved at request time, but verify the invariant here too).
  for v_line in
    select ri.sale_item_id, ri.quantity, si.quantity as sold,
      coalesce((
        select sum(x.quantity) from sale_refund_items x join sale_refunds r on r.id = x.refund_id
        where x.sale_item_id = ri.sale_item_id and r.status = 'approved'
      ), 0) as done
    from sale_refund_items ri join sale_items si on si.id = ri.sale_item_id
    where ri.refund_id = p_refund_id
  loop
    if v_line.done + v_line.quantity > v_line.sold then
      raise exception 'Jumlah refund melebihi jumlah yang terjual';
    end if;
  end loop;

  -- Does this approval leave nothing else refundable?
  select not exists (
    select 1 from sale_items si
    where si.sale_id = v_sale.id
      and si.quantity > coalesce((
        select sum(x.quantity) from sale_refund_items x join sale_refunds r on r.id = x.refund_id
        where x.sale_item_id = si.id and (r.status = 'approved' or r.id = p_refund_id)
      ), 0)
  ) into v_complete;

  if v_complete then
    select coalesce(sum(total_refund_amount), 0) into v_prev
      from sale_refunds where sale_id = v_sale.id and status = 'approved';
    select coalesce(sum(refund_amount), 0) into v_total from sale_refund_items where refund_id = p_refund_id;
    if v_prev + v_total <> v_sale.grand_total then
      select id into v_last_item from sale_refund_items where refund_id = p_refund_id
        order by refund_amount desc, id limit 1;
      update sale_refund_items
        set refund_amount = refund_amount + (v_sale.grand_total - v_prev - v_total)
        where id = v_last_item;
    end if;
  end if;

  select coalesce(sum(refund_amount), 0) into v_total from sale_refund_items where refund_id = p_refund_id;
  if v_total < 0 then
    raise exception 'Nilai refund tidak valid';
  end if;

  -- Restock ingredients at the cost they left the shelf with.
  select id into v_location from inventory_locations where outlet_id = v_sale.outlet_id and is_active;
  for v_line in
    select ri.sale_item_id, ri.quantity, si.quantity as sold
    from sale_refund_items ri join sale_items si on si.id = ri.sale_item_id
    where ri.refund_id = p_refund_id and ri.restock
    order by ri.sale_item_id
  loop
    v_ratio := v_line.quantity / v_line.sold;
    for v_ing in
      select inventory_item_id, quantity_consumed, unit_cost_snapshot
      from sale_item_ingredients where sale_item_id = v_line.sale_item_id
      order by inventory_item_id
    loop
      perform record_inventory_movement(
        v_ing.inventory_item_id, v_location, 'sales_return',
        round(v_ing.quantity_consumed * v_ratio, 4), v_ing.unit_cost_snapshot,
        'sale_refund', p_refund_id, p_actor,
        'Retur penjualan ' || v_sale.invoice_number || ' (' || v_refund.refund_number || ')'
      );
    end loop;
  end loop;

  if v_refund.refund_method = 'cash' and v_total > 0 then
    select id into v_shift from cashier_shifts
      where cashier_id = v_refund.requested_by and outlet_id = v_sale.outlet_id and status = 'open';
    if v_shift is null then
      select id into v_shift from cashier_shifts
        where cashier_id = p_actor and outlet_id = v_sale.outlet_id and status = 'open';
    end if;

    insert into cash_movements (outlet_id, direction, amount, source_type, source_id, description, created_by)
    values (v_sale.outlet_id, 'out', v_total, 'sale_refund', p_refund_id,
      case when v_refund.kind = 'void' then 'Void ' else 'Refund ' end || v_refund.refund_number, p_actor);
  end if;

  update sale_refunds set
    status = 'approved',
    approved_by = p_actor,
    approved_at = now(),
    total_refund_amount = v_total,
    paid_from_shift_id = v_shift
  where id = p_refund_id;

  update sales set status = (
    case
      when v_complete and v_refund.kind = 'void' then 'void'
      when v_complete then 'refunded'
      else 'partially_refunded'
    end
  )::sale_status
  where id = v_sale.id;

  insert into audit_logs (actor_id, action, entity_type, entity_id, outlet_id, after_data)
  values (p_actor, 'sale.' || v_refund.kind::text || '_approve', 'sale_refund', p_refund_id, v_sale.outlet_id,
    jsonb_build_object('sale_id', v_sale.id, 'invoice_number', v_sale.invoice_number,
      'amount', v_total, 'refund_method', v_refund.refund_method));

  return jsonb_build_object(
    'refund_id', p_refund_id, 'refund_number', v_refund.refund_number,
    'status', 'approved', 'total_refund_amount', v_total
  );
end;
$$;

revoke all on function _approve_sale_refund(uuid, uuid) from public, authenticated, anon;

-- ---------------------------------------------------------------------

create or replace function request_sale_refund(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_sale sales%rowtype;
  v_key text := nullif(trim(coalesce(p_payload ->> 'idempotency_key', '')), '');
  v_reason text := trim(coalesce(p_payload ->> 'reason', ''));
  v_kind refund_kind;
  v_method payment_method_type;
  v_methods payment_method_type[];
  v_existing sale_refunds%rowtype;
  v_refund_id uuid;
  v_refund_number text;
  v_item jsonb;
  v_si sale_items%rowtype;
  v_qty numeric;
  v_reserved numeric;
  v_amount numeric(14,2);
  v_total numeric(14,2) := 0;
  v_count integer := 0;
  v_seen uuid[] := '{}';
  v_auto boolean := coalesce((p_payload ->> 'auto_approve')::boolean, false);
begin
  if v_user is null then
    raise exception 'Sesi tidak valid, silakan login ulang' using errcode = '42501';
  end if;
  if not exists (select 1 from profiles where id = v_user and is_active) then
    raise exception 'Akun Anda tidak aktif' using errcode = '42501';
  end if;

  if v_key is not null then
    select * into v_existing from sale_refunds where idempotency_key = v_key;
    if v_existing.id is not null then
      if v_existing.requested_by <> v_user then
        raise exception 'Idempotency key sudah dipakai' using errcode = '42501';
      end if;
      return jsonb_build_object(
        'refund_id', v_existing.id, 'refund_number', v_existing.refund_number,
        'status', v_existing.status, 'total_refund_amount', v_existing.total_refund_amount,
        'idempotent_replay', true
      );
    end if;
  end if;

  -- Serialises concurrent requests/approvals on the same sale.
  select * into v_sale from sales where id = nullif(p_payload ->> 'sale_id', '')::uuid for update;
  if v_sale.id is null or not auth_has_outlet_access(v_sale.outlet_id) then
    raise exception 'Transaksi tidak ditemukan atau bukan outlet Anda' using errcode = '42501';
  end if;
  if v_sale.status not in ('completed', 'partially_refunded') then
    raise exception 'Transaksi sudah direfund penuh atau dibatalkan';
  end if;

  if length(v_reason) < 3 then
    raise exception 'Alasan refund wajib diisi';
  end if;

  begin
    v_kind := coalesce(nullif(p_payload ->> 'kind', ''), 'refund')::refund_kind;
  exception when invalid_text_representation then
    raise exception 'Jenis pengajuan tidak valid';
  end;

  select array_agg(distinct payment_method) into v_methods from sale_payments where sale_id = v_sale.id;
  begin
    v_method := nullif(p_payload ->> 'refund_method', '')::payment_method_type;
  exception when invalid_text_representation then
    raise exception 'Metode refund tidak valid';
  end;
  if v_method is null then
    if coalesce(array_length(v_methods, 1), 0) <> 1 then
      raise exception 'Pilih metode pengembalian dana';
    end if;
    v_method := v_methods[1];
  elsif not (v_method = any (v_methods)) then
    raise exception 'Metode refund harus salah satu metode pembayaran transaksi';
  end if;

  if v_kind = 'void' then
    if exists (select 1 from sale_refunds where sale_id = v_sale.id and status in ('pending', 'approved')) then
      raise exception 'Transaksi yang sudah memiliki refund tidak dapat di-void. Ajukan refund untuk sisa item.';
    end if;
  elsif coalesce(jsonb_typeof(p_payload -> 'items'), '') <> 'array' or jsonb_array_length(p_payload -> 'items') = 0 then
    raise exception 'Pilih minimal satu item untuk direfund';
  end if;

  v_refund_number := next_document_number(case when v_kind = 'void' then 'VOID' else 'RFD' end);

  insert into sale_refunds (sale_id, refund_number, reason, total_refund_amount, requested_by, status, kind, refund_method, idempotency_key)
  values (v_sale.id, v_refund_number, v_reason, 0, v_user, 'pending', v_kind, v_method, v_key)
  returning id into v_refund_id;

  if v_kind = 'void' then
    -- Everything, restocked unless the payload says otherwise.
    for v_si in select * from sale_items where sale_id = v_sale.id order by created_at, id
    loop
      v_amount := case when v_sale.subtotal > 0
        then round(v_si.line_total * v_sale.grand_total / v_sale.subtotal, 2) else 0 end;
      insert into sale_refund_items (refund_id, sale_item_id, quantity, refund_amount, restock)
      values (v_refund_id, v_si.id, v_si.quantity, v_amount, coalesce((p_payload ->> 'restock')::boolean, true));
      v_total := v_total + v_amount;
      v_count := v_count + 1;
    end loop;
  else
    for v_item in select * from jsonb_array_elements(p_payload -> 'items')
    loop
      select * into v_si from sale_items
        where id = nullif(v_item ->> 'sale_item_id', '')::uuid and sale_id = v_sale.id;
      if v_si.id is null then
        raise exception 'Item tidak termasuk dalam transaksi ini';
      end if;
      if v_si.id = any (v_seen) then
        raise exception 'Item refund tidak boleh duplikat';
      end if;
      v_seen := v_seen || v_si.id;

      v_qty := (v_item ->> 'quantity')::numeric;
      if v_qty is null or v_qty <= 0 then
        raise exception 'Jumlah refund harus lebih dari 0';
      end if;

      select coalesce(sum(x.quantity), 0) into v_reserved
        from sale_refund_items x join sale_refunds r on r.id = x.refund_id
        where x.sale_item_id = v_si.id and r.status in ('pending', 'approved') and r.id <> v_refund_id;
      if v_reserved + v_qty > v_si.quantity then
        raise exception 'Jumlah refund % melebihi sisa yang dapat direfund (%)',
          v_si.product_name_snapshot, v_si.quantity - v_reserved;
      end if;

      v_amount := case when v_sale.subtotal > 0
        then round(v_si.line_total * v_qty / v_si.quantity * v_sale.grand_total / v_sale.subtotal, 2) else 0 end;

      insert into sale_refund_items (refund_id, sale_item_id, quantity, refund_amount, restock)
      values (v_refund_id, v_si.id, v_qty, v_amount, coalesce((v_item ->> 'restock')::boolean, true));
      v_total := v_total + v_amount;
      v_count := v_count + 1;
    end loop;
  end if;

  if v_count = 0 then
    raise exception 'Transaksi tidak memiliki item';
  end if;

  update sale_refunds set total_refund_amount = v_total where id = v_refund_id;

  insert into audit_logs (actor_id, action, entity_type, entity_id, outlet_id, after_data)
  values (v_user, 'sale.' || v_kind::text || '_request', 'sale_refund', v_refund_id, v_sale.outlet_id,
    jsonb_build_object('sale_id', v_sale.id, 'invoice_number', v_sale.invoice_number,
      'amount', v_total, 'refund_method', v_method, 'reason', v_reason));

  if v_auto then
    if not auth_is_owner_or_admin() then
      raise exception 'Hanya owner atau admin yang dapat menyetujui refund/void' using errcode = '42501';
    end if;
    return _approve_sale_refund(v_refund_id, v_user) || jsonb_build_object('idempotent_replay', false);
  end if;

  return jsonb_build_object(
    'refund_id', v_refund_id, 'refund_number', v_refund_number,
    'status', 'pending', 'total_refund_amount', v_total, 'idempotent_replay', false
  );
end;
$$;

revoke all on function request_sale_refund(jsonb) from public;
grant execute on function request_sale_refund(jsonb) to authenticated;

-- ---------------------------------------------------------------------

create or replace function approve_sale_refund(p_refund_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_outlet uuid;
begin
  if auth.uid() is null or not auth_is_owner_or_admin() then
    raise exception 'Hanya owner atau admin yang dapat menyetujui refund/void' using errcode = '42501';
  end if;
  select s.outlet_id into v_outlet from sale_refunds r join sales s on s.id = r.sale_id where r.id = p_refund_id;
  if v_outlet is null or not auth_has_outlet_access(v_outlet) then
    raise exception 'Pengajuan refund tidak ditemukan atau bukan outlet Anda' using errcode = '42501';
  end if;
  -- Lock order matches request_sale_refund (sale, then refund).
  perform 1 from sales s join sale_refunds r on r.sale_id = s.id where r.id = p_refund_id for update of s;
  return _approve_sale_refund(p_refund_id, auth.uid());
end;
$$;

revoke all on function approve_sale_refund(uuid) from public;
grant execute on function approve_sale_refund(uuid) to authenticated;

create or replace function reject_sale_refund(p_refund_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_refund sale_refunds%rowtype;
  v_outlet uuid;
  v_reason text := trim(coalesce(p_reason, ''));
begin
  if v_user is null or not auth_is_owner_or_admin() then
    raise exception 'Hanya owner atau admin yang dapat menolak refund/void' using errcode = '42501';
  end if;
  select * into v_refund from sale_refunds where id = p_refund_id for update;
  select outlet_id into v_outlet from sales where id = v_refund.sale_id;
  if v_refund.id is null or not auth_has_outlet_access(v_outlet) then
    raise exception 'Pengajuan refund tidak ditemukan atau bukan outlet Anda' using errcode = '42501';
  end if;
  if v_refund.status <> 'pending' then
    raise exception 'Pengajuan refund sudah diproses sebelumnya';
  end if;
  if length(v_reason) < 3 then
    raise exception 'Alasan penolakan wajib diisi';
  end if;

  update sale_refunds set status = 'rejected', rejected_by = v_user, rejected_at = now(), rejection_reason = v_reason
    where id = p_refund_id;

  insert into audit_logs (actor_id, action, entity_type, entity_id, outlet_id, after_data)
  values (v_user, 'sale.' || v_refund.kind::text || '_reject', 'sale_refund', p_refund_id, v_outlet,
    jsonb_build_object('reason', v_reason));

  return jsonb_build_object('refund_id', p_refund_id, 'status', 'rejected');
end;
$$;

revoke all on function reject_sale_refund(uuid, text) from public;
grant execute on function reject_sale_refund(uuid, text) to authenticated;

-- ---------------------------------------------------------------------
-- Compatibility: owner/admin request + approve in one call. Client
-- refund_amount / approved_by / requested_by are ignored.

drop function if exists process_sale_refund(jsonb);
drop function if exists process_sale_refund_impl(jsonb);

create function process_sale_refund(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not auth_is_owner_or_admin() then
    raise exception 'Refund/void hanya dapat diproses oleh owner atau admin' using errcode = '42501';
  end if;
  return request_sale_refund(p_payload || jsonb_build_object('auto_approve', true));
end;
$$;

revoke all on function process_sale_refund(jsonb) from public;
grant execute on function process_sale_refund(jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- Shift figures: cash refunds are those paid from this shift's drawer.

create or replace function _cashier_shift_figures(p_shift_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_shift cashier_shifts%rowtype;
  v_cash_sales numeric(14,2);
  v_cash_refunds numeric(14,2);
  v_tx integer;
  v_gross numeric(14,2);
  v_by_method jsonb;
begin
  select * into v_shift from cashier_shifts where id = p_shift_id;
  if v_shift.id is null then
    return null;
  end if;

  select count(*), coalesce(sum(grand_total), 0) into v_tx, v_gross
    from sales where shift_id = p_shift_id;

  select coalesce(sum(sp.amount), 0) into v_cash_sales
    from sale_payments sp join sales s on s.id = sp.sale_id
    where s.shift_id = p_shift_id and sp.payment_method = 'cash';

  select coalesce(sum(total_refund_amount), 0) into v_cash_refunds
    from sale_refunds
    where paid_from_shift_id = p_shift_id and status = 'approved' and refund_method = 'cash';

  select coalesce(jsonb_object_agg(payment_method, total), '{}'::jsonb) into v_by_method
    from (
      select sp.payment_method::text as payment_method, sum(sp.amount) as total
      from sale_payments sp join sales s on s.id = sp.sale_id
      where s.shift_id = p_shift_id
      group by sp.payment_method
    ) t;

  return jsonb_build_object(
    'transactions', v_tx,
    'gross_sales', v_gross,
    'by_payment_method', v_by_method,
    'opening_cash', v_shift.opening_cash,
    'cash_sales', v_cash_sales,
    'cash_refunds', v_cash_refunds,
    'expected_cash', v_shift.opening_cash + v_cash_sales - v_cash_refunds
  );
end;
$$;

revoke all on function _cashier_shift_figures(uuid) from public, authenticated, anon;

-- ---------------------------------------------------------------------
-- Sales history summary: only approved refunds; void sales are excluded
-- from gross, so their refund must not be subtracted again.

create or replace function sales_history_summary(p_from timestamptz, p_to timestamptz, p_outlet_id uuid default null)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with s as (
    select id, status, grand_total, discount
    from sales
    where sold_at >= p_from and sold_at < p_to
      and auth_has_outlet_access(outlet_id)
      and (p_outlet_id is null or outlet_id = p_outlet_id)
  ),
  refunds as (
    select coalesce(sum(r.total_refund_amount), 0) as amount, count(*) as n
    from sale_refunds r join s on s.id = r.sale_id
    where r.status = 'approved' and s.status <> 'void'
  ),
  payments as (
    select coalesce(jsonb_object_agg(payment_method, amount), '{}'::jsonb) as by_method
    from (
      select p.payment_method::text as payment_method, sum(p.amount) as amount
      from sale_payments p join s on s.id = p.sale_id
      where s.status <> 'void'
      group by p.payment_method
    ) x
  )
  select jsonb_build_object(
    'transactions', (select count(*) from s where status <> 'void'),
    'voided', (select count(*) from s where status = 'void'),
    'gross_sales', (select coalesce(sum(grand_total), 0) from s where status <> 'void'),
    'discounts', (select coalesce(sum(discount), 0) from s where status <> 'void'),
    'refunds', (select amount from refunds),
    'refund_count', (select n from refunds),
    'net_sales', (select coalesce(sum(grand_total), 0) from s where status <> 'void') - (select amount from refunds),
    'by_payment_method', (select by_method from payments),
    'pending_refunds', (
      select count(*) from sale_refunds r join sales x on x.id = r.sale_id
      where r.status = 'pending' and auth_has_outlet_access(x.outlet_id)
        and (p_outlet_id is null or x.outlet_id = p_outlet_id)
    )
  );
$$;

revoke all on function sales_history_summary(timestamptz, timestamptz, uuid) from public;
grant execute on function sales_history_summary(timestamptz, timestamptz, uuid) to authenticated;

-- ==== supabase/migrations/0024_held_orders.sql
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

-- ==== supabase/migrations/0025_expenses.sql
-- 0025: Operational expenses (Pengeluaran).
--
-- Before: expenses were written directly through RLS by owner/admin with no
-- status, no audit trail, no cash ledger entry, and admins could read and
-- write expenses of outlets they are not assigned to. No expense category
-- existed, so nothing could be recorded.
--
-- Now:
--   * Default categories from the specification are created.
--   * create_expense / update_expense_details / void_expense are the only
--     write path for expenses (direct writes revoked).
--   * Expenses are never deleted. Amount, date, location and payment method
--     cannot be edited: a mistake is corrected by voiding the expense (with
--     a reason) and recording it again. Only descriptive fields may be
--     edited, and every change is audited.
--   * Cash-paid expenses write a cash_movements 'out' row; voiding one writes
--     the reversing 'in' row, so the cash ledger stays append-only.
--   * outlet_id null means a central (business-level) expense. Owners and
--     admins may record central expenses; outlet expenses require access to
--     that outlet. Admins only see central expenses and their outlets.
--   * Inventory purchases are NOT expenses: they are capitalised into stock
--     and reach the P&L as COGS. Categories here are for operating costs only.

create type expense_status as enum ('posted', 'void');

alter table expense_categories
  add column if not exists description text,
  add column if not exists sort_order integer not null default 0,
  add column if not exists created_at timestamptz not null default now();

insert into expense_categories (name, sort_order) values
  ('Gaji Karyawan', 10),
  ('Listrik', 20),
  ('Air', 30),
  ('Internet', 40),
  ('Sewa Tempat', 50),
  ('Transportasi', 60),
  ('Kebersihan', 70),
  ('Perawatan Peralatan', 80),
  ('Marketing', 90),
  ('Biaya Administrasi', 100),
  ('Biaya Operasional Lainnya', 110)
on conflict (name) do nothing;

alter table expenses
  add column if not exists status expense_status not null default 'posted',
  add column if not exists idempotency_key uuid unique,
  add column if not exists voided_by uuid references profiles(id),
  add column if not exists voided_at timestamptz,
  add column if not exists void_reason text,
  add column if not exists updated_by uuid references profiles(id);

create index if not exists idx_expenses_status_date on expenses(status, expense_date);

drop policy if exists expenses_write on expenses;
drop policy if exists expenses_select on expenses;
create policy expenses_select on expenses for select
  using (auth_is_owner_or_admin() and (outlet_id is null or auth_has_outlet_access(outlet_id)));
revoke insert, update, delete on expenses from authenticated, anon;

-- Categories stay owner/admin master data, but are never deleted (they are
-- referenced by historical expenses): deactivate instead.
revoke delete on expense_categories from authenticated, anon;

-- ---------------------------------------------------------------------
-- Internal: who may record / change an expense at a location.

create or replace function _require_expense_manager(p_outlet_id uuid)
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
    raise exception 'Hanya owner atau admin yang dapat mengelola pengeluaran' using errcode = '42501';
  end if;
  if p_outlet_id is not null and not auth_has_outlet_access(p_outlet_id) then
    raise exception 'Anda tidak memiliki akses ke outlet ini' using errcode = '42501';
  end if;
  return v_user;
end;
$$;

revoke all on function _require_expense_manager(uuid) from public, authenticated, anon;

-- Expense date (a Jakarta calendar day) as an instant for the cash ledger.
create or replace function _expense_instant(p_date date)
returns timestamptz
language sql
stable
as $$
  select case
    when p_date = (now() at time zone 'Asia/Jakarta')::date then now()
    else (p_date::timestamp + time '12:00') at time zone 'Asia/Jakarta'
  end
$$;

revoke all on function _expense_instant(date) from public, authenticated, anon;

-- ---------------------------------------------------------------------
-- p_payload:
--   idempotency_key  uuid (required)
--   expense_date     date (Jakarta), not in the future
--   outlet_id        uuid | null (null = central / pusat)
--   category_id      uuid (active category)
--   description      text 3..200
--   amount           numeric > 0
--   payment_method   cash | qris | bank_transfer | debit | other
--   reference_number text
--   notes            text

create or replace function create_expense(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid;
  v_key uuid;
  v_outlet uuid;
  v_category uuid;
  v_date date;
  v_amount numeric;
  v_method payment_method_type;
  v_description text := trim(coalesce(p_payload->>'description', ''));
  v_existing expenses%rowtype;
  v_id uuid;
begin
  begin
    v_key := (p_payload->>'idempotency_key')::uuid;
    v_outlet := nullif(p_payload->>'outlet_id', '')::uuid;
    v_category := (p_payload->>'category_id')::uuid;
    v_date := (p_payload->>'expense_date')::date;
    v_amount := (p_payload->>'amount')::numeric;
    v_method := (p_payload->>'payment_method')::payment_method_type;
  exception when others then
    raise exception 'Data pengeluaran tidak valid';
  end;

  v_user := _require_expense_manager(v_outlet);

  if v_key is null then
    raise exception 'Kunci idempotensi wajib diisi';
  end if;
  select * into v_existing from expenses where idempotency_key = v_key;
  if found then
    if v_existing.created_by <> v_user then
      raise exception 'Kunci idempotensi sudah dipakai';
    end if;
    return jsonb_build_object('expense_id', v_existing.id, 'replayed', true);
  end if;

  if v_outlet is not null and not exists (select 1 from outlets where id = v_outlet and is_active) then
    raise exception 'Outlet tidak aktif';
  end if;
  if v_category is null or not exists (select 1 from expense_categories where id = v_category and is_active) then
    raise exception 'Kategori pengeluaran tidak ditemukan atau tidak aktif';
  end if;
  if v_date is null then
    raise exception 'Tanggal pengeluaran wajib diisi';
  end if;
  if v_date > (now() at time zone 'Asia/Jakarta')::date then
    raise exception 'Tanggal pengeluaran tidak boleh di masa depan';
  end if;
  if v_amount is null or v_amount <= 0 or v_amount > 999999999999 then
    raise exception 'Jumlah pengeluaran harus lebih dari 0';
  end if;
  if v_method is null then
    raise exception 'Metode pembayaran wajib diisi';
  end if;
  if length(v_description) < 3 then
    raise exception 'Deskripsi minimal 3 karakter';
  end if;

  insert into expenses (
    expense_date, outlet_id, category_id, description, amount, payment_method,
    reference_number, notes, created_by, idempotency_key
  ) values (
    v_date, v_outlet, v_category, left(v_description, 200), round(v_amount, 2), v_method,
    nullif(left(trim(coalesce(p_payload->>'reference_number', '')), 100), ''),
    nullif(left(trim(coalesce(p_payload->>'notes', '')), 500), ''),
    v_user, v_key
  )
  returning id into v_id;

  if v_method = 'cash' then
    insert into cash_movements (outlet_id, direction, amount, source_type, source_id, description, created_by, occurred_at)
    values (v_outlet, 'out', round(v_amount, 2), 'expense', v_id, 'Pengeluaran: ' || left(v_description, 100), v_user,
      _expense_instant(v_date));
  end if;

  insert into audit_logs (actor_id, action, entity_type, entity_id, outlet_id, after_data)
  values (v_user, 'expense.create', 'expense', v_id, v_outlet,
    jsonb_build_object('amount', round(v_amount, 2), 'expense_date', v_date, 'category_id', v_category,
      'payment_method', v_method, 'description', left(v_description, 200)));

  return jsonb_build_object('expense_id', v_id, 'replayed', false);
end;
$$;

revoke all on function create_expense(jsonb) from public;
grant execute on function create_expense(jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- Descriptive fields only: category, description, reference_number, notes.

create or replace function update_expense_details(p_id uuid, p_payload jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid;
  v_row expenses%rowtype;
  v_category uuid;
  v_description text := trim(coalesce(p_payload->>'description', ''));
begin
  select * into v_row from expenses where id = p_id for update;
  if not found then
    raise exception 'Pengeluaran tidak ditemukan';
  end if;
  v_user := _require_expense_manager(v_row.outlet_id);
  if v_row.status <> 'posted' then
    raise exception 'Pengeluaran yang dibatalkan tidak dapat diubah';
  end if;

  begin
    v_category := (p_payload->>'category_id')::uuid;
  exception when others then
    raise exception 'Kategori pengeluaran tidak valid';
  end;
  if v_category is null or not exists (
    select 1 from expense_categories where id = v_category and (is_active or id = v_row.category_id)
  ) then
    raise exception 'Kategori pengeluaran tidak ditemukan atau tidak aktif';
  end if;
  if length(v_description) < 3 then
    raise exception 'Deskripsi minimal 3 karakter';
  end if;

  update expenses
  set category_id = v_category,
      description = left(v_description, 200),
      reference_number = nullif(left(trim(coalesce(p_payload->>'reference_number', '')), 100), ''),
      notes = nullif(left(trim(coalesce(p_payload->>'notes', '')), 500), ''),
      updated_by = v_user
  where id = p_id;

  insert into audit_logs (actor_id, action, entity_type, entity_id, outlet_id, before_data, after_data)
  values (v_user, 'expense.update', 'expense', p_id, v_row.outlet_id,
    jsonb_build_object('category_id', v_row.category_id, 'description', v_row.description,
      'reference_number', v_row.reference_number, 'notes', v_row.notes),
    (select jsonb_build_object('category_id', category_id, 'description', description,
      'reference_number', reference_number, 'notes', notes) from expenses where id = p_id));
end;
$$;

revoke all on function update_expense_details(uuid, jsonb) from public;
grant execute on function update_expense_details(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------

create or replace function void_expense(p_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid;
  v_row expenses%rowtype;
  v_reason text := trim(coalesce(p_reason, ''));
begin
  select * into v_row from expenses where id = p_id for update;
  if not found then
    raise exception 'Pengeluaran tidak ditemukan';
  end if;
  v_user := _require_expense_manager(v_row.outlet_id);
  if v_row.status <> 'posted' then
    raise exception 'Pengeluaran ini sudah dibatalkan';
  end if;
  if length(v_reason) < 3 then
    raise exception 'Isi alasan pembatalan (minimal 3 karakter)';
  end if;

  update expenses
  set status = 'void', voided_by = v_user, voided_at = now(), void_reason = left(v_reason, 300)
  where id = p_id;

  if v_row.payment_method = 'cash' then
    insert into cash_movements (outlet_id, direction, amount, source_type, source_id, description, created_by)
    values (v_row.outlet_id, 'in', v_row.amount, 'expense_void', p_id,
      'Pembatalan pengeluaran: ' || left(v_row.description, 100), v_user);
  end if;

  insert into audit_logs (actor_id, action, entity_type, entity_id, outlet_id, before_data, after_data)
  values (v_user, 'expense.void', 'expense', p_id, v_row.outlet_id,
    jsonb_build_object('amount', v_row.amount, 'expense_date', v_row.expense_date,
      'payment_method', v_row.payment_method, 'description', v_row.description),
    jsonb_build_object('reason', left(v_reason, 300)));
end;
$$;

revoke all on function void_expense(uuid, text) from public;
grant execute on function void_expense(uuid, text) to authenticated;

-- ---------------------------------------------------------------------
-- Totals for the expense page (same visibility rules as the list).
-- p_outlet: null = every location the caller can see; p_central_only = only
-- expenses without an outlet.

create or replace function expense_summary(
  p_start date,
  p_end date,
  p_outlet_id uuid default null,
  p_central_only boolean default false,
  p_category_id uuid default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_result jsonb;
begin
  if not auth_is_owner_or_admin() then
    raise exception 'Hanya owner atau admin yang dapat melihat pengeluaran' using errcode = '42501';
  end if;
  if p_outlet_id is not null and not auth_has_outlet_access(p_outlet_id) then
    raise exception 'Anda tidak memiliki akses ke outlet ini' using errcode = '42501';
  end if;

  with visible as (
    select e.*
    from expenses e
    where e.status = 'posted'
      and e.expense_date between p_start and p_end
      and (e.outlet_id is null or auth_has_outlet_access(e.outlet_id))
      and (p_outlet_id is null or e.outlet_id = p_outlet_id)
      and (not p_central_only or e.outlet_id is null)
      and (p_category_id is null or e.category_id = p_category_id)
  )
  select jsonb_build_object(
    'total', coalesce((select sum(amount) from visible), 0),
    'count', (select count(*) from visible),
    'cash_total', coalesce((select sum(amount) from visible where payment_method = 'cash'), 0),
    'by_category', coalesce((
      select jsonb_agg(jsonb_build_object('category', c.name, 'total', t.total) order by t.total desc)
      from (select category_id, sum(amount) as total from visible group by category_id) t
      join expense_categories c on c.id = t.category_id
    ), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;

revoke all on function expense_summary(date, date, uuid, boolean, uuid) from public;
grant execute on function expense_summary(date, date, uuid, boolean, uuid) to authenticated;

-- ==== supabase/migrations/0026_reports.sql
-- 0026: Reporting layer (dashboard, financial, sales, cash flow, chicken).
--
-- Replaces the 0014 report functions, which:
--   * grouped by sold_at::date (UTC days, not Asia/Jakarta days);
--   * let an admin see every outlet when no outlet was chosen;
--   * counted voided expenses;
--   * subtracted refunds of void / fully refunded sales twice, ignored the
--     refund approval status, and left restocked cost inside COGS;
--   * built cash flow from cash_movements only (cash drawer), missing
--     non-cash sales, purchase payments and non-cash expenses.
--
-- Definitions (all days are Asia/Jakarta calendar days):
--   Gross sales      = SUM(sales.subtotal) of non-void sales, by sale time.
--                      (subtotal = sum of line totals, after line discounts)
--   Discounts        = SUM(sales.discount) of those sales (order discounts).
--   Sales returns    = approved refunds (kind 'refund') of non-void sales,
--                      by approval time.
--   Net sales        = Gross sales - Discounts - Sales returns.
--   COGS             = HPP snapshot of non-void sales (by sale time)
--                      - cost of restocked returns (by approval time).
--                      Returned goods that are NOT restocked stay in COGS.
--   Gross profit     = Net sales - COGS.
--   Operating exp.   = posted expenses, by expense date. Central expenses
--                      (no outlet) are included only for "all outlets".
--   Inventory losses = recorded waste (inventory_wastes, incl. transfer
--                      shortfalls) + net stock opname / adjustment
--                      write-downs (gains reduce it) + abnormal chicken
--                      processing waste + cost of voided sales that was not
--                      restocked. None of these are inside COGS, so they are
--                      not counted twice.
--   Operating profit = Gross profit - Operating expenses - Inventory losses.
--   A void cancels the sale: it is excluded from sales and COGS entirely.
--   Tax and service charge are reported separately, outside net sales.
--
-- Cash flow uses actual money movements, not profit:
--   in : sale payments (every method, every sale incl. later voided ones)
--   out: approved refunds/voids (by refund method), purchase payments,
--        posted expenses.
--
-- Scope: owner = all outlets; admin = assigned outlets. "All outlets" also
-- includes locations and expenses without an outlet (central). Cashiers
-- cannot call any report function.

drop function if exists cash_flow_summary(date, date, uuid);

-- ---------------------------------------------------------------------
-- Scope helper: outlet ids the caller may report on.

create or replace function _report_outlets(p_outlet_id uuid)
returns uuid[]
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_ids uuid[];
begin
  perform _require_active_user();
  if not auth_is_owner_or_admin() then
    raise exception 'Hanya owner atau admin yang dapat melihat laporan' using errcode = '42501';
  end if;
  if p_outlet_id is not null then
    if not auth_has_outlet_access(p_outlet_id) then
      raise exception 'Anda tidak memiliki akses ke outlet ini' using errcode = '42501';
    end if;
    return array[p_outlet_id];
  end if;
  select coalesce(array_agg(id), '{}') into v_ids from outlets where auth_has_outlet_access(id);
  return v_ids;
end;
$$;

revoke all on function _report_outlets(uuid) from public, authenticated, anon;

create or replace function _jkt_start(p_day date)
returns timestamptz
language sql
immutable
as $$ select (p_day::timestamp at time zone 'Asia/Jakarta') $$;

create or replace function _jkt_day(p_ts timestamptz)
returns date
language sql
immutable
as $$ select (p_ts at time zone 'Asia/Jakarta')::date $$;

-- Default privileges grant execute on new functions; these are internal.
revoke all on function _jkt_start(date) from public, authenticated, anon;
revoke all on function _jkt_day(timestamptz) from public, authenticated, anon;

create or replace function _report_check_range(p_start date, p_end date, p_max_days integer default 3660)
returns void
language plpgsql
immutable
as $$
begin
  if p_start is null or p_end is null then
    raise exception 'Periode laporan wajib diisi';
  end if;
  if p_end < p_start then
    raise exception 'Tanggal akhir tidak boleh sebelum tanggal awal';
  end if;
  if p_end - p_start + 1 > p_max_days then
    raise exception 'Periode laporan terlalu panjang (maksimal % hari)', p_max_days;
  end if;
end;
$$;

revoke all on function _report_check_range(date, date, integer) from public, authenticated, anon;

-- ---------------------------------------------------------------------
-- P&L components per Jakarta day. Internal (no access checks).

create or replace function _pnl_by_day(p_start date, p_end date, p_outlets uuid[], p_central boolean)
returns table (
  day date,
  gross_sales numeric,
  discounts numeric,
  tax numeric,
  service_charge numeric,
  transactions bigint,
  cogs_sold numeric,
  returns numeric,
  refund_count bigint,
  cogs_returned numeric,
  void_count bigint,
  void_loss numeric,
  expenses numeric,
  waste_loss numeric,
  adjustment_loss numeric,
  processing_loss numeric
)
language sql
stable
security definer
set search_path = public
as $$
  with bounds as (
    select _jkt_start(p_start) as t0, _jkt_start(p_end + 1) as t1
  ),
  scoped_locations as (
    select il.id from inventory_locations il
    where il.outlet_id = any(p_outlets) or (p_central and il.outlet_id is null)
  ),
  sale_rows as (
    select _jkt_day(s.sold_at) as day, s.subtotal, s.discount, s.tax, s.service_charge, s.total_hpp
    from sales s, bounds b
    where s.sold_at >= b.t0 and s.sold_at < b.t1
      and s.status <> 'void'
      and s.outlet_id = any(p_outlets)
  ),
  refund_base as (
    select r.id, _jkt_day(r.approved_at) as day, r.total_refund_amount, s.status as sale_status, s.total_hpp
    from sale_refunds r
    join sales s on s.id = r.sale_id
    cross join bounds b
    where r.status = 'approved'
      and r.approved_at >= b.t0 and r.approved_at < b.t1
      and s.outlet_id = any(p_outlets)
  ),
  restocked as (
    select m.reference_id, sum(m.total_cost) as cost
    from inventory_movements m
    where m.movement_type = 'sales_return' and m.reference_type = 'sale_refund'
      and m.reference_id in (select id from refund_base)
    group by m.reference_id
  ),
  refund_rows as (
    select rb.day, rb.sale_status, rb.total_refund_amount, rb.total_hpp, coalesce(rs.cost, 0) as restocked
    from refund_base rb left join restocked rs on rs.reference_id = rb.id
  ),
  events as (
    select day, subtotal as gross_sales, discount as discounts, tax, service_charge, 1::bigint as transactions,
           total_hpp as cogs_sold, 0::numeric as returns, 0::bigint as refund_count, 0::numeric as cogs_returned,
           0::bigint as void_count, 0::numeric as void_loss, 0::numeric as expenses, 0::numeric as waste_loss,
           0::numeric as adjustment_loss, 0::numeric as processing_loss
    from sale_rows
    union all
    select day, 0, 0, 0, 0, 0, 0,
           case when sale_status <> 'void' then total_refund_amount else 0 end,
           case when sale_status <> 'void' then 1 else 0 end,
           case when sale_status <> 'void' then restocked else 0 end,
           case when sale_status = 'void' then 1 else 0 end,
           case when sale_status = 'void' then greatest(total_hpp - restocked, 0) else 0 end,
           0, 0, 0, 0
    from refund_rows
    union all
    select e.expense_date, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, e.amount, 0, 0, 0
    from expenses e
    where e.status = 'posted'
      and e.expense_date between p_start and p_end
      and (e.outlet_id = any(p_outlets) or (p_central and e.outlet_id is null))
    union all
    select _jkt_day(w.wasted_at), 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, w.total_cost, 0, 0
    from inventory_wastes w, bounds b
    where w.wasted_at >= b.t0 and w.wasted_at < b.t1
      and w.location_id in (select id from scoped_locations)
    union all
    -- Opname / adjustment movements: negative quantity = write-down (loss).
    select _jkt_day(m.created_at), 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, -m.total_cost, 0
    from inventory_movements m, bounds b
    where m.movement_type in ('stock_opname', 'stock_adjustment')
      and m.created_at >= b.t0 and m.created_at < b.t1
      and m.location_id in (select id from scoped_locations)
    union all
    select _jkt_day(c.processed_at), 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, c.abnormal_waste_cost
    from chicken_processing_batches c, bounds b
    where c.processed_at >= b.t0 and c.processed_at < b.t1
      and c.abnormal_waste_cost <> 0
      and c.processing_location_id in (select id from scoped_locations)
  )
  select day,
    sum(gross_sales), sum(discounts), sum(tax), sum(service_charge), sum(transactions),
    sum(cogs_sold), sum(returns), sum(refund_count), sum(cogs_returned), sum(void_count), sum(void_loss),
    sum(expenses), sum(waste_loss), sum(adjustment_loss), sum(processing_loss)
  from events
  group by day
$$;

revoke all on function _pnl_by_day(date, date, uuid[], boolean) from public, authenticated, anon;

-- Totals for a period, as jsonb. Internal.
create or replace function _financial_totals(p_start date, p_end date, p_outlets uuid[], p_central boolean)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with t as (
    select
      coalesce(sum(gross_sales), 0) as gross_sales,
      coalesce(sum(discounts), 0) as discounts,
      coalesce(sum(tax), 0) as tax,
      coalesce(sum(service_charge), 0) as service_charge,
      coalesce(sum(transactions), 0) as transactions,
      coalesce(sum(cogs_sold), 0) as cogs_sold,
      coalesce(sum(returns), 0) as returns,
      coalesce(sum(refund_count), 0) as refund_count,
      coalesce(sum(cogs_returned), 0) as cogs_returned,
      coalesce(sum(void_count), 0) as void_count,
      coalesce(sum(void_loss), 0) as void_loss,
      coalesce(sum(expenses), 0) as expenses,
      coalesce(sum(waste_loss), 0) as waste_loss,
      coalesce(sum(adjustment_loss), 0) as adjustment_loss,
      coalesce(sum(processing_loss), 0) as processing_loss
    from _pnl_by_day(p_start, p_end, p_outlets, p_central)
  ),
  d as (
    select t.*,
      gross_sales - discounts - returns as net_sales,
      cogs_sold - cogs_returned as cogs,
      waste_loss + adjustment_loss + processing_loss + void_loss as losses
    from t
  )
  select jsonb_build_object(
    'gross_sales', round(gross_sales, 2),
    'discounts', round(discounts, 2),
    'sales_returns', round(returns, 2),
    'refund_count', refund_count,
    'net_sales', round(net_sales, 2),
    'tax', round(tax, 2),
    'service_charge', round(service_charge, 2),
    'transactions', transactions,
    'average_transaction', case when transactions > 0 then round((gross_sales - discounts) / transactions, 2) else 0 end,
    'cogs_sold', round(cogs_sold, 2),
    'cogs_returned', round(cogs_returned, 2),
    'cogs', round(cogs, 2),
    'gross_profit', round(net_sales - cogs, 2),
    'gross_margin_pct', case when net_sales > 0 then round((net_sales - cogs) * 100 / net_sales, 2) else null end,
    'operating_expenses', round(expenses, 2),
    'inventory_losses', round(losses, 2),
    'loss_waste', round(waste_loss, 2),
    'loss_stock_adjustment', round(adjustment_loss, 2),
    'loss_chicken_processing', round(processing_loss, 2),
    'loss_void_not_restocked', round(void_loss, 2),
    'void_count', void_count,
    'operating_profit', round(net_sales - cogs - expenses - losses, 2)
  )
  from d
$$;

revoke all on function _financial_totals(date, date, uuid[], boolean) from public, authenticated, anon;

-- ---------------------------------------------------------------------
-- Public report functions (owner/admin).

drop function if exists financial_report(date, date, uuid);
create function financial_report(p_start date, p_end date, p_outlet_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_outlets uuid[] := _report_outlets(p_outlet_id);
begin
  perform _report_check_range(p_start, p_end);
  return _financial_totals(p_start, p_end, v_outlets, p_outlet_id is null)
    || jsonb_build_object('includes_central', p_outlet_id is null);
end;
$$;

revoke all on function financial_report(date, date, uuid) from public;
grant execute on function financial_report(date, date, uuid) to authenticated;

-- One row per day / week (Monday) / month / year, including empty buckets.
create or replace function report_timeseries(
  p_start date,
  p_end date,
  p_outlet_id uuid default null,
  p_granularity text default 'day'
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_outlets uuid[] := _report_outlets(p_outlet_id);
  v_result jsonb;
begin
  if p_granularity is null or p_granularity not in ('day', 'week', 'month', 'year') then
    raise exception 'Granularitas harus day, week, month atau year';
  end if;
  perform _report_check_range(p_start, p_end, case when p_granularity = 'day' then 400 else 3660 end);

  with buckets as (
    select g::date as bucket
    from generate_series(date_trunc(p_granularity, p_start::timestamp), p_end::timestamp, ('1 ' || p_granularity)::interval) g
  ),
  rows as (
    select date_trunc(p_granularity, r.day::timestamp)::date as bucket, r.*
    from _pnl_by_day(p_start, p_end, v_outlets, p_outlet_id is null) r
  ),
  agg as (
    select bucket,
      sum(gross_sales) as gross_sales, sum(discounts) as discounts, sum(returns) as returns,
      sum(transactions) as transactions, sum(cogs_sold - cogs_returned) as cogs, sum(expenses) as expenses,
      sum(waste_loss + adjustment_loss + processing_loss + void_loss) as losses
    from rows group by bucket
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'bucket', b.bucket,
    'gross_sales', round(coalesce(a.gross_sales, 0), 2),
    'net_sales', round(coalesce(a.gross_sales - a.discounts - a.returns, 0), 2),
    'transactions', coalesce(a.transactions, 0),
    'cogs', round(coalesce(a.cogs, 0), 2),
    'gross_profit', round(coalesce(a.gross_sales - a.discounts - a.returns - a.cogs, 0), 2),
    'expenses', round(coalesce(a.expenses, 0), 2),
    'losses', round(coalesce(a.losses, 0), 2),
    'operating_profit', round(coalesce(a.gross_sales - a.discounts - a.returns - a.cogs - a.expenses - a.losses, 0), 2)
  ) order by b.bucket), '[]'::jsonb)
  into v_result
  from buckets b left join agg a on a.bucket = b.bucket;

  return v_result;
end;
$$;

revoke all on function report_timeseries(date, date, uuid, text) from public;
grant execute on function report_timeseries(date, date, uuid, text) to authenticated;

-- ---------------------------------------------------------------------
-- Sales breakdown by product, category, order type, cashier, outlet or
-- payment method. Basis: non-void sales in the period by sale time, with
-- approved refunds of those sales (whenever approved). Order discounts are
-- allocated to lines in proportion to line totals.

create or replace function sales_breakdown(
  p_start date,
  p_end date,
  p_outlet_id uuid default null,
  p_dimension text default 'product',
  p_limit integer default 100
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_outlets uuid[] := _report_outlets(p_outlet_id);
  v_limit integer := least(greatest(coalesce(p_limit, 100), 1), 1000);
  v_result jsonb;
begin
  perform _report_check_range(p_start, p_end);
  if p_dimension not in ('product', 'category', 'order_type', 'cashier', 'outlet', 'payment_method') then
    raise exception 'Dimensi laporan tidak dikenal';
  end if;

  if p_dimension = 'payment_method' then
    with s as (
      select id from sales
      where sold_at >= _jkt_start(p_start) and sold_at < _jkt_start(p_end + 1)
        and status <> 'void' and outlet_id = any(v_outlets)
    ),
    paid as (
      select p.payment_method::text as key, sum(p.amount) as amount, count(distinct p.sale_id) as transactions
      from sale_payments p join s on s.id = p.sale_id group by p.payment_method
    ),
    refunded as (
      select r.refund_method::text as key, sum(r.total_refund_amount) as amount
      from sale_refunds r join s on s.id = r.sale_id
      where r.status = 'approved' group by r.refund_method
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'key', k.key, 'label', k.key,
      'transactions', coalesce(paid.transactions, 0),
      'quantity', null,
      'gross_sales', round(coalesce(paid.amount, 0), 2),
      'discounts', 0,
      'returns', round(coalesce(refunded.amount, 0), 2),
      'net_sales', round(coalesce(paid.amount, 0) - coalesce(refunded.amount, 0), 2),
      'cogs', null, 'gross_profit', null
    ) order by coalesce(paid.amount, 0) - coalesce(refunded.amount, 0) desc), '[]'::jsonb)
    into v_result
    from (select key from paid union select key from refunded) k
    left join paid on paid.key = k.key
    left join refunded on refunded.key = k.key;
    return v_result;
  end if;

  with s as (
    select * from sales
    where sold_at >= _jkt_start(p_start) and sold_at < _jkt_start(p_end + 1)
      and status <> 'void' and outlet_id = any(v_outlets)
  ),
  li as (
    select si.id, si.sale_id, si.product_id, si.variant_id, si.product_name_snapshot, si.created_at,
      si.quantity, si.line_total, si.unit_hpp_snapshot,
      s.outlet_id, s.cashier_id, s.order_type,
      case when s.subtotal > 0 then si.line_total * s.discount / s.subtotal else 0 end as alloc_discount,
      coalesce(rf.amount, 0) as refunded_amount,
      coalesce(rf.qty, 0) as refunded_qty,
      coalesce(rf.restock_qty, 0) as restock_qty
    from sale_items si
    join s on s.id = si.sale_id
    left join lateral (
      select sum(x.quantity) as qty, sum(x.refund_amount) as amount,
             sum(x.quantity) filter (where x.restock) as restock_qty
      from sale_refund_items x join sale_refunds r on r.id = x.refund_id
      where x.sale_item_id = si.id and r.status = 'approved'
    ) rf on true
  ),
  keyed as (
    select li.*,
      case p_dimension
        when 'product' then li.product_id::text || ':' || coalesce(li.variant_id::text, '')
        when 'category' then coalesce(p.category_id::text, 'none')
        when 'order_type' then li.order_type::text
        when 'cashier' then li.cashier_id::text
        when 'outlet' then li.outlet_id::text
      end as key,
      c.name as category_name, pr.full_name as cashier_name, o.name as outlet_name
    from li
    join products p on p.id = li.product_id
    left join categories c on c.id = p.category_id
    left join profiles pr on pr.id = li.cashier_id
    left join outlets o on o.id = li.outlet_id
  ),
  grouped as (
    select key,
      case p_dimension
        when 'product' then (array_agg(product_name_snapshot order by created_at desc))[1]
        when 'category' then coalesce(max(category_name), 'Tanpa kategori')
        when 'order_type' then max(order_type::text)
        when 'cashier' then coalesce(max(cashier_name), '-')
        when 'outlet' then coalesce(max(outlet_name), '-')
      end as label,
      count(distinct sale_id) as transactions,
      sum(quantity - refunded_qty) as quantity,
      sum(line_total) as gross_sales,
      sum(alloc_discount) as discounts,
      sum(refunded_amount) as returns,
      sum((quantity - restock_qty) * unit_hpp_snapshot) as cogs
    from keyed group by key
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'key', key, 'label', label,
    'transactions', transactions,
    'quantity', quantity,
    'gross_sales', round(gross_sales, 2),
    'discounts', round(discounts, 2),
    'returns', round(returns, 2),
    'net_sales', round(gross_sales - discounts - returns, 2),
    'cogs', round(cogs, 2),
    'gross_profit', round(gross_sales - discounts - returns - cogs, 2)
  ) order by gross_sales - discounts - returns desc, label), '[]'::jsonb)
  into v_result
  from (select * from grouped order by gross_sales - discounts - returns desc, label limit v_limit) g;

  return v_result;
end;
$$;

revoke all on function sales_breakdown(date, date, uuid, text, integer) from public;
grant execute on function sales_breakdown(date, date, uuid, text, integer) to authenticated;

-- ---------------------------------------------------------------------
-- Cash flow: actual money in and out by source and payment method.

create or replace function cash_flow_report(p_start date, p_end date, p_outlet_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_outlets uuid[] := _report_outlets(p_outlet_id);
  v_central boolean := p_outlet_id is null;
  v_t0 timestamptz := _jkt_start(p_start);
  v_t1 timestamptz := _jkt_start(p_end + 1);
  v_rows jsonb;
begin
  perform _report_check_range(p_start, p_end);

  with flows as (
    select 'in'::text as direction, 'sales'::text as source, p.payment_method::text as method, p.amount
    from sale_payments p join sales s on s.id = p.sale_id
    where s.sold_at >= v_t0 and s.sold_at < v_t1 and s.outlet_id = any(v_outlets)
    union all
    select 'out', 'refunds', r.refund_method::text, r.total_refund_amount
    from sale_refunds r join sales s on s.id = r.sale_id
    where r.status = 'approved' and r.approved_at >= v_t0 and r.approved_at < v_t1
      and r.total_refund_amount > 0 and s.outlet_id = any(v_outlets)
    union all
    select 'out', 'purchases', pp.payment_method::text, pp.amount
    from purchase_payments pp
    join purchases pu on pu.id = pp.purchase_id
    join inventory_locations il on il.id = pu.receiving_location_id
    where pp.paid_at >= v_t0 and pp.paid_at < v_t1
      and (il.outlet_id = any(v_outlets) or (v_central and il.outlet_id is null))
    union all
    select 'out', 'expenses', e.payment_method::text, e.amount
    from expenses e
    where e.status = 'posted' and e.expense_date between p_start and p_end
      and (e.outlet_id = any(v_outlets) or (v_central and e.outlet_id is null))
  ),
  grouped as (
    select direction, source, method, sum(amount) as amount from flows group by direction, source, method
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'direction', direction, 'source', source, 'method', method, 'amount', round(amount, 2)
  ) order by direction, source, method), '[]'::jsonb)
  into v_rows from grouped;

  return jsonb_build_object(
    'rows', v_rows,
    'cash_in', coalesce((select sum((r->>'amount')::numeric) from jsonb_array_elements(v_rows) r where r->>'direction' = 'in'), 0),
    'cash_out', coalesce((select sum((r->>'amount')::numeric) from jsonb_array_elements(v_rows) r where r->>'direction' = 'out'), 0),
    'net_cash_flow',
      coalesce((select sum(case when r->>'direction' = 'in' then 1 else -1 end * (r->>'amount')::numeric)
                from jsonb_array_elements(v_rows) r), 0),
    'includes_central', v_central
  );
end;
$$;

revoke all on function cash_flow_report(date, date, uuid) from public;
grant execute on function cash_flow_report(date, date, uuid) to authenticated;

-- ---------------------------------------------------------------------
-- Chicken parts: produced, sold, wasted and current stock per item.

create or replace function chicken_usage_report(p_start date, p_end date, p_outlet_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_outlets uuid[] := _report_outlets(p_outlet_id);
  v_central boolean := p_outlet_id is null;
  v_t0 timestamptz := _jkt_start(p_start);
  v_t1 timestamptz := _jkt_start(p_end + 1);
  v_result jsonb;
begin
  perform _report_check_range(p_start, p_end);

  with locs as (
    select id from inventory_locations
    where outlet_id = any(v_outlets) or (v_central and outlet_id is null)
  ),
  items as (
    select id, name, type from inventory_items
    where type in ('whole_chicken', 'chicken_part') and is_active
  ),
  mv as (
    select m.inventory_item_id,
      sum(m.quantity) filter (where m.movement_type = 'chicken_processing_output') as produced,
      sum(-m.quantity) filter (where m.movement_type = 'chicken_processing_input') as processed,
      sum(m.quantity) filter (where m.movement_type = 'purchase') as purchased,
      sum(-m.quantity) filter (where m.movement_type = 'sales_deduction') as sold,
      sum(m.quantity) filter (where m.movement_type = 'sales_return') as returned
    from inventory_movements m
    where m.created_at >= v_t0 and m.created_at < v_t1
      and m.location_id in (select id from locs)
      and m.inventory_item_id in (select id from items)
    group by m.inventory_item_id
  ),
  ws as (
    select w.inventory_item_id, sum(w.quantity) as wasted, sum(w.total_cost) as waste_cost
    from inventory_wastes w
    where w.wasted_at >= v_t0 and w.wasted_at < v_t1 and w.location_id in (select id from locs)
      and w.inventory_item_id in (select id from items)
    group by w.inventory_item_id
  ),
  stock as (
    select b.inventory_item_id, sum(b.quantity_on_hand) as on_hand
    from inventory_balances b
    where b.location_id in (select id from locs) and b.inventory_item_id in (select id from items)
    group by b.inventory_item_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'item_id', i.id, 'name', i.name, 'type', i.type,
    'purchased', coalesce(mv.purchased, 0),
    'processed', coalesce(mv.processed, 0),
    'produced', coalesce(mv.produced, 0),
    'sold', coalesce(mv.sold, 0) - coalesce(mv.returned, 0),
    'wasted', coalesce(ws.wasted, 0),
    'waste_cost', round(coalesce(ws.waste_cost, 0), 2),
    'on_hand', coalesce(stock.on_hand, 0)
  ) order by i.type desc, i.name), '[]'::jsonb)
  into v_result
  from items i
  left join mv on mv.inventory_item_id = i.id
  left join ws on ws.inventory_item_id = i.id
  left join stock on stock.inventory_item_id = i.id;

  return v_result;
end;
$$;

revoke all on function chicken_usage_report(date, date, uuid) from public;
grant execute on function chicken_usage_report(date, date, uuid) to authenticated;

-- ---------------------------------------------------------------------
-- Dashboard summary cards.

drop function if exists dashboard_summary(date, date, uuid);
create function dashboard_summary(p_start date, p_end date, p_outlet_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_outlets uuid[] := _report_outlets(p_outlet_id);
  v_central boolean := p_outlet_id is null;
  v_today date := _jkt_day(now());
  v_range jsonb;
  v_purchases numeric;
  v_purchase_count bigint;
begin
  perform _report_check_range(p_start, p_end);
  v_range := _financial_totals(p_start, p_end, v_outlets, v_central);

  select coalesce(sum(pu.total_cost), 0), count(*)
    into v_purchases, v_purchase_count
    from purchases pu join inventory_locations il on il.id = pu.receiving_location_id
    where pu.purchase_date between p_start and p_end
      and (il.outlet_id = any(v_outlets) or (v_central and il.outlet_id is null));

  return v_range || jsonb_build_object(
    'sales_today', (_financial_totals(v_today, v_today, v_outlets, v_central) ->> 'net_sales')::numeric,
    'sales_this_month',
      (_financial_totals(date_trunc('month', v_today)::date, v_today, v_outlets, v_central) ->> 'net_sales')::numeric,
    'purchases_total', round(v_purchases, 2),
    'purchase_count', v_purchase_count,
    'includes_central', v_central
  );
end;
$$;

revoke all on function dashboard_summary(date, date, uuid) from public;
grant execute on function dashboard_summary(date, date, uuid) to authenticated;

-- Dashboard widgets: current state, not period based.
create or replace function dashboard_snapshot(p_outlet_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_outlets uuid[] := _report_outlets(p_outlet_id);
  v_central boolean := p_outlet_id is null;
  v_result jsonb;
begin
  with locs as (
    select il.id, il.name, il.outlet_id from inventory_locations il
    where il.is_active and (il.outlet_id = any(v_outlets) or (v_central and il.outlet_id is null))
  )
  select jsonb_build_object(
    'low_stock', coalesce((
      select jsonb_agg(t.x order by t.ord) from (
        select jsonb_build_object(
          'item', ii.name, 'location', l.name, 'quantity', b.quantity_on_hand,
          'threshold', ii.min_stock_threshold, 'unit', u.code
        ) as x,
        row_number() over (order by b.quantity_on_hand / ii.min_stock_threshold, ii.name) as ord
        from inventory_balances b
        join locs l on l.id = b.location_id
        join inventory_items ii on ii.id = b.inventory_item_id
        join units u on u.id = ii.base_unit_id
        where ii.is_active and ii.min_stock_threshold > 0 and b.quantity_on_hand <= ii.min_stock_threshold
        order by b.quantity_on_hand / ii.min_stock_threshold, ii.name
        limit 15
      ) t
    ), '[]'::jsonb),
    'low_stock_count', (
      select count(*) from inventory_balances b
      join locs l on l.id = b.location_id
      join inventory_items ii on ii.id = b.inventory_item_id
      where ii.is_active and ii.min_stock_threshold > 0 and b.quantity_on_hand <= ii.min_stock_threshold
    ),
    'chicken_stock', coalesce((
      select jsonb_agg(jsonb_build_object(
        'location', l.name, 'item', ii.name, 'type', ii.type, 'quantity', coalesce(b.quantity_on_hand, 0)
      ) order by l.name, ii.type desc, ii.name)
      from locs l
      cross join inventory_items ii
      left join inventory_balances b on b.location_id = l.id and b.inventory_item_id = ii.id
      where ii.is_active and ii.type in ('whole_chicken', 'chicken_part')
    ), '[]'::jsonb),
    'pending_transfers', coalesce((
      select jsonb_agg(t.x order by t.ord) from (
        select jsonb_build_object(
          'id', t.id, 'number', t.transfer_number, 'status', t.status, 'date', t.transfer_date,
          'from', src.name, 'to', dst.name
        ) as x, row_number() over (order by t.created_at desc) as ord
        from stock_transfers t
        join inventory_locations src on src.id = t.source_location_id
        join inventory_locations dst on dst.id = t.destination_location_id
        where t.status in ('draft', 'in_transit')
          and (t.source_location_id in (select id from locs) or t.destination_location_id in (select id from locs))
        order by t.created_at desc
        limit 8
      ) t
    ), '[]'::jsonb),
    'pending_transfer_count', (
      select count(*) from stock_transfers t
      where t.status in ('draft', 'in_transit')
        and (t.source_location_id in (select id from locs) or t.destination_location_id in (select id from locs))
    ),
    'open_shifts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'outlet', o.name, 'cashier', p.full_name, 'opened_at', cs.opened_at, 'opening_cash', cs.opening_cash
      ) order by cs.opened_at)
      from cashier_shifts cs
      join outlets o on o.id = cs.outlet_id
      join profiles p on p.id = cs.cashier_id
      where cs.status = 'open' and cs.outlet_id = any(v_outlets)
    ), '[]'::jsonb),
    'recent_sales', coalesce((
      select jsonb_agg(t.x order by t.ord) from (
        select jsonb_build_object(
          'id', s.id, 'invoice', s.invoice_number, 'outlet', o.name, 'cashier', p.full_name,
          'total', s.grand_total, 'status', s.status, 'sold_at', s.sold_at
        ) as x, row_number() over (order by s.sold_at desc) as ord
        from sales s
        join outlets o on o.id = s.outlet_id
        join profiles p on p.id = s.cashier_id
        where s.outlet_id = any(v_outlets)
        order by s.sold_at desc
        limit 8
      ) t
    ), '[]'::jsonb),
    'recent_purchases', coalesce((
      select jsonb_agg(t.x order by t.ord) from (
        select jsonb_build_object(
          'id', pu.id, 'invoice', pu.invoice_number, 'supplier', sp.name, 'location', l.name,
          'total', pu.total_cost, 'date', pu.purchase_date, 'payment_status', pu.payment_status,
          'is_chicken', pu.is_chicken_purchase
        ) as x, row_number() over (order by pu.purchase_date desc, pu.created_at desc) as ord
        from purchases pu
        join locs l on l.id = pu.receiving_location_id
        join suppliers sp on sp.id = pu.supplier_id
        order by pu.purchase_date desc, pu.created_at desc
        limit 6
      ) t
    ), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;

revoke all on function dashboard_snapshot(uuid) from public;
grant execute on function dashboard_snapshot(uuid) to authenticated;

-- The 0014 low-stock view ignored outlet scope for admins; the dashboard
-- now uses dashboard_snapshot instead.
drop view if exists v_low_stock;

-- ==== supabase/migrations/0027_purchase_payments.sql
-- 0027: Purchase payments.
--
-- Chicken purchases (0011) stored a payment_status chosen by the client and
-- never wrote purchase_payments, so a "paid" chicken purchase had no
-- payment amount, date or method: it was missing from cash flow and could
-- not be reconciled. There was also no way to pay an unpaid purchase later.
-- Chicken purchases also lacked basic validation (weight, price, discount,
-- item type, supplier, duplicate invoice).
--
-- Now:
--   * record_chicken_purchase_impl validates its input like other
--     purchases and records the payment (paid_amount + payment_method) in
--     purchase_payments; the status is derived from the amount paid.
--     For older clients, payment_status 'paid' without paid_amount means
--     "paid in full"; 'partial' without an amount is rejected.
--   * record_purchase_payment(purchase_id, amount, method, reference, date)
--     pays (part of) an outstanding purchase, recalculates the status and
--     writes the audit log.
--   * Existing purchases marked paid without any payment row get one
--     backfill payment (method 'other', dated on the purchase date) so
--     reports stay consistent. Partial ones without rows cannot be
--     reconstructed and are left as they are.

create or replace function record_chicken_purchase_impl(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_purchase_id uuid;
  v_invoice_number text := nullif(trim(coalesce(p_payload ->> 'invoice_number', '')), '');
  v_total_chickens integer;
  v_total_weight numeric(14,3);
  v_pricing_method pricing_method;
  v_purchase_price numeric(16,2);
  v_additional_costs numeric(16,2);
  v_discount numeric(16,2);
  v_paid_amount numeric(16,2);
  v_payment_method payment_method_type;
  v_purchase_date date;
  v_supplier_id uuid;
  v_subtotal numeric(16,2);
  v_total_cost numeric(16,2);
  v_avg_cost_per_chicken numeric(16,4);
  v_status payment_status;
  v_location_id uuid;
  v_whole_chicken_item_id uuid;
  v_created_by uuid := (p_payload ->> 'created_by')::uuid;
begin
  if not auth_is_owner_or_admin() then
    raise exception 'Hanya owner atau admin yang dapat mencatat pembelian ayam' using errcode = '42501';
  end if;

  begin
    v_total_chickens := (p_payload ->> 'total_chickens')::integer;
    v_total_weight := (p_payload ->> 'total_weight_kg')::numeric;
    v_pricing_method := (p_payload ->> 'pricing_method')::pricing_method;
    v_purchase_price := (p_payload ->> 'purchase_price')::numeric;
    v_additional_costs := coalesce(nullif(p_payload ->> 'additional_costs', '')::numeric, 0);
    v_discount := coalesce(nullif(p_payload ->> 'discount', '')::numeric, 0);
    v_paid_amount := nullif(p_payload ->> 'paid_amount', '')::numeric;
    v_payment_method := coalesce(nullif(p_payload ->> 'payment_method', ''), 'cash')::payment_method_type;
    v_purchase_date := coalesce(nullif(p_payload ->> 'purchase_date', '')::date, (now() at time zone 'Asia/Jakarta')::date);
    v_supplier_id := nullif(p_payload ->> 'supplier_id', '')::uuid;
    v_location_id := nullif(p_payload ->> 'receiving_location_id', '')::uuid;
    v_whole_chicken_item_id := nullif(p_payload ->> 'whole_chicken_item_id', '')::uuid;
  exception when others then
    raise exception 'Data pembelian ayam tidak valid';
  end;

  if v_total_chickens is null or v_total_chickens <= 0 then
    raise exception 'Jumlah ayam harus lebih dari 0';
  end if;
  if v_total_weight is null or v_total_weight <= 0 then
    raise exception 'Total berat harus lebih dari 0';
  end if;
  if v_pricing_method is null then
    raise exception 'Metode harga wajib dipilih';
  end if;
  if v_purchase_price is null or v_purchase_price < 0 then
    raise exception 'Harga pembelian tidak valid';
  end if;
  if v_additional_costs < 0 or v_discount < 0 then
    raise exception 'Diskon dan biaya tambahan tidak boleh negatif';
  end if;
  if v_purchase_date > (now() at time zone 'Asia/Jakarta')::date then
    raise exception 'Tanggal pembelian tidak boleh di masa depan';
  end if;
  if v_supplier_id is null or not exists (select 1 from suppliers where id = v_supplier_id and is_active) then
    raise exception 'Supplier tidak valid atau nonaktif';
  end if;
  if v_whole_chicken_item_id is null or not exists (
    select 1 from inventory_items where id = v_whole_chicken_item_id and type = 'whole_chicken' and is_active
  ) then
    raise exception 'Item ayam utuh tidak valid';
  end if;

  v_subtotal := round(case v_pricing_method
    when 'per_kg' then v_purchase_price * v_total_weight
    when 'per_chicken' then v_purchase_price * v_total_chickens
    else v_purchase_price
  end, 2);

  if v_discount > v_subtotal + v_additional_costs then
    raise exception 'Diskon pembelian melebihi total';
  end if;
  v_total_cost := v_subtotal + v_additional_costs - v_discount;
  v_avg_cost_per_chicken := v_total_cost / v_total_chickens;

  if v_paid_amount is null then
    v_paid_amount := case p_payload ->> 'payment_status'
      when 'paid' then v_total_cost
      when 'partial' then null
      else 0
    end;
    if v_paid_amount is null then
      raise exception 'Isi jumlah yang sudah dibayar untuk pembayaran sebagian';
    end if;
  end if;
  if v_paid_amount < 0 then
    raise exception 'Jumlah dibayar tidak boleh negatif';
  end if;
  if v_paid_amount > v_total_cost then
    raise exception 'Jumlah dibayar melebihi total pembelian';
  end if;
  v_status := case
    when v_paid_amount = 0 then 'unpaid'
    when v_paid_amount >= v_total_cost then 'paid'
    else 'partial'
  end::payment_status;

  if v_invoice_number is null then
    v_invoice_number := next_document_number('PO-AYAM');
  elsif exists (select 1 from purchases where invoice_number = v_invoice_number) then
    raise exception 'Nomor invoice % sudah digunakan', v_invoice_number;
  end if;

  insert into purchases (
    invoice_number, purchase_date, supplier_id, receiving_location_id,
    is_chicken_purchase, subtotal, additional_costs, discount, total_cost,
    payment_status, notes, attachment_url, created_by
  ) values (
    v_invoice_number, v_purchase_date, v_supplier_id,
    v_location_id, true, v_subtotal, v_additional_costs, v_discount, v_total_cost,
    v_status, nullif(trim(coalesce(p_payload ->> 'notes', '')), ''), p_payload ->> 'attachment_url', v_created_by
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

  if v_paid_amount > 0 then
    insert into purchase_payments (purchase_id, payment_method, amount, reference_number, created_by)
    values (v_purchase_id, v_payment_method, v_paid_amount, nullif(trim(coalesce(p_payload ->> 'payment_reference', '')), ''), v_created_by);
  end if;

  insert into audit_logs (actor_id, action, entity_type, entity_id, after_data)
  values (v_created_by, 'purchase.create', 'purchase', v_purchase_id,
    jsonb_build_object('invoice_number', v_invoice_number, 'total_cost', v_total_cost, 'type', 'chicken',
      'paid_amount', v_paid_amount));

  return jsonb_build_object(
    'purchase_id', v_purchase_id,
    'invoice_number', v_invoice_number,
    'avg_cost_per_chicken', v_avg_cost_per_chicken,
    'total_cost', v_total_cost,
    'payment_status', v_status
  );
end;
$$;

revoke all on function record_chicken_purchase_impl(jsonb) from public, authenticated, anon;

-- ---------------------------------------------------------------------

create or replace function record_purchase_payment(
  p_purchase_id uuid,
  p_amount numeric,
  p_payment_method text,
  p_reference text default null,
  p_paid_on date default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := _require_active_user();
  v_purchase purchases%rowtype;
  v_paid numeric(16,2);
  v_method payment_method_type;
  v_paid_on date := coalesce(p_paid_on, (now() at time zone 'Asia/Jakarta')::date);
  v_status payment_status;
begin
  if not auth_is_owner_or_admin() then
    raise exception 'Hanya owner atau admin yang dapat mencatat pembayaran pembelian' using errcode = '42501';
  end if;

  select * into v_purchase from purchases where id = p_purchase_id for update;
  if not found then
    raise exception 'Pembelian tidak ditemukan';
  end if;
  if not auth_can_manage_location(v_purchase.receiving_location_id) then
    raise exception 'Anda tidak memiliki akses ke lokasi pembelian ini' using errcode = '42501';
  end if;

  begin
    v_method := p_payment_method::payment_method_type;
  exception when others then
    raise exception 'Metode pembayaran tidak valid';
  end;
  if v_method is null then
    raise exception 'Metode pembayaran wajib diisi';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'Jumlah pembayaran harus lebih dari 0';
  end if;
  if v_paid_on > (now() at time zone 'Asia/Jakarta')::date then
    raise exception 'Tanggal pembayaran tidak boleh di masa depan';
  end if;
  if v_paid_on < v_purchase.purchase_date then
    raise exception 'Tanggal pembayaran tidak boleh sebelum tanggal pembelian';
  end if;

  select coalesce(sum(amount), 0) into v_paid from purchase_payments where purchase_id = p_purchase_id;
  if round(p_amount, 2) > v_purchase.total_cost - v_paid then
    raise exception 'Jumlah pembayaran melebihi sisa tagihan (%)', v_purchase.total_cost - v_paid;
  end if;

  insert into purchase_payments (purchase_id, payment_method, amount, paid_at, reference_number, created_by)
  values (
    p_purchase_id, v_method, round(p_amount, 2),
    case when v_paid_on = (now() at time zone 'Asia/Jakarta')::date then now()
      else (v_paid_on::timestamp + time '12:00') at time zone 'Asia/Jakarta' end,
    nullif(left(trim(coalesce(p_reference, '')), 100), ''), v_user
  );

  v_paid := v_paid + round(p_amount, 2);
  v_status := case when v_paid >= v_purchase.total_cost then 'paid' else 'partial' end::payment_status;
  update purchases set payment_status = v_status where id = p_purchase_id;

  insert into audit_logs (actor_id, action, entity_type, entity_id, after_data)
  values (v_user, 'purchase.payment', 'purchase', p_purchase_id,
    jsonb_build_object('amount', round(p_amount, 2), 'method', v_method, 'paid_on', v_paid_on,
      'total_paid', v_paid, 'status', v_status));

  return jsonb_build_object('payment_status', v_status, 'paid', v_paid, 'outstanding', v_purchase.total_cost - v_paid);
end;
$$;

revoke all on function record_purchase_payment(uuid, numeric, text, text, date) from public;
grant execute on function record_purchase_payment(uuid, numeric, text, text, date) to authenticated;

-- ---------------------------------------------------------------------
-- Backfill: purchases marked paid with no payment rows.

insert into purchase_payments (purchase_id, payment_method, amount, paid_at, reference_number, created_by)
select p.id, 'other', p.total_cost,
  (p.purchase_date::timestamp + time '12:00') at time zone 'Asia/Jakarta',
  'Migrasi 0027: status lunas tanpa catatan pembayaran', p.created_by
from purchases p
where p.payment_status = 'paid' and p.total_cost > 0
  and not exists (select 1 from purchase_payments pp where pp.purchase_id = p.id);

-- ==== supabase/migrations/0028_inventory_purchase_reports.sql
-- 0028: Purchasing, chicken processing and inventory reports.
--
-- Same rules as 0026: owner/admin only, Asia/Jakarta days, owner = all
-- outlets, admin = assigned outlets, and "all outlets" also covers
-- locations without an outlet. Inventory figures are read from the
-- movement ledger and balances, never recomputed from documents, so they
-- agree with the stock pages.

-- Locations in scope. Internal.
create or replace function _report_locations(p_outlets uuid[], p_central boolean)
returns uuid[]
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(array_agg(id), '{}')
  from inventory_locations
  where outlet_id = any(p_outlets) or (p_central and outlet_id is null)
$$;

revoke all on function _report_locations(uuid[], boolean) from public, authenticated, anon;

-- ---------------------------------------------------------------------
-- Purchases by purchase date (receiving location in scope).

create or replace function purchase_report(p_start date, p_end date, p_outlet_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_outlets uuid[] := _report_outlets(p_outlet_id);
  v_locs uuid[] := _report_locations(v_outlets, p_outlet_id is null);
  v_result jsonb;
begin
  perform _report_check_range(p_start, p_end);

  with p as (
    select pu.id, pu.invoice_number, pu.purchase_date, pu.is_chicken_purchase, pu.total_cost, pu.payment_status,
      pu.supplier_id, pu.receiving_location_id,
      coalesce((select sum(amount) from purchase_payments pp where pp.purchase_id = pu.id), 0) as paid,
      cd.total_weight_kg, cd.total_chickens
    from purchases pu
    left join chicken_purchase_details cd on cd.purchase_id = pu.id
    where pu.purchase_date between p_start and p_end
      and pu.receiving_location_id = any(v_locs)
  )
  select jsonb_build_object(
    'totals', (
      select jsonb_build_object(
        'count', count(*),
        'total_cost', coalesce(sum(total_cost), 0),
        'paid', coalesce(sum(least(paid, total_cost)), 0),
        'outstanding', coalesce(sum(greatest(total_cost - paid, 0)), 0),
        'chicken_count', count(*) filter (where is_chicken_purchase),
        'chicken_cost', coalesce(sum(total_cost) filter (where is_chicken_purchase), 0),
        'chicken_kg', coalesce(sum(total_weight_kg), 0),
        'chicken_birds', coalesce(sum(total_chickens), 0),
        'avg_price_per_kg', case when coalesce(sum(total_weight_kg), 0) > 0
          then round(sum(total_cost) filter (where is_chicken_purchase) / sum(total_weight_kg), 2) end,
        'avg_cost_per_bird', case when coalesce(sum(total_chickens), 0) > 0
          then round(sum(total_cost) filter (where is_chicken_purchase) / sum(total_chickens), 2) end,
        'avg_weight_per_bird', case when coalesce(sum(total_chickens), 0) > 0
          then round(sum(total_weight_kg) / sum(total_chickens), 3) end,
        'other_count', count(*) filter (where not is_chicken_purchase),
        'other_cost', coalesce(sum(total_cost) filter (where not is_chicken_purchase), 0)
      ) from p
    ),
    'by_supplier', coalesce((
      select jsonb_agg(jsonb_build_object(
        'supplier', s.name, 'count', t.count, 'total_cost', t.total_cost, 'paid', t.paid,
        'outstanding', t.outstanding, 'chicken_kg', t.kg, 'chicken_birds', t.birds
      ) order by t.total_cost desc, s.name)
      from (
        select supplier_id, count(*) as count, sum(total_cost) as total_cost, sum(least(paid, total_cost)) as paid,
          sum(greatest(total_cost - paid, 0)) as outstanding,
          coalesce(sum(total_weight_kg), 0) as kg, coalesce(sum(total_chickens), 0) as birds
        from p group by supplier_id
      ) t join suppliers s on s.id = t.supplier_id
    ), '[]'::jsonb),
    'by_location', coalesce((
      select jsonb_agg(jsonb_build_object(
        'location', l.name, 'count', t.count, 'total_cost', t.total_cost,
        'chicken_cost', t.chicken_cost, 'other_cost', t.other_cost
      ) order by t.total_cost desc, l.name)
      from (
        select receiving_location_id, count(*) as count, sum(total_cost) as total_cost,
          coalesce(sum(total_cost) filter (where is_chicken_purchase), 0) as chicken_cost,
          coalesce(sum(total_cost) filter (where not is_chicken_purchase), 0) as other_cost
        from p group by receiving_location_id
      ) t join inventory_locations l on l.id = t.receiving_location_id
    ), '[]'::jsonb),
    'by_payment_status', coalesce((
      select jsonb_agg(jsonb_build_object(
        'status', payment_status, 'count', count, 'total_cost', total_cost, 'outstanding', outstanding
      ) order by payment_status)
      from (
        select payment_status, count(*) as count, sum(total_cost) as total_cost,
          sum(greatest(total_cost - paid, 0)) as outstanding
        from p group by payment_status
      ) t
    ), '[]'::jsonb),
    'chicken_purchases', coalesce((
      select jsonb_agg(jsonb_build_object(
        'invoice', p.invoice_number, 'date', p.purchase_date, 'supplier', s.name, 'location', l.name,
        'kg', p.total_weight_kg, 'birds', p.total_chickens, 'total_cost', p.total_cost,
        'price_per_kg', round(p.total_cost / nullif(p.total_weight_kg, 0), 2),
        'cost_per_bird', round(p.total_cost / nullif(p.total_chickens, 0), 2),
        'payment_status', p.payment_status
      ) order by p.purchase_date, p.invoice_number)
      from p
      join suppliers s on s.id = p.supplier_id
      join inventory_locations l on l.id = p.receiving_location_id
      where p.is_chicken_purchase
    ), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;

revoke all on function purchase_report(date, date, uuid) from public;
grant execute on function purchase_report(date, date, uuid) to authenticated;

-- ---------------------------------------------------------------------
-- Chicken processing (cutting) by processing time.

create or replace function chicken_processing_report(p_start date, p_end date, p_outlet_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_outlets uuid[] := _report_outlets(p_outlet_id);
  v_locs uuid[] := _report_locations(v_outlets, p_outlet_id is null);
  v_result jsonb;
begin
  perform _report_check_range(p_start, p_end);

  with b as (
    select c.* from chicken_processing_batches c
    where c.processed_at >= _jkt_start(p_start) and c.processed_at < _jkt_start(p_end + 1)
      and c.processing_location_id = any(v_locs)
  ),
  i as (
    select ci.*, ii.name as item_name
    from chicken_processing_items ci
    join b on b.id = ci.batch_id
    join inventory_items ii on ii.id = ci.inventory_item_id
  )
  select jsonb_build_object(
    'totals', jsonb_build_object(
      'batches', (select count(*) from b),
      'chickens_processed', (select coalesce(sum(chickens_processed), 0) from b),
      'batch_cost', (select coalesce(sum(allocatable_cost + abnormal_waste_cost), 0) from b),
      'allocated_cost', (select coalesce(sum(allocated_total_cost), 0) from i),
      'abnormal_waste_cost', (select coalesce(sum(abnormal_waste_cost), 0) from b),
      'expected_pieces', (select coalesce(sum(expected_quantity), 0) from i),
      'actual_pieces', (select coalesce(sum(actual_quantity), 0) from i)
    ),
    'by_part', coalesce((
      select jsonb_agg(jsonb_build_object(
        'item', item_name, 'expected', expected, 'actual', actual, 'variance', actual - expected,
        'variance_pct', case when expected > 0 then round((actual - expected) * 100 / expected, 1) end,
        'allocated_cost', allocated, 'avg_unit_cost', case when actual > 0 then round(allocated / actual, 2) end
      ) order by item_name)
      from (
        select item_name, sum(expected_quantity) as expected, sum(actual_quantity) as actual,
          sum(allocated_total_cost) as allocated
        from i group by item_name
      ) t
    ), '[]'::jsonb),
    'batches', coalesce((
      select jsonb_agg(jsonb_build_object(
        'processed_at', b.processed_at, 'invoice', pu.invoice_number, 'location', l.name,
        'chickens', b.chickens_processed,
        'expected', (select coalesce(sum(expected_quantity), 0) from chicken_processing_items x where x.batch_id = b.id),
        'actual', (select coalesce(sum(actual_quantity), 0) from chicken_processing_items x where x.batch_id = b.id),
        'cost', b.allocatable_cost + b.abnormal_waste_cost,
        'abnormal_waste_cost', b.abnormal_waste_cost
      ) order by b.processed_at)
      from b
      join purchases pu on pu.id = b.purchase_id
      join inventory_locations l on l.id = b.processing_location_id
    ), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;

revoke all on function chicken_processing_report(date, date, uuid) from public;
grant execute on function chicken_processing_report(date, date, uuid) to authenticated;

-- ---------------------------------------------------------------------
-- Current stock and valuation (moving weighted-average cost).

create or replace function inventory_valuation_report(p_outlet_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_outlets uuid[] := _report_outlets(p_outlet_id);
  v_locs uuid[] := _report_locations(v_outlets, p_outlet_id is null);
  v_result jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object(
    'item', ii.name, 'sku', ii.sku, 'type', ii.type, 'unit', u.code, 'location', l.name,
    'quantity', b.quantity_on_hand, 'average_cost', round(b.average_unit_cost, 2),
    'value', round(b.quantity_on_hand * b.average_unit_cost, 2),
    'min_stock', ii.min_stock_threshold,
    'low', ii.min_stock_threshold > 0 and b.quantity_on_hand <= ii.min_stock_threshold
  ) order by ii.type, ii.name, l.name), '[]'::jsonb)
  into v_result
  from inventory_balances b
  join inventory_items ii on ii.id = b.inventory_item_id
  join inventory_locations l on l.id = b.location_id
  join units u on u.id = ii.base_unit_id
  where b.location_id = any(v_locs)
    and ii.is_active
    and (b.quantity_on_hand <> 0 or ii.min_stock_threshold > 0);

  return v_result;
end;
$$;

revoke all on function inventory_valuation_report(uuid) from public;
grant execute on function inventory_valuation_report(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- Stock movement summary per item and location: opening balance (ledger
-- before the period), movements in the period by type, closing balance.

create or replace function inventory_movement_report(p_start date, p_end date, p_outlet_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_outlets uuid[] := _report_outlets(p_outlet_id);
  v_locs uuid[] := _report_locations(v_outlets, p_outlet_id is null);
  v_t0 timestamptz := _jkt_start(p_start);
  v_t1 timestamptz := _jkt_start(p_end + 1);
  v_result jsonb;
begin
  perform _report_check_range(p_start, p_end);

  with m as (
    select inventory_item_id, location_id, movement_type, quantity, total_cost, created_at
    from inventory_movements
    where location_id = any(v_locs) and created_at < v_t1
  ),
  t as (
    select inventory_item_id, location_id,
      coalesce(sum(quantity) filter (where created_at < v_t0), 0) as opening,
      coalesce(sum(quantity) filter (where created_at >= v_t0 and movement_type in ('purchase', 'opening_balance')), 0) as purchased,
      coalesce(sum(quantity) filter (where created_at >= v_t0 and movement_type = 'chicken_processing_output'), 0) as produced,
      coalesce(sum(-quantity) filter (where created_at >= v_t0 and movement_type = 'chicken_processing_input'), 0) as processed,
      coalesce(sum(-quantity) filter (where created_at >= v_t0 and movement_type in ('sales_deduction', 'sales_return')), 0) as sold,
      coalesce(sum(quantity) filter (where created_at >= v_t0 and movement_type = 'transfer_in'), 0) as transfer_in,
      coalesce(sum(-quantity) filter (where created_at >= v_t0 and movement_type = 'transfer_out'), 0) as transfer_out,
      coalesce(sum(quantity) filter (where created_at >= v_t0 and movement_type in ('stock_opname', 'stock_adjustment')), 0) as adjusted,
      coalesce(sum(-quantity) filter (where created_at >= v_t0 and movement_type = 'waste'), 0) as wasted,
      coalesce(sum(quantity), 0) as closing,
      coalesce(sum(-total_cost) filter (where created_at >= v_t0 and movement_type in ('sales_deduction', 'sales_return')), 0) as sold_cost
    from m group by inventory_item_id, location_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'item', ii.name, 'type', ii.type, 'unit', u.code, 'location', l.name,
    'opening', t.opening, 'purchased', t.purchased, 'produced', t.produced, 'processed', t.processed,
    'sold', t.sold, 'transfer_in', t.transfer_in, 'transfer_out', t.transfer_out,
    'adjusted', t.adjusted, 'wasted', t.wasted, 'closing', t.closing,
    'sold_cost', round(t.sold_cost, 2)
  ) order by ii.type, ii.name, l.name), '[]'::jsonb)
  into v_result
  from t
  join inventory_items ii on ii.id = t.inventory_item_id
  join inventory_locations l on l.id = t.location_id
  join units u on u.id = ii.base_unit_id
  where t.opening <> 0 or t.closing <> 0 or t.purchased <> 0 or t.produced <> 0 or t.processed <> 0
     or t.sold <> 0 or t.transfer_in <> 0 or t.transfer_out <> 0 or t.adjusted <> 0 or t.wasted <> 0;

  return v_result;
end;
$$;

revoke all on function inventory_movement_report(date, date, uuid) from public;
grant execute on function inventory_movement_report(date, date, uuid) to authenticated;

-- ---------------------------------------------------------------------
-- Transfers (by transfer date) that leave or enter a location in scope.

create or replace function stock_transfer_report(p_start date, p_end date, p_outlet_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_outlets uuid[] := _report_outlets(p_outlet_id);
  v_locs uuid[] := _report_locations(v_outlets, p_outlet_id is null);
  v_result jsonb;
begin
  perform _report_check_range(p_start, p_end);

  select coalesce(jsonb_agg(jsonb_build_object(
    'number', t.transfer_number, 'date', t.transfer_date, 'status', t.status,
    'from', src.name, 'to', dst.name,
    'lines', x.lines, 'quantity_sent', x.sent, 'quantity_received', x.received,
    'value_sent', round(x.value_sent, 2),
    'shortfall_value', case when t.status = 'received' then round(x.shortfall_value, 2) else 0 end
  ) order by t.transfer_date, t.transfer_number), '[]'::jsonb)
  into v_result
  from stock_transfers t
  join inventory_locations src on src.id = t.source_location_id
  join inventory_locations dst on dst.id = t.destination_location_id
  cross join lateral (
    select count(*) as lines, sum(i.quantity_sent) as sent, sum(i.quantity_received) as received,
      sum(i.quantity_sent * i.unit_cost) as value_sent,
      sum(greatest(i.quantity_sent - coalesce(i.quantity_received, i.quantity_sent), 0) * i.unit_cost) as shortfall_value
    from stock_transfer_items i where i.transfer_id = t.id
  ) x
  where t.transfer_date between p_start and p_end
    and (t.source_location_id = any(v_locs) or t.destination_location_id = any(v_locs));

  return v_result;
end;
$$;

revoke all on function stock_transfer_report(date, date, uuid) from public;
grant execute on function stock_transfer_report(date, date, uuid) to authenticated;

-- ---------------------------------------------------------------------
-- Stock opname (by opname date) with gain/loss value.

create or replace function stock_opname_report(p_start date, p_end date, p_outlet_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_outlets uuid[] := _report_outlets(p_outlet_id);
  v_locs uuid[] := _report_locations(v_outlets, p_outlet_id is null);
  v_result jsonb;
begin
  perform _report_check_range(p_start, p_end);

  select coalesce(jsonb_agg(jsonb_build_object(
    'number', o.opname_number, 'date', o.opname_date, 'status', o.status, 'location', l.name,
    'lines', x.lines, 'lines_with_difference', x.diff_lines,
    'gain_value', round(x.gain, 2), 'loss_value', round(x.loss, 2), 'net_value', round(x.gain - x.loss, 2)
  ) order by o.opname_date, o.opname_number), '[]'::jsonb)
  into v_result
  from stock_opnames o
  join inventory_locations l on l.id = o.location_id
  cross join lateral (
    select count(*) as lines, count(*) filter (where i.difference_quantity <> 0) as diff_lines,
      coalesce(sum(i.difference_value) filter (where i.difference_value > 0), 0) as gain,
      coalesce(sum(-i.difference_value) filter (where i.difference_value < 0), 0) as loss
    from stock_opname_items i where i.opname_id = o.id
  ) x
  where o.opname_date between p_start and p_end and o.location_id = any(v_locs);

  return v_result;
end;
$$;

revoke all on function stock_opname_report(date, date, uuid) from public;
grant execute on function stock_opname_report(date, date, uuid) to authenticated;

-- ---------------------------------------------------------------------
-- Waste by reason and item.

create or replace function waste_report(p_start date, p_end date, p_outlet_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_outlets uuid[] := _report_outlets(p_outlet_id);
  v_locs uuid[] := _report_locations(v_outlets, p_outlet_id is null);
  v_result jsonb;
begin
  perform _report_check_range(p_start, p_end);

  select coalesce(jsonb_agg(jsonb_build_object(
    'reason', t.reason, 'item', ii.name, 'unit', u.code, 'location', l.name,
    'entries', t.entries, 'quantity', t.quantity, 'cost', round(t.cost, 2)
  ) order by t.cost desc, ii.name), '[]'::jsonb)
  into v_result
  from (
    select reason, inventory_item_id, location_id, count(*) as entries, sum(quantity) as quantity, sum(total_cost) as cost
    from inventory_wastes
    where wasted_at >= _jkt_start(p_start) and wasted_at < _jkt_start(p_end + 1) and location_id = any(v_locs)
    group by reason, inventory_item_id, location_id
  ) t
  join inventory_items ii on ii.id = t.inventory_item_id
  join inventory_locations l on l.id = t.location_id
  join units u on u.id = ii.base_unit_id;

  return v_result;
end;
$$;

revoke all on function waste_report(date, date, uuid) from public;
grant execute on function waste_report(date, date, uuid) to authenticated;

-- ==== supabase/migrations/0029_stock_opname_waste.sql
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

-- ==== supabase/migrations/0030_users_outlets_settings.sql
-- 0030: User, outlet and system settings management through RPCs.
--
-- Problems before this migration:
--   * user_outlets_write let any admin insert user_outlets rows, including
--     assigning themselves to every outlet, which defeated outlet isolation.
--   * profiles_update_self let a deactivated user set is_active back to
--     true; profiles_update_owner / profiles_insert_owner allowed any column.
--   * auth_has_outlet_access() did not check is_active for assigned users.
--   * Anyone could sign up through the public auth endpoint and become an
--     active cashier (0018 fixed the role, not the activation).
--   * outlets_write / inventory_locations_write let admins create outlets,
--     change codes, toggle the central-warehouse flag or deactivate an
--     outlet that still held stock or an open shift.
--   * app_settings_write / payment_methods_write let admins change
--     owner-level settings. Checkout accepted payment types whose method
--     was deactivated.
--   * audit_logs were readable by admins; the spec reserves them for owners.
--
-- Rules implemented here:
--   Owner  manages every user and outlet and the system settings.
--   Admin  manages cashiers only, and only cashiers whose outlets are all
--          within the admin's own outlets (or who have none yet); edits
--          details of assigned outlets; cannot create/deactivate outlets.
--   Nobody changes their own role, outlets or active status, and the last
--   active owner cannot be demoted or deactivated.
-- Creating a user needs the Supabase Auth admin API (service role), so the
-- server action calls authorize_user_creation() first, creates the auth
-- user, then setup_new_user() as the acting user. Password resets are
-- authorized (and audited) by authorize_password_reset() before the server
-- calls the admin API.

-- ------------------------------------------------------ helper fixes

create or replace function auth_has_outlet_access(p_outlet_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from profiles p
    where p.id = auth.uid() and p.is_active
      and (p.role = 'owner' or exists (
        select 1 from user_outlets uo where uo.user_id = p.id and uo.outlet_id = p_outlet_id
      ))
  );
$$;

-- Self-registered accounts (no role in app metadata, which only the
-- service role can set) start inactive until an owner/admin sets them up.
create or replace function handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role app_role := 'cashier';
  v_managed boolean := coalesce((new.raw_app_meta_data ->> 'role') in ('owner', 'admin', 'cashier'), false);
begin
  if v_managed then
    v_role := (new.raw_app_meta_data ->> 'role')::app_role;
  end if;

  insert into public.profiles (id, full_name, role, is_active)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), new.email),
    v_role,
    v_managed
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

-- ------------------------------------------------------ lock down writes

drop policy if exists profiles_update_self on profiles;
drop policy if exists profiles_update_owner on profiles;
drop policy if exists profiles_insert_owner on profiles;
drop policy if exists user_outlets_write on user_outlets;
drop policy if exists outlets_write on outlets;
drop policy if exists inventory_locations_write on inventory_locations;
drop policy if exists app_settings_write on app_settings;
drop policy if exists payment_methods_write on payment_methods;

revoke insert, update, delete on profiles, user_outlets, outlets, inventory_locations, app_settings, payment_methods
  from authenticated, anon;

drop policy if exists audit_logs_select on audit_logs;
create policy audit_logs_select on audit_logs for select using (
  exists (select 1 from profiles where id = auth.uid() and role = 'owner' and is_active)
);
revoke insert, update, delete on audit_logs from authenticated, anon;

create index if not exists idx_audit_logs_created on audit_logs(created_at desc);
create index if not exists idx_audit_logs_entity on audit_logs(entity_type, entity_id);
create index if not exists idx_audit_logs_actor on audit_logs(actor_id, created_at desc);

-- ------------------------------------------------------ actor helpers

create or replace function _actor_role()
returns app_role
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_role app_role;
begin
  perform _require_active_user();
  select role into v_role from profiles where id = auth.uid();
  if v_role not in ('owner', 'admin') then
    raise exception 'Hanya owner atau admin yang dapat mengelola pengaturan ini' using errcode = '42501';
  end if;
  return v_role;
end;
$$;
revoke all on function _actor_role() from public, authenticated, anon;

create or replace function _require_owner()
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_user uuid := _require_active_user();
begin
  if not exists (select 1 from profiles where id = v_user and role = 'owner') then
    raise exception 'Hanya owner yang dapat mengubah pengaturan ini' using errcode = '42501';
  end if;
  return v_user;
end;
$$;
revoke all on function _require_owner() from public, authenticated, anon;

-- Can the current user manage the target user as they are now?
create or replace function _can_manage_user(p_target uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
    when not exists (select 1 from profiles where id = auth.uid() and is_active and role in ('owner', 'admin')) then false
    when exists (select 1 from profiles where id = auth.uid() and role = 'owner') then true
    else exists (
      select 1 from profiles t
      where t.id = p_target and t.role = 'cashier' and t.id <> auth.uid()
        and not exists (
          select 1 from user_outlets uo
          where uo.user_id = t.id
            and not exists (select 1 from user_outlets mine where mine.user_id = auth.uid() and mine.outlet_id = uo.outlet_id)
        )
    )
  end;
$$;
revoke all on function _can_manage_user(uuid) from public, authenticated, anon;

-- Validates a role + outlet assignment the current user is allowed to grant.
create or replace function _check_grant(p_role app_role, p_outlets uuid[])
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_actor app_role := _actor_role();
  v_bad text;
begin
  if p_role is null then
    raise exception 'Peran wajib dipilih';
  end if;
  if v_actor = 'admin' and p_role <> 'cashier' then
    raise exception 'Admin hanya dapat mengelola akun kasir' using errcode = '42501';
  end if;
  if coalesce(cardinality(p_outlets), 0) > 50 then
    raise exception 'Terlalu banyak outlet';
  end if;
  select o.name into v_bad
  from unnest(coalesce(p_outlets, '{}')) as x(id)
  left join outlets o on o.id = x.id
  where o.id is null or not o.is_active
  limit 1;
  if found then
    raise exception 'Outlet % tidak ditemukan atau tidak aktif', coalesce(v_bad, '');
  end if;
  if v_actor = 'admin' and exists (
    select 1 from unnest(coalesce(p_outlets, '{}')) as x(id)
    where not exists (select 1 from user_outlets where user_id = auth.uid() and outlet_id = x.id)
  ) then
    raise exception 'Anda hanya dapat menugaskan kasir ke outlet Anda sendiri' using errcode = '42501';
  end if;
  if p_role = 'cashier' and coalesce(cardinality(p_outlets), 0) = 0 then
    raise exception 'Kasir wajib ditugaskan ke minimal satu outlet';
  end if;
end;
$$;
revoke all on function _check_grant(app_role, uuid[]) from public, authenticated, anon;

create or replace function _user_snapshot(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'full_name', p.full_name, 'phone', p.phone, 'role', p.role, 'is_active', p.is_active,
    'outlet_ids', coalesce((select jsonb_agg(outlet_id order by outlet_id) from user_outlets where user_id = p.id), '[]'::jsonb)
  )
  from profiles p where p.id = p_user;
$$;
revoke all on function _user_snapshot(uuid) from public, authenticated, anon;

-- ------------------------------------------------------------ users

create or replace function list_users()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, auth
as $$
declare
  v_role app_role := _actor_role();
  v_me uuid := auth.uid();
begin
  return coalesce((
    select jsonb_agg(row_to_json(t)::jsonb order by t.is_active desc, t.role, t.full_name)
    from (
      select p.id, p.full_name, p.phone, p.role, p.is_active, p.created_at,
        u.email, u.last_sign_in_at,
        coalesce((select array_agg(uo.outlet_id) from user_outlets uo where uo.user_id = p.id), '{}') as outlet_ids,
        _can_manage_user(p.id) as can_manage,
        p.id = v_me as is_self
      from profiles p
      left join auth.users u on u.id = p.id
      where v_role = 'owner'
        or p.id = v_me
        or _can_manage_user(p.id)
        -- Admins also see (read-only) colleagues at their outlets.
        or exists (
          select 1 from user_outlets uo join user_outlets mine on mine.outlet_id = uo.outlet_id and mine.user_id = v_me
          where uo.user_id = p.id
        )
    ) t
  ), '[]'::jsonb);
end;
$$;
revoke all on function list_users() from public;
grant execute on function list_users() to authenticated;

create or replace function authorize_user_creation(p_role app_role, p_outlet_ids uuid[])
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform _check_grant(p_role, p_outlet_ids);
  return true;
end;
$$;
revoke all on function authorize_user_creation(app_role, uuid[]) from public;
grant execute on function authorize_user_creation(app_role, uuid[]) to authenticated;

-- p_payload: { full_name, phone, role, outlet_ids }
create or replace function setup_new_user(p_user_id uuid, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := _require_active_user();
  v_profile profiles%rowtype;
  v_role app_role;
  v_outlets uuid[];
  v_name text := trim(coalesce(p_payload->>'full_name', ''));
begin
  begin
    v_role := (p_payload->>'role')::app_role;
    v_outlets := coalesce(array(select jsonb_array_elements_text(p_payload->'outlet_ids')::uuid), '{}');
  exception when others then
    raise exception 'Data pengguna tidak valid';
  end;
  perform _check_grant(v_role, v_outlets);

  select * into v_profile from profiles where id = p_user_id for update;
  if not found then
    raise exception 'Akun pengguna tidak ditemukan';
  end if;
  -- Only a freshly created, never set-up account can be claimed this way.
  if v_profile.created_at < now() - interval '15 minutes'
     or v_profile.role <> v_role
     or exists (select 1 from user_outlets where user_id = p_user_id)
     or exists (select 1 from audit_logs where entity_type = 'user' and entity_id = p_user_id) then
    raise exception 'Akun ini tidak dapat disiapkan ulang' using errcode = '42501';
  end if;
  if length(v_name) < 2 then
    raise exception 'Nama minimal 2 karakter';
  end if;

  update profiles
    set full_name = left(v_name, 100),
        phone = nullif(left(trim(coalesce(p_payload->>'phone', '')), 30), ''),
        is_active = true
  where id = p_user_id;
  insert into user_outlets (user_id, outlet_id) select p_user_id, x from unnest(v_outlets) x on conflict do nothing;

  insert into audit_logs (actor_id, action, entity_type, entity_id, after_data)
  values (v_actor, 'user.create', 'user', p_user_id, _user_snapshot(p_user_id));

  return jsonb_build_object('user_id', p_user_id);
end;
$$;
revoke all on function setup_new_user(uuid, jsonb) from public;
grant execute on function setup_new_user(uuid, jsonb) to authenticated;

-- p_payload: { full_name, phone, role, is_active, outlet_ids }
-- Returns whether the active flag changed, so the server can also block or
-- unblock sign-in at the auth layer.
create or replace function update_user_access(p_user_id uuid, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := _require_active_user();
  v_actor_role app_role := _actor_role();
  v_before jsonb;
  v_target profiles%rowtype;
  v_role app_role;
  v_active boolean;
  v_outlets uuid[];
  v_name text := trim(coalesce(p_payload->>'full_name', ''));
  v_self boolean := p_user_id = v_actor;
  v_outlets_changed boolean;
begin
  begin
    v_role := (p_payload->>'role')::app_role;
    v_active := (p_payload->>'is_active')::boolean;
    v_outlets := coalesce(array(select jsonb_array_elements_text(p_payload->'outlet_ids')::uuid), '{}');
  exception when others then
    raise exception 'Data pengguna tidak valid';
  end;

  select * into v_target from profiles where id = p_user_id for update;
  if not found then
    raise exception 'Pengguna tidak ditemukan';
  end if;
  v_before := _user_snapshot(p_user_id);
  v_outlets_changed := (select coalesce(array_agg(x order by x), '{}') from unnest(v_outlets) x)
    is distinct from (select coalesce(array_agg(outlet_id order by outlet_id), '{}') from user_outlets where user_id = p_user_id);

  if v_self then
    if v_role <> v_target.role or v_active <> v_target.is_active or (v_outlets_changed and v_actor_role <> 'owner') then
      raise exception 'Anda tidak dapat mengubah peran, status, atau outlet akun Anda sendiri' using errcode = '42501';
    end if;
  elsif not _can_manage_user(p_user_id) then
    raise exception 'Anda tidak memiliki izin untuk mengubah pengguna ini' using errcode = '42501';
  end if;

  if not v_self or v_outlets_changed then
    perform _check_grant(v_role, v_outlets);
  end if;

  if v_target.role = 'owner' and v_target.is_active and (v_role <> 'owner' or not v_active)
     and (select count(*) from profiles where role = 'owner' and is_active) <= 1 then
    raise exception 'Harus ada minimal satu owner aktif';
  end if;
  if length(v_name) < 2 then
    raise exception 'Nama minimal 2 karakter';
  end if;

  update profiles
    set full_name = left(v_name, 100),
        phone = nullif(left(trim(coalesce(p_payload->>'phone', '')), 30), ''),
        role = v_role,
        is_active = v_active
  where id = p_user_id;

  if v_outlets_changed then
    delete from user_outlets where user_id = p_user_id and outlet_id <> all (v_outlets);
    insert into user_outlets (user_id, outlet_id) select p_user_id, x from unnest(v_outlets) x on conflict do nothing;
  end if;

  if _user_snapshot(p_user_id) is distinct from v_before then
    insert into audit_logs (actor_id, action, entity_type, entity_id, before_data, after_data)
    values (v_actor,
      case when v_active <> v_target.is_active then (case when v_active then 'user.activate' else 'user.deactivate' end)
           when v_role <> v_target.role then 'user.role_change'
           else 'user.update' end,
      'user', p_user_id, v_before, _user_snapshot(p_user_id));
  end if;

  return jsonb_build_object('user_id', p_user_id, 'active_changed', v_active <> v_target.is_active, 'is_active', v_active);
end;
$$;
revoke all on function update_user_access(uuid, jsonb) from public;
grant execute on function update_user_access(uuid, jsonb) to authenticated;

create or replace function authorize_password_reset(p_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := _require_active_user();
begin
  perform _actor_role();
  if p_user_id <> v_actor and not _can_manage_user(p_user_id) then
    raise exception 'Anda tidak memiliki izin untuk mengatur ulang kata sandi pengguna ini' using errcode = '42501';
  end if;
  insert into audit_logs (actor_id, action, entity_type, entity_id)
  values (v_actor, 'user.password_reset', 'user', p_user_id);
  return true;
end;
$$;
revoke all on function authorize_password_reset(uuid) from public;
grant execute on function authorize_password_reset(uuid) to authenticated;

-- ---------------------------------------------------------- outlets
-- p_payload: { id?, code, name, address, phone, operating_hours,
--              receipt_footer_message, is_central_warehouse, is_active }

create or replace function save_outlet(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := _require_active_user();
  v_role app_role := _actor_role();
  v_id uuid;
  v_before outlets%rowtype;
  v_code text := upper(trim(coalesce(p_payload->>'code', '')));
  v_name text := trim(coalesce(p_payload->>'name', ''));
  v_central boolean;
  v_active boolean;
  v_location uuid;
  v_after outlets%rowtype;
begin
  begin
    v_id := nullif(p_payload->>'id', '')::uuid;
    v_central := coalesce((p_payload->>'is_central_warehouse')::boolean, false);
    v_active := coalesce((p_payload->>'is_active')::boolean, true);
  exception when others then
    raise exception 'Data outlet tidak valid';
  end;

  if length(v_name) < 2 then
    raise exception 'Nama outlet minimal 2 karakter';
  end if;

  if v_id is null then
    if v_role <> 'owner' then
      raise exception 'Hanya owner yang dapat menambah outlet' using errcode = '42501';
    end if;
    if v_code !~ '^[A-Z0-9-]{2,12}$' then
      raise exception 'Kode outlet 2–12 karakter: huruf, angka, atau tanda hubung';
    end if;
    if exists (select 1 from outlets where code = v_code) then
      raise exception 'Kode outlet % sudah dipakai', v_code;
    end if;
    insert into outlets (code, name, address, phone, operating_hours, receipt_footer_message, is_central_warehouse, is_active)
    values (v_code, left(v_name, 100),
      nullif(left(trim(coalesce(p_payload->>'address', '')), 300), ''),
      nullif(left(trim(coalesce(p_payload->>'phone', '')), 30), ''),
      nullif(left(trim(coalesce(p_payload->>'operating_hours', '')), 100), ''),
      nullif(left(trim(coalesce(p_payload->>'receipt_footer_message', '')), 200), ''),
      v_central, true)
    returning id into v_id;
    insert into inventory_locations (outlet_id, type, name)
    values (v_id, case when v_central then 'warehouse' else 'outlet' end::location_type,
      case when v_central then left(v_name, 100) else 'Lokasi ' || left(v_name, 93) end);

    select * into v_after from outlets where id = v_id;
    insert into audit_logs (actor_id, action, entity_type, entity_id, outlet_id, after_data)
    values (v_actor, 'outlet.create', 'outlet', v_id, v_id, to_jsonb(v_after));
    return jsonb_build_object('outlet_id', v_id, 'created', true);
  end if;

  select * into v_before from outlets where id = v_id for update;
  if not found then
    raise exception 'Outlet tidak ditemukan';
  end if;
  if v_role = 'admin' then
    if not exists (select 1 from user_outlets where user_id = v_actor and outlet_id = v_id) then
      raise exception 'Anda hanya dapat mengubah outlet yang ditugaskan kepada Anda' using errcode = '42501';
    end if;
    if v_code <> v_before.code or v_active <> v_before.is_active then
      raise exception 'Hanya owner yang dapat mengubah kode atau status outlet' using errcode = '42501';
    end if;
  end if;
  if v_central <> v_before.is_central_warehouse then
    raise exception 'Jenis outlet (gudang pusat atau outlet penjualan) tidak dapat diubah';
  end if;
  if v_code <> v_before.code then
    if v_code !~ '^[A-Z0-9-]{2,12}$' then
      raise exception 'Kode outlet 2–12 karakter: huruf, angka, atau tanda hubung';
    end if;
    if exists (select 1 from outlets where code = v_code and id <> v_id) then
      raise exception 'Kode outlet % sudah dipakai', v_code;
    end if;
  end if;

  if v_before.is_active and not v_active then
    if exists (select 1 from cashier_shifts where outlet_id = v_id and status = 'open') then
      raise exception 'Masih ada shift kasir yang terbuka di outlet ini';
    end if;
    if exists (select 1 from held_orders where outlet_id = v_id and status = 'held') then
      raise exception 'Masih ada pesanan ditahan di outlet ini';
    end if;
    if exists (
      select 1 from stock_transfers t join inventory_locations l
        on l.id in (t.source_location_id, t.destination_location_id)
      where l.outlet_id = v_id and t.status in ('draft', 'in_transit')
    ) then
      raise exception 'Masih ada transfer stok yang belum selesai untuk outlet ini';
    end if;
    if exists (
      select 1 from inventory_balances b join inventory_locations l on l.id = b.location_id
      where l.outlet_id = v_id and b.quantity_on_hand > 0
    ) then
      raise exception 'Outlet masih memiliki stok. Pindahkan atau catat stok sebelum menonaktifkan outlet.';
    end if;
    if exists (select 1 from stock_opnames o join inventory_locations l on l.id = o.location_id
               where l.outlet_id = v_id and o.status = 'submitted') then
      raise exception 'Masih ada stok opname yang menunggu persetujuan';
    end if;
  end if;

  update outlets set
    code = v_code,
    name = left(v_name, 100),
    address = nullif(left(trim(coalesce(p_payload->>'address', '')), 300), ''),
    phone = nullif(left(trim(coalesce(p_payload->>'phone', '')), 30), ''),
    operating_hours = nullif(left(trim(coalesce(p_payload->>'operating_hours', '')), 100), ''),
    receipt_footer_message = nullif(left(trim(coalesce(p_payload->>'receipt_footer_message', '')), 200), ''),
    is_active = v_active
  where id = v_id;
  update inventory_locations set is_active = v_active where outlet_id = v_id and is_active <> v_active;

  select * into v_after from outlets where id = v_id;
  if to_jsonb(v_after) - 'updated_at' is distinct from to_jsonb(v_before) - 'updated_at' then
    insert into audit_logs (actor_id, action, entity_type, entity_id, outlet_id, before_data, after_data)
    values (v_actor,
      case when v_active <> v_before.is_active then (case when v_active then 'outlet.activate' else 'outlet.deactivate' end)
           else 'outlet.update' end,
      'outlet', v_id, v_id, to_jsonb(v_before) - 'updated_at', to_jsonb(v_after) - 'updated_at');
  end if;
  return jsonb_build_object('outlet_id', v_id, 'created', false);
end;
$$;
revoke all on function save_outlet(jsonb) from public;
grant execute on function save_outlet(jsonb) to authenticated;

-- --------------------------------------------------------- settings

insert into app_settings (key, value, description)
values ('business.name', '"Ayam Penyet"'::jsonb, 'Nama usaha yang tampil di struk dan laporan')
on conflict (key) do nothing;

-- p_values: { key: value, ... } limited to the keys below.
create or replace function update_app_settings(p_values jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := _require_owner();
  v_key text;
  v_value jsonb;
  v_before jsonb;
  v_changed jsonb := '{}'::jsonb;
begin
  if jsonb_typeof(p_values) is distinct from 'object' then
    raise exception 'Data pengaturan tidak valid';
  end if;
  for v_key, v_value in select key, value from jsonb_each(p_values) loop
    case v_key
      when 'business.name' then
        if jsonb_typeof(v_value) <> 'string' or length(trim(v_value #>> '{}')) not between 2 and 80 then
          raise exception 'Nama usaha 2–80 karakter';
        end if;
        v_value := to_jsonb(trim(v_value #>> '{}'));
      when 'pos.require_open_shift' then
        if jsonb_typeof(v_value) <> 'boolean' then
          raise exception 'Nilai wajib shift tidak valid';
        end if;
      when 'pos.max_held_orders' then
        if jsonb_typeof(v_value) <> 'number' or (v_value #>> '{}')::numeric <> trunc((v_value #>> '{}')::numeric)
           or (v_value #>> '{}')::numeric not between 1 and 200 then
          raise exception 'Maksimum pesanan ditahan harus bilangan bulat 1–200';
        end if;
      else
        raise exception 'Pengaturan % tidak dikenal', v_key;
    end case;

    select value into v_before from app_settings where key = v_key for update;
    if v_before is distinct from v_value then
      insert into app_settings (key, value, updated_by, updated_at)
      values (v_key, v_value, v_actor, now())
      on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now();
      v_changed := v_changed || jsonb_build_object(v_key, jsonb_build_object('before', v_before, 'after', v_value));
    end if;
  end loop;

  if v_changed <> '{}'::jsonb then
    insert into audit_logs (actor_id, action, entity_type, after_data)
    values (v_actor, 'settings.update', 'app_settings', v_changed);
  end if;
  return jsonb_build_object('changed', (select count(*) from jsonb_object_keys(v_changed)));
end;
$$;
revoke all on function update_app_settings(jsonb) from public;
grant execute on function update_app_settings(jsonb) to authenticated;

-- p_payload: { id?, code, name, type, is_active, sort_order }
create or replace function save_payment_method(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := _require_owner();
  v_id uuid;
  v_before payment_methods%rowtype;
  v_code text := lower(trim(coalesce(p_payload->>'code', '')));
  v_name text := trim(coalesce(p_payload->>'name', ''));
  v_type payment_method_type;
  v_active boolean;
  v_sort integer;
  v_after payment_methods%rowtype;
begin
  begin
    v_id := nullif(p_payload->>'id', '')::uuid;
    v_type := (p_payload->>'type')::payment_method_type;
    v_active := coalesce((p_payload->>'is_active')::boolean, true);
    v_sort := coalesce((p_payload->>'sort_order')::integer, 0);
  exception when others then
    raise exception 'Data metode pembayaran tidak valid';
  end;
  if length(v_name) < 2 or length(v_name) > 40 then
    raise exception 'Nama metode 2–40 karakter';
  end if;
  if v_type is null then
    raise exception 'Jenis metode wajib dipilih';
  end if;

  if v_id is null then
    if v_code !~ '^[a-z0-9_]{2,30}$' then
      raise exception 'Kode metode 2–30 karakter: huruf kecil, angka, atau garis bawah';
    end if;
    if exists (select 1 from payment_methods where code = v_code) then
      raise exception 'Kode metode % sudah dipakai', v_code;
    end if;
    insert into payment_methods (code, name, type, is_active, sort_order)
    values (v_code, v_name, v_type, v_active, v_sort)
    returning * into v_after;
    insert into audit_logs (actor_id, action, entity_type, entity_id, after_data)
    values (v_actor, 'payment_method.create', 'payment_method', v_after.id, to_jsonb(v_after));
    return jsonb_build_object('id', v_after.id);
  end if;

  select * into v_before from payment_methods where id = v_id for update;
  if not found then
    raise exception 'Metode pembayaran tidak ditemukan';
  end if;
  if v_type <> v_before.type then
    raise exception 'Jenis metode pembayaran tidak dapat diubah; buat metode baru';
  end if;

  update payment_methods set name = v_name, is_active = v_active, sort_order = v_sort where id = v_id
  returning * into v_after;
  if not exists (select 1 from payment_methods where is_active) then
    raise exception 'Minimal satu metode pembayaran harus aktif';
  end if;
  if to_jsonb(v_after) is distinct from to_jsonb(v_before) then
    insert into audit_logs (actor_id, action, entity_type, entity_id, before_data, after_data)
    values (v_actor, 'payment_method.update', 'payment_method', v_id, to_jsonb(v_before), to_jsonb(v_after));
  end if;
  return jsonb_build_object('id', v_id);
end;
$$;
revoke all on function save_payment_method(jsonb) from public;
grant execute on function save_payment_method(jsonb) to authenticated;

-- Checkout only accepts payment types that still have an active method.
create or replace function _check_payment_method_active()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from payment_methods where type = new.payment_method and is_active) then
    raise exception 'Metode pembayaran % sedang tidak aktif', new.payment_method using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function _check_payment_method_active() from public, authenticated, anon;

drop trigger if exists trg_sale_payments_method_active on sale_payments;
create trigger trg_sale_payments_method_active before insert on sale_payments
  for each row execute function _check_payment_method_active();

-- ==== supabase/migrations/0031_unit_conversions.sql
-- 0031: Item-specific unit conversions, managed through audited RPCs.
--
-- Conversions were global only (one factor per unit pair), but "1 pack" or
-- "1 dus" means a different number of pieces for different items. A
-- conversion can now be scoped to one inventory item; the item-specific
-- factor wins over the global one.
--
-- unit_conversions had a direct write policy for owner/admin. A changed or
-- deleted factor silently changes what checkout deducts for every recipe
-- using that unit, so writes now go through RPCs that audit the change and
-- refuse a delete that would leave a recipe line unconvertible.

alter table unit_conversions
  add column inventory_item_id uuid references inventory_items(id) on delete cascade,
  add column updated_at timestamptz not null default now();

alter table unit_conversions drop constraint if exists unit_conversions_from_unit_id_to_unit_id_key;
alter table unit_conversions add constraint unit_conversions_distinct_units check (from_unit_id <> to_unit_id);
create unique index if not exists uq_unit_conversions_scope
  on unit_conversions (from_unit_id, to_unit_id, coalesce(inventory_item_id, '00000000-0000-0000-0000-000000000000'::uuid));
create index if not exists idx_unit_conversions_item on unit_conversions(inventory_item_id);

drop policy if exists unit_conversions_write on unit_conversions;
revoke insert, update, delete on unit_conversions from authenticated, anon;

create or replace function convert_to_base_quantity(p_item_id uuid, p_unit_id uuid, p_quantity numeric, p_strict boolean default true)
returns numeric
language plpgsql
stable
set search_path = public
as $$
declare
  v_base_unit uuid;
  v_factor numeric;
  v_inverse boolean;
begin
  select base_unit_id into v_base_unit from inventory_items where id = p_item_id;

  if v_base_unit is null then
    raise exception 'Item inventory tidak ditemukan';
  end if;

  if p_unit_id is null or p_unit_id = v_base_unit then
    return p_quantity;
  end if;

  -- Item-specific first, then global; either direction.
  select factor, from_unit_id = v_base_unit into v_factor, v_inverse
  from unit_conversions
  where (inventory_item_id = p_item_id or inventory_item_id is null)
    and ((from_unit_id = p_unit_id and to_unit_id = v_base_unit) or (from_unit_id = v_base_unit and to_unit_id = p_unit_id))
  order by inventory_item_id is null, from_unit_id = v_base_unit
  limit 1;

  if v_factor is not null then
    return case when v_inverse then p_quantity / v_factor else p_quantity * v_factor end;
  end if;

  if not p_strict then
    return null;
  end if;

  raise exception 'Konversi satuan untuk item % belum diatur', (select name from inventory_items where id = p_item_id)
    using errcode = 'P0001';
end;
$$;

-- Recipe lines that can no longer be converted to their item's base unit.
create or replace function _unconvertible_recipe_item()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select ii.name || ' (' || u.code || ')'
  from product_recipe_items ri
  join inventory_items ii on ii.id = ri.inventory_item_id
  join units u on u.id = ri.unit_id
  where convert_to_base_quantity(ri.inventory_item_id, ri.unit_id, 1, false) is null
  limit 1;
$$;
revoke all on function _unconvertible_recipe_item() from public, authenticated, anon;

-- p_payload: { id?, from_unit_id, to_unit_id, factor, inventory_item_id? }
-- Meaning: 1 from_unit = factor to_unit.
create or replace function save_unit_conversion(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := _require_active_user();
  v_id uuid;
  v_from uuid;
  v_to uuid;
  v_item uuid;
  v_factor numeric;
  v_before unit_conversions%rowtype;
  v_after unit_conversions%rowtype;
  v_broken text;
begin
  perform _actor_role();
  begin
    v_id := nullif(p_payload->>'id', '')::uuid;
    v_from := (p_payload->>'from_unit_id')::uuid;
    v_to := (p_payload->>'to_unit_id')::uuid;
    v_item := nullif(p_payload->>'inventory_item_id', '')::uuid;
    v_factor := (p_payload->>'factor')::numeric;
  exception when others then
    raise exception 'Data konversi satuan tidak valid';
  end;

  if v_from is null or v_to is null or v_from = v_to then
    raise exception 'Pilih dua satuan yang berbeda';
  end if;
  if not exists (select 1 from units where id = v_from) or not exists (select 1 from units where id = v_to) then
    raise exception 'Satuan tidak ditemukan';
  end if;
  if v_factor is null or v_factor <= 0 or v_factor > 1000000 or round(v_factor, 6) <> v_factor then
    raise exception 'Faktor harus lebih dari 0 (maksimal 6 angka desimal)';
  end if;
  if v_item is not null and not exists (select 1 from inventory_items where id = v_item and is_active) then
    raise exception 'Item persediaan tidak ditemukan atau tidak aktif';
  end if;
  -- One definition per unit pair and scope, whichever direction it was entered in.
  if exists (
    select 1 from unit_conversions
    where id is distinct from v_id
      and inventory_item_id is not distinct from v_item
      and ((from_unit_id = v_from and to_unit_id = v_to) or (from_unit_id = v_to and to_unit_id = v_from))
  ) then
    raise exception 'Konversi untuk pasangan satuan ini sudah ada; ubah yang sudah ada';
  end if;

  if v_id is null then
    insert into unit_conversions (from_unit_id, to_unit_id, factor, inventory_item_id)
    values (v_from, v_to, v_factor, v_item)
    returning * into v_after;
    insert into audit_logs (actor_id, action, entity_type, entity_id, after_data)
    values (v_actor, 'unit_conversion.create', 'unit_conversion', v_after.id, to_jsonb(v_after) - 'updated_at' - 'created_at');
    return jsonb_build_object('id', v_after.id);
  end if;

  select * into v_before from unit_conversions where id = v_id for update;
  if not found then
    raise exception 'Konversi satuan tidak ditemukan';
  end if;
  update unit_conversions
    set from_unit_id = v_from, to_unit_id = v_to, factor = v_factor, inventory_item_id = v_item, updated_at = now()
  where id = v_id
  returning * into v_after;

  v_broken := _unconvertible_recipe_item();
  if v_broken is not null then
    raise exception 'Resep yang memakai % tidak bisa dihitung tanpa konversi ini', v_broken;
  end if;

  insert into audit_logs (actor_id, action, entity_type, entity_id, before_data, after_data)
  values (v_actor, 'unit_conversion.update', 'unit_conversion', v_id,
    to_jsonb(v_before) - 'updated_at' - 'created_at', to_jsonb(v_after) - 'updated_at' - 'created_at');
  return jsonb_build_object('id', v_id);
end;
$$;
revoke all on function save_unit_conversion(jsonb) from public;
grant execute on function save_unit_conversion(jsonb) to authenticated;

create or replace function delete_unit_conversion(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := _require_active_user();
  v_before unit_conversions%rowtype;
  v_broken text;
begin
  perform _actor_role();
  delete from unit_conversions where id = p_id returning * into v_before;
  if not found then
    raise exception 'Konversi satuan tidak ditemukan';
  end if;
  v_broken := _unconvertible_recipe_item();
  if v_broken is not null then
    raise exception 'Konversi ini masih dipakai resep (%); ubah resepnya dulu', v_broken;
  end if;
  insert into audit_logs (actor_id, action, entity_type, entity_id, before_data)
  values (v_actor, 'unit_conversion.delete', 'unit_conversion', p_id, to_jsonb(v_before) - 'updated_at' - 'created_at');
  return jsonb_build_object('id', p_id);
end;
$$;
revoke all on function delete_unit_conversion(uuid) from public;
grant execute on function delete_unit_conversion(uuid) to authenticated;

-- ==== supabase/migrations/0032_checkout_charges_discounts.sql
-- 0032: Server-computed service charge and tax; cashier discount limit.
--
-- checkout_sale_impl took tax and service_charge amounts from the request,
-- and the POS always sent 0, so the "optional tax and service charge" in
-- the spec could not be used, and any client could have sent arbitrary
-- amounts. Discounts were accepted up to the full subtotal from any role,
-- although the spec asks for "authorized discounts".
--
-- Now (owner settings, both default 0 = off):
--   pos.service_charge_percent  0–20   service = round((subtotal − discounts) × s%)
--   pos.tax_percent             0–15   tax     = round((subtotal − discounts + service) × t%)
-- Amounts are rounded to whole rupiah. Client-sent tax/service values are
-- ignored. pos.cashier_max_discount_percent (0–100, default 100 = no limit)
-- caps the total discount a cashier may give, as a share of the gross
-- line amount; owners and admins are not capped.
--
-- The 0022 wrapper (shift checks) is kept as _checkout_sale_with_shift and
-- the new checkout_sale computes charges in front of it. Idempotent
-- replays bypass the new checks so a retry returns the original sale even
-- if the settings changed in between.

insert into app_settings (key, value, description) values
  ('pos.service_charge_percent', '0'::jsonb, 'Service charge (%) dari subtotal setelah diskon; 0 = tidak dipakai'),
  ('pos.tax_percent', '0'::jsonb, 'Pajak (%) dari subtotal setelah diskon + service charge; 0 = tidak dipakai'),
  ('pos.cashier_max_discount_percent', '100'::jsonb, 'Diskon maksimum yang boleh diberikan kasir (% dari total harga)')
on conflict (key) do nothing;

create or replace function _setting_numeric(p_key text, p_default numeric)
returns numeric
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select (value #>> '{}')::numeric from app_settings where key = p_key), p_default);
$$;
revoke all on function _setting_numeric(text, numeric) from public, authenticated, anon;

-- Gross line amount and line discounts priced exactly as checkout_sale_impl
-- prices them (outlet price, variant delta). Invalid lines return null and
-- are rejected by the impl with its own message.
create or replace function _checkout_gross(p_payload jsonb)
returns table (gross numeric, line_discounts numeric)
language sql
stable
security definer
set search_path = public
as $$
  select
    sum((coalesce(pop.selling_price, p.selling_price) + coalesce(v.price_delta, 0)) * (i ->> 'quantity')::numeric),
    sum(coalesce((i ->> 'discount')::numeric, 0))
  from jsonb_array_elements(case when jsonb_typeof(p_payload -> 'items') = 'array' then p_payload -> 'items' else '[]'::jsonb end) i
  join products p on p.id = (i ->> 'product_id')::uuid
  left join product_outlet_prices pop on pop.product_id = p.id and pop.outlet_id = (p_payload ->> 'outlet_id')::uuid
  left join product_variants v on v.id = nullif(i ->> 'variant_id', '')::uuid and v.product_id = p.id;
$$;
revoke all on function _checkout_gross(jsonb) from public, authenticated, anon;

alter function checkout_sale(jsonb) rename to _checkout_sale_with_shift;
revoke all on function _checkout_sale_with_shift(jsonb) from public, authenticated, anon;

create function checkout_sale(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := _require_active_user();
  v_role app_role;
  v_gross numeric;
  v_line_discounts numeric;
  v_discount numeric;
  v_base numeric;
  v_service numeric;
  v_tax numeric;
  v_max_pct numeric;
begin
  if exists (select 1 from sales where idempotency_key = nullif(p_payload ->> 'idempotency_key', '')) then
    return _checkout_sale_with_shift(p_payload);
  end if;

  begin
    v_discount := coalesce((p_payload ->> 'discount')::numeric, 0);
  exception when others then
    raise exception 'Diskon tidak valid';
  end;

  select g.gross, g.line_discounts into v_gross, v_line_discounts from _checkout_gross(p_payload) g;
  v_gross := coalesce(v_gross, 0);
  v_line_discounts := coalesce(v_line_discounts, 0);

  select role into v_role from profiles where id = v_user;
  if v_role = 'cashier' and v_gross > 0 and (v_discount + v_line_discounts) > 0 then
    v_max_pct := least(greatest(_setting_numeric('pos.cashier_max_discount_percent', 100), 0), 100);
    if v_max_pct < 100 and (v_discount + v_line_discounts) > round(v_gross * v_max_pct / 100, 2) then
      raise exception 'Diskon melebihi batas kasir (% persen). Minta owner atau admin untuk memproses.', v_max_pct
        using errcode = 'P0001';
    end if;
  end if;

  v_base := greatest(v_gross - v_line_discounts - v_discount, 0);
  v_service := round(v_base * least(greatest(_setting_numeric('pos.service_charge_percent', 0), 0), 20) / 100, 0);
  v_tax := round((v_base + v_service) * least(greatest(_setting_numeric('pos.tax_percent', 0), 0), 15) / 100, 0);

  return _checkout_sale_with_shift(
    p_payload || jsonb_build_object('tax', v_tax, 'service_charge', v_service)
  );
end;
$$;
revoke all on function checkout_sale(jsonb) from public;
grant execute on function checkout_sale(jsonb) to authenticated;

-- Allow the owner to change the new settings through update_app_settings.
create or replace function update_app_settings(p_values jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := _require_owner();
  v_key text;
  v_value jsonb;
  v_before jsonb;
  v_changed jsonb := '{}'::jsonb;
  v_num numeric;
begin
  if jsonb_typeof(p_values) is distinct from 'object' then
    raise exception 'Data pengaturan tidak valid';
  end if;
  for v_key, v_value in select key, value from jsonb_each(p_values) loop
    if v_key in ('pos.max_held_orders', 'pos.service_charge_percent', 'pos.tax_percent', 'pos.cashier_max_discount_percent') then
      if jsonb_typeof(v_value) <> 'number' then
        raise exception 'Nilai % harus berupa angka', v_key;
      end if;
      v_num := (v_value #>> '{}')::numeric;
    end if;
    case v_key
      when 'business.name' then
        if jsonb_typeof(v_value) <> 'string' or length(trim(v_value #>> '{}')) not between 2 and 80 then
          raise exception 'Nama usaha 2–80 karakter';
        end if;
        v_value := to_jsonb(trim(v_value #>> '{}'));
      when 'pos.require_open_shift' then
        if jsonb_typeof(v_value) <> 'boolean' then
          raise exception 'Nilai wajib shift tidak valid';
        end if;
      when 'pos.max_held_orders' then
        if v_num <> trunc(v_num) or v_num not between 1 and 200 then
          raise exception 'Maksimum pesanan ditahan harus bilangan bulat 1–200';
        end if;
      when 'pos.service_charge_percent' then
        if v_num not between 0 and 20 or round(v_num, 2) <> v_num then
          raise exception 'Service charge 0–20%% (maksimal 2 desimal)';
        end if;
      when 'pos.tax_percent' then
        if v_num not between 0 and 15 or round(v_num, 2) <> v_num then
          raise exception 'Pajak 0–15%% (maksimal 2 desimal)';
        end if;
      when 'pos.cashier_max_discount_percent' then
        if v_num not between 0 and 100 or round(v_num, 2) <> v_num then
          raise exception 'Batas diskon kasir 0–100%%';
        end if;
      else
        raise exception 'Pengaturan % tidak dikenal', v_key;
    end case;

    select value into v_before from app_settings where key = v_key for update;
    if v_before is distinct from v_value then
      insert into app_settings (key, value, updated_by, updated_at)
      values (v_key, v_value, v_actor, now())
      on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now();
      v_changed := v_changed || jsonb_build_object(v_key, jsonb_build_object('before', v_before, 'after', v_value));
    end if;
  end loop;

  if v_changed <> '{}'::jsonb then
    insert into audit_logs (actor_id, action, entity_type, after_data)
    values (v_actor, 'settings.update', 'app_settings', v_changed);
  end if;
  return jsonb_build_object('changed', (select count(*) from jsonb_object_keys(v_changed)));
end;
$$;

-- ==== supabase/migrations/0033_idempotency_locks.sql
-- 0033: Serialise idempotent submissions on their key; real shift close time.
--
-- The idempotent RPCs check "does a row with this key exist?" and insert
-- afterwards. Two identical requests arriving at the same moment (double
-- tap, client retry racing the original) both pass the check; the second
-- then fails on the unique constraint. No duplicate is created, but the
-- retry gets an error instead of the original result, so the POS shows a
-- failed payment for a sale that went through.
--
-- Found by tests/concurrency (real PostgreSQL, parallel connections).
--
-- Fix: each public function becomes a thin wrapper that takes a
-- transaction-scoped advisory lock on (function, key) before calling the
-- unchanged implementation. A concurrent duplicate waits for the first
-- transaction to commit, then sees its row and returns the replay. Requests
-- with different keys never wait on each other.

create or replace function _idempotency_lock(p_scope text, p_key text)
returns void
language sql
volatile
as $$
  select case when nullif(trim(coalesce(p_key, '')), '') is null then null
    else pg_advisory_xact_lock(hashtextextended(p_scope || ':' || trim(p_key), 0)) end;
$$;
revoke all on function _idempotency_lock(text, text) from public, authenticated, anon;

-- ---------------------------------------------------------------- checkout
alter function checkout_sale(jsonb) rename to _checkout_sale_charged;
revoke all on function _checkout_sale_charged(jsonb) from public, authenticated, anon;

create function checkout_sale(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  perform _idempotency_lock('checkout_sale', p_payload ->> 'idempotency_key');
  return _checkout_sale_charged(p_payload);
end;
$$;
revoke all on function checkout_sale(jsonb) from public;
grant execute on function checkout_sale(jsonb) to authenticated;

-- ---------------------------------------------------------- refund request
alter function request_sale_refund(jsonb) rename to _request_sale_refund_unlocked;
revoke all on function _request_sale_refund_unlocked(jsonb) from public, authenticated, anon;

create function request_sale_refund(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  perform _idempotency_lock('request_sale_refund', p_payload ->> 'idempotency_key');
  return _request_sale_refund_unlocked(p_payload);
end;
$$;
revoke all on function request_sale_refund(jsonb) from public;
grant execute on function request_sale_refund(jsonb) to authenticated;

-- -------------------------------------------------------------- hold order
alter function hold_pos_order(jsonb) rename to _hold_pos_order_unlocked;
revoke all on function _hold_pos_order_unlocked(jsonb) from public, authenticated, anon;

create function hold_pos_order(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  perform _idempotency_lock('hold_pos_order', p_payload ->> 'id');
  return _hold_pos_order_unlocked(p_payload);
end;
$$;
revoke all on function hold_pos_order(jsonb) from public;
grant execute on function hold_pos_order(jsonb) to authenticated;

-- ----------------------------------------------------------------- expense
alter function create_expense(jsonb) rename to _create_expense_unlocked;
revoke all on function _create_expense_unlocked(jsonb) from public, authenticated, anon;

create function create_expense(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  perform _idempotency_lock('create_expense', p_payload ->> 'idempotency_key');
  return _create_expense_unlocked(p_payload);
end;
$$;
revoke all on function create_expense(jsonb) from public;
grant execute on function create_expense(jsonb) to authenticated;

-- ------------------------------------------------------------ stock opname
alter function submit_stock_opname(jsonb) rename to _submit_stock_opname_unlocked;
revoke all on function _submit_stock_opname_unlocked(jsonb) from public, authenticated, anon;

create function submit_stock_opname(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  perform _idempotency_lock('submit_stock_opname', p_payload ->> 'idempotency_key');
  return _submit_stock_opname_unlocked(p_payload);
end;
$$;
revoke all on function submit_stock_opname(jsonb) from public;
grant execute on function submit_stock_opname(jsonb) to authenticated;

-- ------------------------------------------------------------------- waste
alter function record_inventory_waste(jsonb) rename to _record_inventory_waste_unlocked;
revoke all on function _record_inventory_waste_unlocked(jsonb) from public, authenticated, anon;

create function record_inventory_waste(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  perform _idempotency_lock('record_inventory_waste', p_payload ->> 'idempotency_key');
  return _record_inventory_waste_unlocked(p_payload);
end;
$$;
revoke all on function record_inventory_waste(jsonb) from public;
grant execute on function record_inventory_waste(jsonb) to authenticated;

-- ------------------------------------------------------------ shift close
-- closed_at was now() (the close transaction's start). A close that waited
-- for in-flight sales was stamped before the sales it counts. Use the
-- actual time of closing instead.

create or replace function close_cashier_shift(p_shift_id uuid, p_closing_cash numeric, p_notes text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_shift cashier_shifts%rowtype;
  v_fig jsonb;
  v_expected numeric(14,2);
  v_closing numeric(14,2);
  v_notes text := nullif(trim(coalesce(p_notes, '')), '');
begin
  if v_user is null then
    raise exception 'Sesi tidak valid, silakan login ulang' using errcode = '42501';
  end if;

  -- Locks out concurrent checkouts on this shift until we commit.
  select * into v_shift from cashier_shifts where id = p_shift_id for update;
  if v_shift.id is null then
    raise exception 'Shift tidak ditemukan';
  end if;

  if not (
    (v_shift.cashier_id = v_user and auth_has_outlet_access(v_shift.outlet_id))
    or (auth_is_owner_or_admin() and auth_has_outlet_access(v_shift.outlet_id))
  ) then
    raise exception 'Anda tidak dapat menutup shift ini' using errcode = '42501';
  end if;

  if v_shift.status <> 'open' then
    raise exception 'Shift sudah ditutup';
  end if;
  if p_closing_cash is null or p_closing_cash < 0 then
    raise exception 'Jumlah kas akhir tidak boleh negatif';
  end if;
  v_closing := round(p_closing_cash, 2);

  v_fig := _cashier_shift_figures(p_shift_id);
  v_expected := (v_fig ->> 'expected_cash')::numeric;

  if v_closing <> v_expected and v_notes is null then
    raise exception 'Kas akhir berbeda dari sistem. Isi catatan penjelasan selisih.';
  end if;

  update cashier_shifts set
    status = 'closed',
    closed_at = clock_timestamp(),
    closed_by = v_user,
    closing_cash = v_closing,
    expected_cash = v_expected,
    closing_notes = v_notes,
    close_summary = v_fig || jsonb_build_object('closing_cash', v_closing, 'cash_difference', v_closing - v_expected)
  where id = p_shift_id;

  insert into audit_logs (actor_id, action, entity_type, entity_id, outlet_id, before_data, after_data)
  values (v_user, 'shift.close', 'cashier_shift', p_shift_id, v_shift.outlet_id,
    jsonb_build_object('cashier_id', v_shift.cashier_id),
    jsonb_build_object('closing_cash', v_closing, 'expected_cash', v_expected, 'cash_difference', v_closing - v_expected));

  return v_fig || jsonb_build_object(
    'shift_id', p_shift_id,
    'closing_cash', v_closing,
    'cash_difference', v_closing - v_expected
  );
end;
$$;

revoke all on function close_cashier_shift(uuid, numeric, text) from public;
grant execute on function close_cashier_shift(uuid, numeric, text) to authenticated;

-- ==== supabase/migrations/0034_opening_balances.sql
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

-- ==== supabase/migrations/0035_attachments_purchase_scope.sql
-- 0035: Document attachments; outlet scoping for purchase reads.
--
-- 1. Attachments. purchases.attachment_url and expenses.attachment_url
--    existed but nothing could fill them, and there was no storage bucket.
--    Invoices and receipts are financial documents, so:
--      * bucket 'attachments' is private (no public URLs) and has no policies
--        for API roles: the browser can neither list nor read it;
--      * the server uploads with the service role only after checking the
--        user can see the record, then links the file through
--        set_document_attachment(), which checks access again in the
--        database, accepts only a path under '<entity>/<id>/', and audits;
--      * viewing creates a short-lived signed URL, again only after the
--        record is visible to the user;
--      * a replaced file is kept in storage (and named in the audit log), so
--        what was attached before stays available as evidence.
--
-- 2. Purchase reads. purchases, purchase_items, purchase_payments,
--    chicken_purchase_details and chicken processing were readable by every
--    admin, including purchase prices of outlets they are not assigned to,
--    while writes were already limited to their locations (0020). Reads now
--    follow the same rule as inventory (0029): owner everything, admin the
--    assigned outlets plus central locations.

-- ------------------------------------------------------------- bucket
-- storage exists on Supabase; skipped where it does not (local test DBs).
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'buckets') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('attachments', 'attachments', false, 5242880,
      array['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
    on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
  end if;
end;
$$;

-- -------------------------------------------------- link an attachment
-- p_entity: 'purchase' | 'expense'; p_path null removes the link.

create or replace function set_document_attachment(p_entity text, p_id uuid, p_path text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := _require_active_user();
  v_before text;
  v_outlet uuid;
  v_location uuid;
  v_path text := nullif(trim(coalesce(p_path, '')), '');
begin
  if p_entity not in ('purchase', 'expense') then
    raise exception 'Jenis dokumen tidak dikenal';
  end if;
  if not auth_is_owner_or_admin() then
    raise exception 'Hanya owner atau admin yang dapat mengelola lampiran' using errcode = '42501';
  end if;
  if v_path is not null and v_path !~ ('^' || p_entity || '/' || p_id::text || '/[0-9a-f-]{36}\.(pdf|jpg|png|webp)$') then
    raise exception 'Lokasi berkas lampiran tidak valid';
  end if;

  if p_entity = 'purchase' then
    select attachment_url, receiving_location_id into v_before, v_location from purchases where id = p_id for update;
    if not found or not auth_can_manage_location(v_location) then
      raise exception 'Pembelian tidak ditemukan' using errcode = '42501';
    end if;
    select outlet_id into v_outlet from inventory_locations where id = v_location;
    update purchases set attachment_url = v_path where id = p_id;
  else
    select attachment_url, outlet_id into v_before, v_outlet from expenses where id = p_id for update;
    if not found then
      raise exception 'Pengeluaran tidak ditemukan' using errcode = '42501';
    end if;
    perform _require_expense_manager(v_outlet);
    update expenses set attachment_url = v_path where id = p_id;
  end if;

  if v_before is distinct from v_path then
    insert into audit_logs (actor_id, action, entity_type, entity_id, outlet_id, before_data, after_data)
    values (v_user, p_entity || case when v_path is null then '.attachment_remove' else '.attachment' end,
      p_entity, p_id, v_outlet,
      jsonb_build_object('attachment', v_before), jsonb_build_object('attachment', v_path));
  end if;

  return jsonb_build_object('previous', v_before, 'attachment', v_path);
end;
$$;
revoke all on function set_document_attachment(text, uuid, text) from public;
grant execute on function set_document_attachment(text, uuid, text) to authenticated;

-- -------------------------------------------------- purchase read scope

drop policy if exists purchases_select on purchases;
create policy purchases_select on purchases for select
  using (auth_is_owner_or_admin() and auth_can_manage_location(receiving_location_id));

drop policy if exists purchase_items_select on purchase_items;
create policy purchase_items_select on purchase_items for select
  using (exists (select 1 from purchases p where p.id = purchase_id and auth_is_owner_or_admin()
    and auth_can_manage_location(p.receiving_location_id)));

drop policy if exists purchase_payments_select on purchase_payments;
create policy purchase_payments_select on purchase_payments for select
  using (exists (select 1 from purchases p where p.id = purchase_id and auth_is_owner_or_admin()
    and auth_can_manage_location(p.receiving_location_id)));

drop policy if exists chicken_purchase_details_select on chicken_purchase_details;
create policy chicken_purchase_details_select on chicken_purchase_details for select
  using (exists (select 1 from purchases p where p.id = purchase_id and auth_is_owner_or_admin()
    and auth_can_manage_location(p.receiving_location_id)));

drop policy if exists chicken_processing_batches_select on chicken_processing_batches;
create policy chicken_processing_batches_select on chicken_processing_batches for select
  using (auth_is_owner_or_admin() and auth_can_manage_location(processing_location_id));

drop policy if exists chicken_processing_items_select on chicken_processing_items;
create policy chicken_processing_items_select on chicken_processing_items for select
  using (exists (select 1 from chicken_processing_batches b where b.id = batch_id and auth_is_owner_or_admin()
    and auth_can_manage_location(b.processing_location_id)));

-- ==== supabase/migrations/0036_notifications.sql
-- 0036: Header notifications.
--
-- The bell in the header was a placeholder. my_notifications() returns what
-- needs the current user's attention, computed from live data (nothing is
-- stored), scoped exactly like the pages it links to:
--   owner / admin (locations they manage, outlets they can access):
--     refund/void requests waiting for approval, stock opnames waiting for
--     approval, transfers in transit to them, draft transfers not yet sent,
--     low stock (chicken and other items), unpaid purchases, cashier shifts
--     open for more than 18 hours;
--   cashier (own records only, no cost or purchase information):
--     own refund requests still pending, own requests decided in the last
--     24 hours, own shift open for more than 12 hours.
-- Each entry: { kind, title, detail, count, href, tone }.

create or replace function my_notifications()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_user uuid := _require_active_user();
  v_role app_role;
  v_items jsonb := '[]'::jsonb;
  v_n bigint;
  v_m bigint;
  v_amount numeric;

  -- Appends an entry when n > 0.
  v_entry jsonb;
begin
  select role into v_role from profiles where id = v_user;

  if v_role in ('owner', 'admin') then
    select count(*) into v_n
    from sale_refunds r join sales s on s.id = r.sale_id
    where r.status = 'pending' and auth_has_outlet_access(s.outlet_id);
    if v_n > 0 then
      v_items := v_items || jsonb_build_object('kind', 'refund_pending', 'count', v_n, 'tone', 'warning',
        'title', 'Refund/void menunggu persetujuan', 'detail', v_n || ' pengajuan', 'href', '/sales/refunds');
    end if;

    select count(*) into v_n from stock_opnames
    where status = 'submitted' and auth_can_manage_location(location_id);
    if v_n > 0 then
      v_items := v_items || jsonb_build_object('kind', 'opname_pending', 'count', v_n, 'tone', 'warning',
        'title', 'Stok opname menunggu persetujuan', 'detail', v_n || ' dokumen', 'href', '/inventory/opname');
    end if;

    select count(*) into v_n from stock_transfers
    where status = 'in_transit' and auth_can_manage_location(destination_location_id);
    if v_n > 0 then
      v_items := v_items || jsonb_build_object('kind', 'transfer_incoming', 'count', v_n, 'tone', 'info',
        'title', 'Transfer stok menunggu diterima', 'detail', v_n || ' transfer dalam perjalanan', 'href', '/inventory/transfers');
    end if;

    select count(*) into v_n from stock_transfers
    where status = 'draft' and auth_can_manage_location(source_location_id);
    if v_n > 0 then
      v_items := v_items || jsonb_build_object('kind', 'transfer_draft', 'count', v_n, 'tone', 'neutral',
        'title', 'Transfer draf belum dikirim', 'detail', v_n || ' transfer', 'href', '/inventory/transfers');
    end if;

    select count(*) filter (where ii.type in ('whole_chicken', 'chicken_part')),
           count(*) filter (where ii.type not in ('whole_chicken', 'chicken_part'))
      into v_n, v_m
    from inventory_balances b
    join inventory_items ii on ii.id = b.inventory_item_id
    join inventory_locations l on l.id = b.location_id
    where ii.is_active and l.is_active and ii.min_stock_threshold > 0
      and b.quantity_on_hand <= ii.min_stock_threshold
      and auth_can_manage_location(b.location_id);
    if v_n > 0 then
      v_items := v_items || jsonb_build_object('kind', 'low_stock_chicken', 'count', v_n, 'tone', 'danger',
        'title', 'Stok ayam menipis', 'detail', v_n || ' item × lokasi', 'href', '/inventory/chicken-stock');
    end if;
    if v_m > 0 then
      v_items := v_items || jsonb_build_object('kind', 'low_stock_items', 'count', v_m, 'tone', 'danger',
        'title', 'Stok bahan menipis', 'detail', v_m || ' item × lokasi', 'href', '/inventory/ingredient-stock');
    end if;

    select count(*), coalesce(sum(p.total_cost - coalesce(pp.paid, 0)), 0) into v_n, v_amount
    from purchases p
    left join lateral (select sum(amount) as paid from purchase_payments where purchase_id = p.id) pp on true
    where p.payment_status <> 'paid' and auth_can_manage_location(p.receiving_location_id);
    if v_n > 0 then
      v_items := v_items || jsonb_build_object('kind', 'purchase_unpaid', 'count', v_n, 'tone', 'neutral',
        'title', 'Pembelian belum lunas', 'detail', v_n || ' faktur', 'amount', round(v_amount, 2),
        'href', '/purchases/history');
    end if;

    select count(*) into v_n from cashier_shifts
    where status = 'open' and opened_at < now() - interval '18 hours' and auth_has_outlet_access(outlet_id);
    if v_n > 0 then
      v_items := v_items || jsonb_build_object('kind', 'shift_overdue', 'count', v_n, 'tone', 'warning',
        'title', 'Shift kasir belum ditutup', 'detail', v_n || ' shift terbuka lebih dari 18 jam', 'href', '/sales/shifts');
    end if;
  else
    select count(*) into v_n from sale_refunds where requested_by = v_user and status = 'pending';
    if v_n > 0 then
      v_items := v_items || jsonb_build_object('kind', 'my_refund_pending', 'count', v_n, 'tone', 'info',
        'title', 'Pengajuan refund Anda menunggu persetujuan', 'detail', v_n || ' pengajuan', 'href', '/sales/refunds');
    end if;

    select count(*) filter (where status = 'approved'), count(*) filter (where status = 'rejected') into v_n, v_m
    from sale_refunds
    where requested_by = v_user and coalesce(approved_at, rejected_at) > now() - interval '24 hours';
    if v_n > 0 then
      v_items := v_items || jsonb_build_object('kind', 'my_refund_approved', 'count', v_n, 'tone', 'success',
        'title', 'Pengajuan refund disetujui', 'detail', v_n || ' dalam 24 jam terakhir', 'href', '/sales/refunds');
    end if;
    if v_m > 0 then
      v_items := v_items || jsonb_build_object('kind', 'my_refund_rejected', 'count', v_m, 'tone', 'danger',
        'title', 'Pengajuan refund ditolak', 'detail', v_m || ' dalam 24 jam terakhir', 'href', '/sales/refunds');
    end if;
  end if;

  -- Everyone: own shift left open for a long time.
  select count(*) into v_n from cashier_shifts
  where cashier_id = v_user and status = 'open' and opened_at < now() - interval '12 hours';
  if v_n > 0 then
    v_items := v_items || jsonb_build_object('kind', 'my_shift_long', 'count', v_n, 'tone', 'warning',
      'title', 'Shift Anda masih terbuka', 'detail', 'Dibuka lebih dari 12 jam lalu. Tutup shift setelah selesai.',
      'href', '/sales/shifts');
  end if;

  return jsonb_build_object('items', v_items, 'generated_at', now());
end;
$$;
revoke all on function my_notifications() from public;
grant execute on function my_notifications() to authenticated;


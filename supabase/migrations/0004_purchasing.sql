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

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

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

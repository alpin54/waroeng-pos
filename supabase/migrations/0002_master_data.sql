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

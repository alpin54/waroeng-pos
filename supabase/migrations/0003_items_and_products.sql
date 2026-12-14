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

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

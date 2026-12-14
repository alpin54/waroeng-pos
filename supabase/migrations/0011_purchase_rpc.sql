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

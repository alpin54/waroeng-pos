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

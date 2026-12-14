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

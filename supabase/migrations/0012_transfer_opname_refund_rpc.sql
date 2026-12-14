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

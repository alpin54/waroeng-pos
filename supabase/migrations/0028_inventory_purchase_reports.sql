-- 0028: Purchasing, chicken processing and inventory reports.
--
-- Same rules as 0026: owner/admin only, Asia/Jakarta days, owner = all
-- outlets, admin = assigned outlets, and "all outlets" also covers
-- locations without an outlet. Inventory figures are read from the
-- movement ledger and balances, never recomputed from documents, so they
-- agree with the stock pages.

-- Locations in scope. Internal.
create or replace function _report_locations(p_outlets uuid[], p_central boolean)
returns uuid[]
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(array_agg(id), '{}')
  from inventory_locations
  where outlet_id = any(p_outlets) or (p_central and outlet_id is null)
$$;

revoke all on function _report_locations(uuid[], boolean) from public, authenticated, anon;

-- ---------------------------------------------------------------------
-- Purchases by purchase date (receiving location in scope).

create or replace function purchase_report(p_start date, p_end date, p_outlet_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_outlets uuid[] := _report_outlets(p_outlet_id);
  v_locs uuid[] := _report_locations(v_outlets, p_outlet_id is null);
  v_result jsonb;
begin
  perform _report_check_range(p_start, p_end);

  with p as (
    select pu.id, pu.invoice_number, pu.purchase_date, pu.is_chicken_purchase, pu.total_cost, pu.payment_status,
      pu.supplier_id, pu.receiving_location_id,
      coalesce((select sum(amount) from purchase_payments pp where pp.purchase_id = pu.id), 0) as paid,
      cd.total_weight_kg, cd.total_chickens
    from purchases pu
    left join chicken_purchase_details cd on cd.purchase_id = pu.id
    where pu.purchase_date between p_start and p_end
      and pu.receiving_location_id = any(v_locs)
  )
  select jsonb_build_object(
    'totals', (
      select jsonb_build_object(
        'count', count(*),
        'total_cost', coalesce(sum(total_cost), 0),
        'paid', coalesce(sum(least(paid, total_cost)), 0),
        'outstanding', coalesce(sum(greatest(total_cost - paid, 0)), 0),
        'chicken_count', count(*) filter (where is_chicken_purchase),
        'chicken_cost', coalesce(sum(total_cost) filter (where is_chicken_purchase), 0),
        'chicken_kg', coalesce(sum(total_weight_kg), 0),
        'chicken_birds', coalesce(sum(total_chickens), 0),
        'avg_price_per_kg', case when coalesce(sum(total_weight_kg), 0) > 0
          then round(sum(total_cost) filter (where is_chicken_purchase) / sum(total_weight_kg), 2) end,
        'avg_cost_per_bird', case when coalesce(sum(total_chickens), 0) > 0
          then round(sum(total_cost) filter (where is_chicken_purchase) / sum(total_chickens), 2) end,
        'avg_weight_per_bird', case when coalesce(sum(total_chickens), 0) > 0
          then round(sum(total_weight_kg) / sum(total_chickens), 3) end,
        'other_count', count(*) filter (where not is_chicken_purchase),
        'other_cost', coalesce(sum(total_cost) filter (where not is_chicken_purchase), 0)
      ) from p
    ),
    'by_supplier', coalesce((
      select jsonb_agg(jsonb_build_object(
        'supplier', s.name, 'count', t.count, 'total_cost', t.total_cost, 'paid', t.paid,
        'outstanding', t.outstanding, 'chicken_kg', t.kg, 'chicken_birds', t.birds
      ) order by t.total_cost desc, s.name)
      from (
        select supplier_id, count(*) as count, sum(total_cost) as total_cost, sum(least(paid, total_cost)) as paid,
          sum(greatest(total_cost - paid, 0)) as outstanding,
          coalesce(sum(total_weight_kg), 0) as kg, coalesce(sum(total_chickens), 0) as birds
        from p group by supplier_id
      ) t join suppliers s on s.id = t.supplier_id
    ), '[]'::jsonb),
    'by_location', coalesce((
      select jsonb_agg(jsonb_build_object(
        'location', l.name, 'count', t.count, 'total_cost', t.total_cost,
        'chicken_cost', t.chicken_cost, 'other_cost', t.other_cost
      ) order by t.total_cost desc, l.name)
      from (
        select receiving_location_id, count(*) as count, sum(total_cost) as total_cost,
          coalesce(sum(total_cost) filter (where is_chicken_purchase), 0) as chicken_cost,
          coalesce(sum(total_cost) filter (where not is_chicken_purchase), 0) as other_cost
        from p group by receiving_location_id
      ) t join inventory_locations l on l.id = t.receiving_location_id
    ), '[]'::jsonb),
    'by_payment_status', coalesce((
      select jsonb_agg(jsonb_build_object(
        'status', payment_status, 'count', count, 'total_cost', total_cost, 'outstanding', outstanding
      ) order by payment_status)
      from (
        select payment_status, count(*) as count, sum(total_cost) as total_cost,
          sum(greatest(total_cost - paid, 0)) as outstanding
        from p group by payment_status
      ) t
    ), '[]'::jsonb),
    'chicken_purchases', coalesce((
      select jsonb_agg(jsonb_build_object(
        'invoice', p.invoice_number, 'date', p.purchase_date, 'supplier', s.name, 'location', l.name,
        'kg', p.total_weight_kg, 'birds', p.total_chickens, 'total_cost', p.total_cost,
        'price_per_kg', round(p.total_cost / nullif(p.total_weight_kg, 0), 2),
        'cost_per_bird', round(p.total_cost / nullif(p.total_chickens, 0), 2),
        'payment_status', p.payment_status
      ) order by p.purchase_date, p.invoice_number)
      from p
      join suppliers s on s.id = p.supplier_id
      join inventory_locations l on l.id = p.receiving_location_id
      where p.is_chicken_purchase
    ), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;

revoke all on function purchase_report(date, date, uuid) from public;
grant execute on function purchase_report(date, date, uuid) to authenticated;

-- ---------------------------------------------------------------------
-- Chicken processing (cutting) by processing time.

create or replace function chicken_processing_report(p_start date, p_end date, p_outlet_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_outlets uuid[] := _report_outlets(p_outlet_id);
  v_locs uuid[] := _report_locations(v_outlets, p_outlet_id is null);
  v_result jsonb;
begin
  perform _report_check_range(p_start, p_end);

  with b as (
    select c.* from chicken_processing_batches c
    where c.processed_at >= _jkt_start(p_start) and c.processed_at < _jkt_start(p_end + 1)
      and c.processing_location_id = any(v_locs)
  ),
  i as (
    select ci.*, ii.name as item_name
    from chicken_processing_items ci
    join b on b.id = ci.batch_id
    join inventory_items ii on ii.id = ci.inventory_item_id
  )
  select jsonb_build_object(
    'totals', jsonb_build_object(
      'batches', (select count(*) from b),
      'chickens_processed', (select coalesce(sum(chickens_processed), 0) from b),
      'batch_cost', (select coalesce(sum(allocatable_cost + abnormal_waste_cost), 0) from b),
      'allocated_cost', (select coalesce(sum(allocated_total_cost), 0) from i),
      'abnormal_waste_cost', (select coalesce(sum(abnormal_waste_cost), 0) from b),
      'expected_pieces', (select coalesce(sum(expected_quantity), 0) from i),
      'actual_pieces', (select coalesce(sum(actual_quantity), 0) from i)
    ),
    'by_part', coalesce((
      select jsonb_agg(jsonb_build_object(
        'item', item_name, 'expected', expected, 'actual', actual, 'variance', actual - expected,
        'variance_pct', case when expected > 0 then round((actual - expected) * 100 / expected, 1) end,
        'allocated_cost', allocated, 'avg_unit_cost', case when actual > 0 then round(allocated / actual, 2) end
      ) order by item_name)
      from (
        select item_name, sum(expected_quantity) as expected, sum(actual_quantity) as actual,
          sum(allocated_total_cost) as allocated
        from i group by item_name
      ) t
    ), '[]'::jsonb),
    'batches', coalesce((
      select jsonb_agg(jsonb_build_object(
        'processed_at', b.processed_at, 'invoice', pu.invoice_number, 'location', l.name,
        'chickens', b.chickens_processed,
        'expected', (select coalesce(sum(expected_quantity), 0) from chicken_processing_items x where x.batch_id = b.id),
        'actual', (select coalesce(sum(actual_quantity), 0) from chicken_processing_items x where x.batch_id = b.id),
        'cost', b.allocatable_cost + b.abnormal_waste_cost,
        'abnormal_waste_cost', b.abnormal_waste_cost
      ) order by b.processed_at)
      from b
      join purchases pu on pu.id = b.purchase_id
      join inventory_locations l on l.id = b.processing_location_id
    ), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;

revoke all on function chicken_processing_report(date, date, uuid) from public;
grant execute on function chicken_processing_report(date, date, uuid) to authenticated;

-- ---------------------------------------------------------------------
-- Current stock and valuation (moving weighted-average cost).

create or replace function inventory_valuation_report(p_outlet_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_outlets uuid[] := _report_outlets(p_outlet_id);
  v_locs uuid[] := _report_locations(v_outlets, p_outlet_id is null);
  v_result jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object(
    'item', ii.name, 'sku', ii.sku, 'type', ii.type, 'unit', u.code, 'location', l.name,
    'quantity', b.quantity_on_hand, 'average_cost', round(b.average_unit_cost, 2),
    'value', round(b.quantity_on_hand * b.average_unit_cost, 2),
    'min_stock', ii.min_stock_threshold,
    'low', ii.min_stock_threshold > 0 and b.quantity_on_hand <= ii.min_stock_threshold
  ) order by ii.type, ii.name, l.name), '[]'::jsonb)
  into v_result
  from inventory_balances b
  join inventory_items ii on ii.id = b.inventory_item_id
  join inventory_locations l on l.id = b.location_id
  join units u on u.id = ii.base_unit_id
  where b.location_id = any(v_locs)
    and ii.is_active
    and (b.quantity_on_hand <> 0 or ii.min_stock_threshold > 0);

  return v_result;
end;
$$;

revoke all on function inventory_valuation_report(uuid) from public;
grant execute on function inventory_valuation_report(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- Stock movement summary per item and location: opening balance (ledger
-- before the period), movements in the period by type, closing balance.

create or replace function inventory_movement_report(p_start date, p_end date, p_outlet_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_outlets uuid[] := _report_outlets(p_outlet_id);
  v_locs uuid[] := _report_locations(v_outlets, p_outlet_id is null);
  v_t0 timestamptz := _jkt_start(p_start);
  v_t1 timestamptz := _jkt_start(p_end + 1);
  v_result jsonb;
begin
  perform _report_check_range(p_start, p_end);

  with m as (
    select inventory_item_id, location_id, movement_type, quantity, total_cost, created_at
    from inventory_movements
    where location_id = any(v_locs) and created_at < v_t1
  ),
  t as (
    select inventory_item_id, location_id,
      coalesce(sum(quantity) filter (where created_at < v_t0), 0) as opening,
      coalesce(sum(quantity) filter (where created_at >= v_t0 and movement_type in ('purchase', 'opening_balance')), 0) as purchased,
      coalesce(sum(quantity) filter (where created_at >= v_t0 and movement_type = 'chicken_processing_output'), 0) as produced,
      coalesce(sum(-quantity) filter (where created_at >= v_t0 and movement_type = 'chicken_processing_input'), 0) as processed,
      coalesce(sum(-quantity) filter (where created_at >= v_t0 and movement_type in ('sales_deduction', 'sales_return')), 0) as sold,
      coalesce(sum(quantity) filter (where created_at >= v_t0 and movement_type = 'transfer_in'), 0) as transfer_in,
      coalesce(sum(-quantity) filter (where created_at >= v_t0 and movement_type = 'transfer_out'), 0) as transfer_out,
      coalesce(sum(quantity) filter (where created_at >= v_t0 and movement_type in ('stock_opname', 'stock_adjustment')), 0) as adjusted,
      coalesce(sum(-quantity) filter (where created_at >= v_t0 and movement_type = 'waste'), 0) as wasted,
      coalesce(sum(quantity), 0) as closing,
      coalesce(sum(-total_cost) filter (where created_at >= v_t0 and movement_type in ('sales_deduction', 'sales_return')), 0) as sold_cost
    from m group by inventory_item_id, location_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'item', ii.name, 'type', ii.type, 'unit', u.code, 'location', l.name,
    'opening', t.opening, 'purchased', t.purchased, 'produced', t.produced, 'processed', t.processed,
    'sold', t.sold, 'transfer_in', t.transfer_in, 'transfer_out', t.transfer_out,
    'adjusted', t.adjusted, 'wasted', t.wasted, 'closing', t.closing,
    'sold_cost', round(t.sold_cost, 2)
  ) order by ii.type, ii.name, l.name), '[]'::jsonb)
  into v_result
  from t
  join inventory_items ii on ii.id = t.inventory_item_id
  join inventory_locations l on l.id = t.location_id
  join units u on u.id = ii.base_unit_id
  where t.opening <> 0 or t.closing <> 0 or t.purchased <> 0 or t.produced <> 0 or t.processed <> 0
     or t.sold <> 0 or t.transfer_in <> 0 or t.transfer_out <> 0 or t.adjusted <> 0 or t.wasted <> 0;

  return v_result;
end;
$$;

revoke all on function inventory_movement_report(date, date, uuid) from public;
grant execute on function inventory_movement_report(date, date, uuid) to authenticated;

-- ---------------------------------------------------------------------
-- Transfers (by transfer date) that leave or enter a location in scope.

create or replace function stock_transfer_report(p_start date, p_end date, p_outlet_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_outlets uuid[] := _report_outlets(p_outlet_id);
  v_locs uuid[] := _report_locations(v_outlets, p_outlet_id is null);
  v_result jsonb;
begin
  perform _report_check_range(p_start, p_end);

  select coalesce(jsonb_agg(jsonb_build_object(
    'number', t.transfer_number, 'date', t.transfer_date, 'status', t.status,
    'from', src.name, 'to', dst.name,
    'lines', x.lines, 'quantity_sent', x.sent, 'quantity_received', x.received,
    'value_sent', round(x.value_sent, 2),
    'shortfall_value', case when t.status = 'received' then round(x.shortfall_value, 2) else 0 end
  ) order by t.transfer_date, t.transfer_number), '[]'::jsonb)
  into v_result
  from stock_transfers t
  join inventory_locations src on src.id = t.source_location_id
  join inventory_locations dst on dst.id = t.destination_location_id
  cross join lateral (
    select count(*) as lines, sum(i.quantity_sent) as sent, sum(i.quantity_received) as received,
      sum(i.quantity_sent * i.unit_cost) as value_sent,
      sum(greatest(i.quantity_sent - coalesce(i.quantity_received, i.quantity_sent), 0) * i.unit_cost) as shortfall_value
    from stock_transfer_items i where i.transfer_id = t.id
  ) x
  where t.transfer_date between p_start and p_end
    and (t.source_location_id = any(v_locs) or t.destination_location_id = any(v_locs));

  return v_result;
end;
$$;

revoke all on function stock_transfer_report(date, date, uuid) from public;
grant execute on function stock_transfer_report(date, date, uuid) to authenticated;

-- ---------------------------------------------------------------------
-- Stock opname (by opname date) with gain/loss value.

create or replace function stock_opname_report(p_start date, p_end date, p_outlet_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_outlets uuid[] := _report_outlets(p_outlet_id);
  v_locs uuid[] := _report_locations(v_outlets, p_outlet_id is null);
  v_result jsonb;
begin
  perform _report_check_range(p_start, p_end);

  select coalesce(jsonb_agg(jsonb_build_object(
    'number', o.opname_number, 'date', o.opname_date, 'status', o.status, 'location', l.name,
    'lines', x.lines, 'lines_with_difference', x.diff_lines,
    'gain_value', round(x.gain, 2), 'loss_value', round(x.loss, 2), 'net_value', round(x.gain - x.loss, 2)
  ) order by o.opname_date, o.opname_number), '[]'::jsonb)
  into v_result
  from stock_opnames o
  join inventory_locations l on l.id = o.location_id
  cross join lateral (
    select count(*) as lines, count(*) filter (where i.difference_quantity <> 0) as diff_lines,
      coalesce(sum(i.difference_value) filter (where i.difference_value > 0), 0) as gain,
      coalesce(sum(-i.difference_value) filter (where i.difference_value < 0), 0) as loss
    from stock_opname_items i where i.opname_id = o.id
  ) x
  where o.opname_date between p_start and p_end and o.location_id = any(v_locs);

  return v_result;
end;
$$;

revoke all on function stock_opname_report(date, date, uuid) from public;
grant execute on function stock_opname_report(date, date, uuid) to authenticated;

-- ---------------------------------------------------------------------
-- Waste by reason and item.

create or replace function waste_report(p_start date, p_end date, p_outlet_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_outlets uuid[] := _report_outlets(p_outlet_id);
  v_locs uuid[] := _report_locations(v_outlets, p_outlet_id is null);
  v_result jsonb;
begin
  perform _report_check_range(p_start, p_end);

  select coalesce(jsonb_agg(jsonb_build_object(
    'reason', t.reason, 'item', ii.name, 'unit', u.code, 'location', l.name,
    'entries', t.entries, 'quantity', t.quantity, 'cost', round(t.cost, 2)
  ) order by t.cost desc, ii.name), '[]'::jsonb)
  into v_result
  from (
    select reason, inventory_item_id, location_id, count(*) as entries, sum(quantity) as quantity, sum(total_cost) as cost
    from inventory_wastes
    where wasted_at >= _jkt_start(p_start) and wasted_at < _jkt_start(p_end + 1) and location_id = any(v_locs)
    group by reason, inventory_item_id, location_id
  ) t
  join inventory_items ii on ii.id = t.inventory_item_id
  join inventory_locations l on l.id = t.location_id
  join units u on u.id = ii.base_unit_id;

  return v_result;
end;
$$;

revoke all on function waste_report(date, date, uuid) from public;
grant execute on function waste_report(date, date, uuid) to authenticated;

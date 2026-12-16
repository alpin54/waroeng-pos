-- 0026: Reporting layer (dashboard, financial, sales, cash flow, chicken).
--
-- Replaces the 0014 report functions, which:
--   * grouped by sold_at::date (UTC days, not Asia/Jakarta days);
--   * let an admin see every outlet when no outlet was chosen;
--   * counted voided expenses;
--   * subtracted refunds of void / fully refunded sales twice, ignored the
--     refund approval status, and left restocked cost inside COGS;
--   * built cash flow from cash_movements only (cash drawer), missing
--     non-cash sales, purchase payments and non-cash expenses.
--
-- Definitions (all days are Asia/Jakarta calendar days):
--   Gross sales      = SUM(sales.subtotal) of non-void sales, by sale time.
--                      (subtotal = sum of line totals, after line discounts)
--   Discounts        = SUM(sales.discount) of those sales (order discounts).
--   Sales returns    = approved refunds (kind 'refund') of non-void sales,
--                      by approval time.
--   Net sales        = Gross sales - Discounts - Sales returns.
--   COGS             = HPP snapshot of non-void sales (by sale time)
--                      - cost of restocked returns (by approval time).
--                      Returned goods that are NOT restocked stay in COGS.
--   Gross profit     = Net sales - COGS.
--   Operating exp.   = posted expenses, by expense date. Central expenses
--                      (no outlet) are included only for "all outlets".
--   Inventory losses = recorded waste (inventory_wastes, incl. transfer
--                      shortfalls) + net stock opname / adjustment
--                      write-downs (gains reduce it) + abnormal chicken
--                      processing waste + cost of voided sales that was not
--                      restocked. None of these are inside COGS, so they are
--                      not counted twice.
--   Operating profit = Gross profit - Operating expenses - Inventory losses.
--   A void cancels the sale: it is excluded from sales and COGS entirely.
--   Tax and service charge are reported separately, outside net sales.
--
-- Cash flow uses actual money movements, not profit:
--   in : sale payments (every method, every sale incl. later voided ones)
--   out: approved refunds/voids (by refund method), purchase payments,
--        posted expenses.
--
-- Scope: owner = all outlets; admin = assigned outlets. "All outlets" also
-- includes locations and expenses without an outlet (central). Cashiers
-- cannot call any report function.

drop function if exists cash_flow_summary(date, date, uuid);

-- ---------------------------------------------------------------------
-- Scope helper: outlet ids the caller may report on.

create or replace function _report_outlets(p_outlet_id uuid)
returns uuid[]
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_ids uuid[];
begin
  perform _require_active_user();
  if not auth_is_owner_or_admin() then
    raise exception 'Hanya owner atau admin yang dapat melihat laporan' using errcode = '42501';
  end if;
  if p_outlet_id is not null then
    if not auth_has_outlet_access(p_outlet_id) then
      raise exception 'Anda tidak memiliki akses ke outlet ini' using errcode = '42501';
    end if;
    return array[p_outlet_id];
  end if;
  select coalesce(array_agg(id), '{}') into v_ids from outlets where auth_has_outlet_access(id);
  return v_ids;
end;
$$;

revoke all on function _report_outlets(uuid) from public, authenticated, anon;

create or replace function _jkt_start(p_day date)
returns timestamptz
language sql
immutable
as $$ select (p_day::timestamp at time zone 'Asia/Jakarta') $$;

create or replace function _jkt_day(p_ts timestamptz)
returns date
language sql
immutable
as $$ select (p_ts at time zone 'Asia/Jakarta')::date $$;

-- Default privileges grant execute on new functions; these are internal.
revoke all on function _jkt_start(date) from public, authenticated, anon;
revoke all on function _jkt_day(timestamptz) from public, authenticated, anon;

create or replace function _report_check_range(p_start date, p_end date, p_max_days integer default 3660)
returns void
language plpgsql
immutable
as $$
begin
  if p_start is null or p_end is null then
    raise exception 'Periode laporan wajib diisi';
  end if;
  if p_end < p_start then
    raise exception 'Tanggal akhir tidak boleh sebelum tanggal awal';
  end if;
  if p_end - p_start + 1 > p_max_days then
    raise exception 'Periode laporan terlalu panjang (maksimal % hari)', p_max_days;
  end if;
end;
$$;

revoke all on function _report_check_range(date, date, integer) from public, authenticated, anon;

-- ---------------------------------------------------------------------
-- P&L components per Jakarta day. Internal (no access checks).

create or replace function _pnl_by_day(p_start date, p_end date, p_outlets uuid[], p_central boolean)
returns table (
  day date,
  gross_sales numeric,
  discounts numeric,
  tax numeric,
  service_charge numeric,
  transactions bigint,
  cogs_sold numeric,
  returns numeric,
  refund_count bigint,
  cogs_returned numeric,
  void_count bigint,
  void_loss numeric,
  expenses numeric,
  waste_loss numeric,
  adjustment_loss numeric,
  processing_loss numeric
)
language sql
stable
security definer
set search_path = public
as $$
  with bounds as (
    select _jkt_start(p_start) as t0, _jkt_start(p_end + 1) as t1
  ),
  scoped_locations as (
    select il.id from inventory_locations il
    where il.outlet_id = any(p_outlets) or (p_central and il.outlet_id is null)
  ),
  sale_rows as (
    select _jkt_day(s.sold_at) as day, s.subtotal, s.discount, s.tax, s.service_charge, s.total_hpp
    from sales s, bounds b
    where s.sold_at >= b.t0 and s.sold_at < b.t1
      and s.status <> 'void'
      and s.outlet_id = any(p_outlets)
  ),
  refund_base as (
    select r.id, _jkt_day(r.approved_at) as day, r.total_refund_amount, s.status as sale_status, s.total_hpp
    from sale_refunds r
    join sales s on s.id = r.sale_id
    cross join bounds b
    where r.status = 'approved'
      and r.approved_at >= b.t0 and r.approved_at < b.t1
      and s.outlet_id = any(p_outlets)
  ),
  restocked as (
    select m.reference_id, sum(m.total_cost) as cost
    from inventory_movements m
    where m.movement_type = 'sales_return' and m.reference_type = 'sale_refund'
      and m.reference_id in (select id from refund_base)
    group by m.reference_id
  ),
  refund_rows as (
    select rb.day, rb.sale_status, rb.total_refund_amount, rb.total_hpp, coalesce(rs.cost, 0) as restocked
    from refund_base rb left join restocked rs on rs.reference_id = rb.id
  ),
  events as (
    select day, subtotal as gross_sales, discount as discounts, tax, service_charge, 1::bigint as transactions,
           total_hpp as cogs_sold, 0::numeric as returns, 0::bigint as refund_count, 0::numeric as cogs_returned,
           0::bigint as void_count, 0::numeric as void_loss, 0::numeric as expenses, 0::numeric as waste_loss,
           0::numeric as adjustment_loss, 0::numeric as processing_loss
    from sale_rows
    union all
    select day, 0, 0, 0, 0, 0, 0,
           case when sale_status <> 'void' then total_refund_amount else 0 end,
           case when sale_status <> 'void' then 1 else 0 end,
           case when sale_status <> 'void' then restocked else 0 end,
           case when sale_status = 'void' then 1 else 0 end,
           case when sale_status = 'void' then greatest(total_hpp - restocked, 0) else 0 end,
           0, 0, 0, 0
    from refund_rows
    union all
    select e.expense_date, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, e.amount, 0, 0, 0
    from expenses e
    where e.status = 'posted'
      and e.expense_date between p_start and p_end
      and (e.outlet_id = any(p_outlets) or (p_central and e.outlet_id is null))
    union all
    select _jkt_day(w.wasted_at), 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, w.total_cost, 0, 0
    from inventory_wastes w, bounds b
    where w.wasted_at >= b.t0 and w.wasted_at < b.t1
      and w.location_id in (select id from scoped_locations)
    union all
    -- Opname / adjustment movements: negative quantity = write-down (loss).
    select _jkt_day(m.created_at), 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, -m.total_cost, 0
    from inventory_movements m, bounds b
    where m.movement_type in ('stock_opname', 'stock_adjustment')
      and m.created_at >= b.t0 and m.created_at < b.t1
      and m.location_id in (select id from scoped_locations)
    union all
    select _jkt_day(c.processed_at), 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, c.abnormal_waste_cost
    from chicken_processing_batches c, bounds b
    where c.processed_at >= b.t0 and c.processed_at < b.t1
      and c.abnormal_waste_cost <> 0
      and c.processing_location_id in (select id from scoped_locations)
  )
  select day,
    sum(gross_sales), sum(discounts), sum(tax), sum(service_charge), sum(transactions),
    sum(cogs_sold), sum(returns), sum(refund_count), sum(cogs_returned), sum(void_count), sum(void_loss),
    sum(expenses), sum(waste_loss), sum(adjustment_loss), sum(processing_loss)
  from events
  group by day
$$;

revoke all on function _pnl_by_day(date, date, uuid[], boolean) from public, authenticated, anon;

-- Totals for a period, as jsonb. Internal.
create or replace function _financial_totals(p_start date, p_end date, p_outlets uuid[], p_central boolean)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with t as (
    select
      coalesce(sum(gross_sales), 0) as gross_sales,
      coalesce(sum(discounts), 0) as discounts,
      coalesce(sum(tax), 0) as tax,
      coalesce(sum(service_charge), 0) as service_charge,
      coalesce(sum(transactions), 0) as transactions,
      coalesce(sum(cogs_sold), 0) as cogs_sold,
      coalesce(sum(returns), 0) as returns,
      coalesce(sum(refund_count), 0) as refund_count,
      coalesce(sum(cogs_returned), 0) as cogs_returned,
      coalesce(sum(void_count), 0) as void_count,
      coalesce(sum(void_loss), 0) as void_loss,
      coalesce(sum(expenses), 0) as expenses,
      coalesce(sum(waste_loss), 0) as waste_loss,
      coalesce(sum(adjustment_loss), 0) as adjustment_loss,
      coalesce(sum(processing_loss), 0) as processing_loss
    from _pnl_by_day(p_start, p_end, p_outlets, p_central)
  ),
  d as (
    select t.*,
      gross_sales - discounts - returns as net_sales,
      cogs_sold - cogs_returned as cogs,
      waste_loss + adjustment_loss + processing_loss + void_loss as losses
    from t
  )
  select jsonb_build_object(
    'gross_sales', round(gross_sales, 2),
    'discounts', round(discounts, 2),
    'sales_returns', round(returns, 2),
    'refund_count', refund_count,
    'net_sales', round(net_sales, 2),
    'tax', round(tax, 2),
    'service_charge', round(service_charge, 2),
    'transactions', transactions,
    'average_transaction', case when transactions > 0 then round((gross_sales - discounts) / transactions, 2) else 0 end,
    'cogs_sold', round(cogs_sold, 2),
    'cogs_returned', round(cogs_returned, 2),
    'cogs', round(cogs, 2),
    'gross_profit', round(net_sales - cogs, 2),
    'gross_margin_pct', case when net_sales > 0 then round((net_sales - cogs) * 100 / net_sales, 2) else null end,
    'operating_expenses', round(expenses, 2),
    'inventory_losses', round(losses, 2),
    'loss_waste', round(waste_loss, 2),
    'loss_stock_adjustment', round(adjustment_loss, 2),
    'loss_chicken_processing', round(processing_loss, 2),
    'loss_void_not_restocked', round(void_loss, 2),
    'void_count', void_count,
    'operating_profit', round(net_sales - cogs - expenses - losses, 2)
  )
  from d
$$;

revoke all on function _financial_totals(date, date, uuid[], boolean) from public, authenticated, anon;

-- ---------------------------------------------------------------------
-- Public report functions (owner/admin).

drop function if exists financial_report(date, date, uuid);
create function financial_report(p_start date, p_end date, p_outlet_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_outlets uuid[] := _report_outlets(p_outlet_id);
begin
  perform _report_check_range(p_start, p_end);
  return _financial_totals(p_start, p_end, v_outlets, p_outlet_id is null)
    || jsonb_build_object('includes_central', p_outlet_id is null);
end;
$$;

revoke all on function financial_report(date, date, uuid) from public;
grant execute on function financial_report(date, date, uuid) to authenticated;

-- One row per day / week (Monday) / month / year, including empty buckets.
create or replace function report_timeseries(
  p_start date,
  p_end date,
  p_outlet_id uuid default null,
  p_granularity text default 'day'
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_outlets uuid[] := _report_outlets(p_outlet_id);
  v_result jsonb;
begin
  if p_granularity is null or p_granularity not in ('day', 'week', 'month', 'year') then
    raise exception 'Granularitas harus day, week, month atau year';
  end if;
  perform _report_check_range(p_start, p_end, case when p_granularity = 'day' then 400 else 3660 end);

  with buckets as (
    select g::date as bucket
    from generate_series(date_trunc(p_granularity, p_start::timestamp), p_end::timestamp, ('1 ' || p_granularity)::interval) g
  ),
  rows as (
    select date_trunc(p_granularity, r.day::timestamp)::date as bucket, r.*
    from _pnl_by_day(p_start, p_end, v_outlets, p_outlet_id is null) r
  ),
  agg as (
    select bucket,
      sum(gross_sales) as gross_sales, sum(discounts) as discounts, sum(returns) as returns,
      sum(transactions) as transactions, sum(cogs_sold - cogs_returned) as cogs, sum(expenses) as expenses,
      sum(waste_loss + adjustment_loss + processing_loss + void_loss) as losses
    from rows group by bucket
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'bucket', b.bucket,
    'gross_sales', round(coalesce(a.gross_sales, 0), 2),
    'net_sales', round(coalesce(a.gross_sales - a.discounts - a.returns, 0), 2),
    'transactions', coalesce(a.transactions, 0),
    'cogs', round(coalesce(a.cogs, 0), 2),
    'gross_profit', round(coalesce(a.gross_sales - a.discounts - a.returns - a.cogs, 0), 2),
    'expenses', round(coalesce(a.expenses, 0), 2),
    'losses', round(coalesce(a.losses, 0), 2),
    'operating_profit', round(coalesce(a.gross_sales - a.discounts - a.returns - a.cogs - a.expenses - a.losses, 0), 2)
  ) order by b.bucket), '[]'::jsonb)
  into v_result
  from buckets b left join agg a on a.bucket = b.bucket;

  return v_result;
end;
$$;

revoke all on function report_timeseries(date, date, uuid, text) from public;
grant execute on function report_timeseries(date, date, uuid, text) to authenticated;

-- ---------------------------------------------------------------------
-- Sales breakdown by product, category, order type, cashier, outlet or
-- payment method. Basis: non-void sales in the period by sale time, with
-- approved refunds of those sales (whenever approved). Order discounts are
-- allocated to lines in proportion to line totals.

create or replace function sales_breakdown(
  p_start date,
  p_end date,
  p_outlet_id uuid default null,
  p_dimension text default 'product',
  p_limit integer default 100
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_outlets uuid[] := _report_outlets(p_outlet_id);
  v_limit integer := least(greatest(coalesce(p_limit, 100), 1), 1000);
  v_result jsonb;
begin
  perform _report_check_range(p_start, p_end);
  if p_dimension not in ('product', 'category', 'order_type', 'cashier', 'outlet', 'payment_method') then
    raise exception 'Dimensi laporan tidak dikenal';
  end if;

  if p_dimension = 'payment_method' then
    with s as (
      select id from sales
      where sold_at >= _jkt_start(p_start) and sold_at < _jkt_start(p_end + 1)
        and status <> 'void' and outlet_id = any(v_outlets)
    ),
    paid as (
      select p.payment_method::text as key, sum(p.amount) as amount, count(distinct p.sale_id) as transactions
      from sale_payments p join s on s.id = p.sale_id group by p.payment_method
    ),
    refunded as (
      select r.refund_method::text as key, sum(r.total_refund_amount) as amount
      from sale_refunds r join s on s.id = r.sale_id
      where r.status = 'approved' group by r.refund_method
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'key', k.key, 'label', k.key,
      'transactions', coalesce(paid.transactions, 0),
      'quantity', null,
      'gross_sales', round(coalesce(paid.amount, 0), 2),
      'discounts', 0,
      'returns', round(coalesce(refunded.amount, 0), 2),
      'net_sales', round(coalesce(paid.amount, 0) - coalesce(refunded.amount, 0), 2),
      'cogs', null, 'gross_profit', null
    ) order by coalesce(paid.amount, 0) - coalesce(refunded.amount, 0) desc), '[]'::jsonb)
    into v_result
    from (select key from paid union select key from refunded) k
    left join paid on paid.key = k.key
    left join refunded on refunded.key = k.key;
    return v_result;
  end if;

  with s as (
    select * from sales
    where sold_at >= _jkt_start(p_start) and sold_at < _jkt_start(p_end + 1)
      and status <> 'void' and outlet_id = any(v_outlets)
  ),
  li as (
    select si.id, si.sale_id, si.product_id, si.variant_id, si.product_name_snapshot, si.created_at,
      si.quantity, si.line_total, si.unit_hpp_snapshot,
      s.outlet_id, s.cashier_id, s.order_type,
      case when s.subtotal > 0 then si.line_total * s.discount / s.subtotal else 0 end as alloc_discount,
      coalesce(rf.amount, 0) as refunded_amount,
      coalesce(rf.qty, 0) as refunded_qty,
      coalesce(rf.restock_qty, 0) as restock_qty
    from sale_items si
    join s on s.id = si.sale_id
    left join lateral (
      select sum(x.quantity) as qty, sum(x.refund_amount) as amount,
             sum(x.quantity) filter (where x.restock) as restock_qty
      from sale_refund_items x join sale_refunds r on r.id = x.refund_id
      where x.sale_item_id = si.id and r.status = 'approved'
    ) rf on true
  ),
  keyed as (
    select li.*,
      case p_dimension
        when 'product' then li.product_id::text || ':' || coalesce(li.variant_id::text, '')
        when 'category' then coalesce(p.category_id::text, 'none')
        when 'order_type' then li.order_type::text
        when 'cashier' then li.cashier_id::text
        when 'outlet' then li.outlet_id::text
      end as key,
      c.name as category_name, pr.full_name as cashier_name, o.name as outlet_name
    from li
    join products p on p.id = li.product_id
    left join categories c on c.id = p.category_id
    left join profiles pr on pr.id = li.cashier_id
    left join outlets o on o.id = li.outlet_id
  ),
  grouped as (
    select key,
      case p_dimension
        when 'product' then (array_agg(product_name_snapshot order by created_at desc))[1]
        when 'category' then coalesce(max(category_name), 'Tanpa kategori')
        when 'order_type' then max(order_type::text)
        when 'cashier' then coalesce(max(cashier_name), '-')
        when 'outlet' then coalesce(max(outlet_name), '-')
      end as label,
      count(distinct sale_id) as transactions,
      sum(quantity - refunded_qty) as quantity,
      sum(line_total) as gross_sales,
      sum(alloc_discount) as discounts,
      sum(refunded_amount) as returns,
      sum((quantity - restock_qty) * unit_hpp_snapshot) as cogs
    from keyed group by key
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'key', key, 'label', label,
    'transactions', transactions,
    'quantity', quantity,
    'gross_sales', round(gross_sales, 2),
    'discounts', round(discounts, 2),
    'returns', round(returns, 2),
    'net_sales', round(gross_sales - discounts - returns, 2),
    'cogs', round(cogs, 2),
    'gross_profit', round(gross_sales - discounts - returns - cogs, 2)
  ) order by gross_sales - discounts - returns desc, label), '[]'::jsonb)
  into v_result
  from (select * from grouped order by gross_sales - discounts - returns desc, label limit v_limit) g;

  return v_result;
end;
$$;

revoke all on function sales_breakdown(date, date, uuid, text, integer) from public;
grant execute on function sales_breakdown(date, date, uuid, text, integer) to authenticated;

-- ---------------------------------------------------------------------
-- Cash flow: actual money in and out by source and payment method.

create or replace function cash_flow_report(p_start date, p_end date, p_outlet_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_outlets uuid[] := _report_outlets(p_outlet_id);
  v_central boolean := p_outlet_id is null;
  v_t0 timestamptz := _jkt_start(p_start);
  v_t1 timestamptz := _jkt_start(p_end + 1);
  v_rows jsonb;
begin
  perform _report_check_range(p_start, p_end);

  with flows as (
    select 'in'::text as direction, 'sales'::text as source, p.payment_method::text as method, p.amount
    from sale_payments p join sales s on s.id = p.sale_id
    where s.sold_at >= v_t0 and s.sold_at < v_t1 and s.outlet_id = any(v_outlets)
    union all
    select 'out', 'refunds', r.refund_method::text, r.total_refund_amount
    from sale_refunds r join sales s on s.id = r.sale_id
    where r.status = 'approved' and r.approved_at >= v_t0 and r.approved_at < v_t1
      and r.total_refund_amount > 0 and s.outlet_id = any(v_outlets)
    union all
    select 'out', 'purchases', pp.payment_method::text, pp.amount
    from purchase_payments pp
    join purchases pu on pu.id = pp.purchase_id
    join inventory_locations il on il.id = pu.receiving_location_id
    where pp.paid_at >= v_t0 and pp.paid_at < v_t1
      and (il.outlet_id = any(v_outlets) or (v_central and il.outlet_id is null))
    union all
    select 'out', 'expenses', e.payment_method::text, e.amount
    from expenses e
    where e.status = 'posted' and e.expense_date between p_start and p_end
      and (e.outlet_id = any(v_outlets) or (v_central and e.outlet_id is null))
  ),
  grouped as (
    select direction, source, method, sum(amount) as amount from flows group by direction, source, method
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'direction', direction, 'source', source, 'method', method, 'amount', round(amount, 2)
  ) order by direction, source, method), '[]'::jsonb)
  into v_rows from grouped;

  return jsonb_build_object(
    'rows', v_rows,
    'cash_in', coalesce((select sum((r->>'amount')::numeric) from jsonb_array_elements(v_rows) r where r->>'direction' = 'in'), 0),
    'cash_out', coalesce((select sum((r->>'amount')::numeric) from jsonb_array_elements(v_rows) r where r->>'direction' = 'out'), 0),
    'net_cash_flow',
      coalesce((select sum(case when r->>'direction' = 'in' then 1 else -1 end * (r->>'amount')::numeric)
                from jsonb_array_elements(v_rows) r), 0),
    'includes_central', v_central
  );
end;
$$;

revoke all on function cash_flow_report(date, date, uuid) from public;
grant execute on function cash_flow_report(date, date, uuid) to authenticated;

-- ---------------------------------------------------------------------
-- Chicken parts: produced, sold, wasted and current stock per item.

create or replace function chicken_usage_report(p_start date, p_end date, p_outlet_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_outlets uuid[] := _report_outlets(p_outlet_id);
  v_central boolean := p_outlet_id is null;
  v_t0 timestamptz := _jkt_start(p_start);
  v_t1 timestamptz := _jkt_start(p_end + 1);
  v_result jsonb;
begin
  perform _report_check_range(p_start, p_end);

  with locs as (
    select id from inventory_locations
    where outlet_id = any(v_outlets) or (v_central and outlet_id is null)
  ),
  items as (
    select id, name, type from inventory_items
    where type in ('whole_chicken', 'chicken_part') and is_active
  ),
  mv as (
    select m.inventory_item_id,
      sum(m.quantity) filter (where m.movement_type = 'chicken_processing_output') as produced,
      sum(-m.quantity) filter (where m.movement_type = 'chicken_processing_input') as processed,
      sum(m.quantity) filter (where m.movement_type = 'purchase') as purchased,
      sum(-m.quantity) filter (where m.movement_type = 'sales_deduction') as sold,
      sum(m.quantity) filter (where m.movement_type = 'sales_return') as returned
    from inventory_movements m
    where m.created_at >= v_t0 and m.created_at < v_t1
      and m.location_id in (select id from locs)
      and m.inventory_item_id in (select id from items)
    group by m.inventory_item_id
  ),
  ws as (
    select w.inventory_item_id, sum(w.quantity) as wasted, sum(w.total_cost) as waste_cost
    from inventory_wastes w
    where w.wasted_at >= v_t0 and w.wasted_at < v_t1 and w.location_id in (select id from locs)
      and w.inventory_item_id in (select id from items)
    group by w.inventory_item_id
  ),
  stock as (
    select b.inventory_item_id, sum(b.quantity_on_hand) as on_hand
    from inventory_balances b
    where b.location_id in (select id from locs) and b.inventory_item_id in (select id from items)
    group by b.inventory_item_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'item_id', i.id, 'name', i.name, 'type', i.type,
    'purchased', coalesce(mv.purchased, 0),
    'processed', coalesce(mv.processed, 0),
    'produced', coalesce(mv.produced, 0),
    'sold', coalesce(mv.sold, 0) - coalesce(mv.returned, 0),
    'wasted', coalesce(ws.wasted, 0),
    'waste_cost', round(coalesce(ws.waste_cost, 0), 2),
    'on_hand', coalesce(stock.on_hand, 0)
  ) order by i.type desc, i.name), '[]'::jsonb)
  into v_result
  from items i
  left join mv on mv.inventory_item_id = i.id
  left join ws on ws.inventory_item_id = i.id
  left join stock on stock.inventory_item_id = i.id;

  return v_result;
end;
$$;

revoke all on function chicken_usage_report(date, date, uuid) from public;
grant execute on function chicken_usage_report(date, date, uuid) to authenticated;

-- ---------------------------------------------------------------------
-- Dashboard summary cards.

drop function if exists dashboard_summary(date, date, uuid);
create function dashboard_summary(p_start date, p_end date, p_outlet_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_outlets uuid[] := _report_outlets(p_outlet_id);
  v_central boolean := p_outlet_id is null;
  v_today date := _jkt_day(now());
  v_range jsonb;
  v_purchases numeric;
  v_purchase_count bigint;
begin
  perform _report_check_range(p_start, p_end);
  v_range := _financial_totals(p_start, p_end, v_outlets, v_central);

  select coalesce(sum(pu.total_cost), 0), count(*)
    into v_purchases, v_purchase_count
    from purchases pu join inventory_locations il on il.id = pu.receiving_location_id
    where pu.purchase_date between p_start and p_end
      and (il.outlet_id = any(v_outlets) or (v_central and il.outlet_id is null));

  return v_range || jsonb_build_object(
    'sales_today', (_financial_totals(v_today, v_today, v_outlets, v_central) ->> 'net_sales')::numeric,
    'sales_this_month',
      (_financial_totals(date_trunc('month', v_today)::date, v_today, v_outlets, v_central) ->> 'net_sales')::numeric,
    'purchases_total', round(v_purchases, 2),
    'purchase_count', v_purchase_count,
    'includes_central', v_central
  );
end;
$$;

revoke all on function dashboard_summary(date, date, uuid) from public;
grant execute on function dashboard_summary(date, date, uuid) to authenticated;

-- Dashboard widgets: current state, not period based.
create or replace function dashboard_snapshot(p_outlet_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_outlets uuid[] := _report_outlets(p_outlet_id);
  v_central boolean := p_outlet_id is null;
  v_result jsonb;
begin
  with locs as (
    select il.id, il.name, il.outlet_id from inventory_locations il
    where il.is_active and (il.outlet_id = any(v_outlets) or (v_central and il.outlet_id is null))
  )
  select jsonb_build_object(
    'low_stock', coalesce((
      select jsonb_agg(t.x order by t.ord) from (
        select jsonb_build_object(
          'item', ii.name, 'location', l.name, 'quantity', b.quantity_on_hand,
          'threshold', ii.min_stock_threshold, 'unit', u.code
        ) as x,
        row_number() over (order by b.quantity_on_hand / ii.min_stock_threshold, ii.name) as ord
        from inventory_balances b
        join locs l on l.id = b.location_id
        join inventory_items ii on ii.id = b.inventory_item_id
        join units u on u.id = ii.base_unit_id
        where ii.is_active and ii.min_stock_threshold > 0 and b.quantity_on_hand <= ii.min_stock_threshold
        order by b.quantity_on_hand / ii.min_stock_threshold, ii.name
        limit 15
      ) t
    ), '[]'::jsonb),
    'low_stock_count', (
      select count(*) from inventory_balances b
      join locs l on l.id = b.location_id
      join inventory_items ii on ii.id = b.inventory_item_id
      where ii.is_active and ii.min_stock_threshold > 0 and b.quantity_on_hand <= ii.min_stock_threshold
    ),
    'chicken_stock', coalesce((
      select jsonb_agg(jsonb_build_object(
        'location', l.name, 'item', ii.name, 'type', ii.type, 'quantity', coalesce(b.quantity_on_hand, 0)
      ) order by l.name, ii.type desc, ii.name)
      from locs l
      cross join inventory_items ii
      left join inventory_balances b on b.location_id = l.id and b.inventory_item_id = ii.id
      where ii.is_active and ii.type in ('whole_chicken', 'chicken_part')
    ), '[]'::jsonb),
    'pending_transfers', coalesce((
      select jsonb_agg(t.x order by t.ord) from (
        select jsonb_build_object(
          'id', t.id, 'number', t.transfer_number, 'status', t.status, 'date', t.transfer_date,
          'from', src.name, 'to', dst.name
        ) as x, row_number() over (order by t.created_at desc) as ord
        from stock_transfers t
        join inventory_locations src on src.id = t.source_location_id
        join inventory_locations dst on dst.id = t.destination_location_id
        where t.status in ('draft', 'in_transit')
          and (t.source_location_id in (select id from locs) or t.destination_location_id in (select id from locs))
        order by t.created_at desc
        limit 8
      ) t
    ), '[]'::jsonb),
    'pending_transfer_count', (
      select count(*) from stock_transfers t
      where t.status in ('draft', 'in_transit')
        and (t.source_location_id in (select id from locs) or t.destination_location_id in (select id from locs))
    ),
    'open_shifts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'outlet', o.name, 'cashier', p.full_name, 'opened_at', cs.opened_at, 'opening_cash', cs.opening_cash
      ) order by cs.opened_at)
      from cashier_shifts cs
      join outlets o on o.id = cs.outlet_id
      join profiles p on p.id = cs.cashier_id
      where cs.status = 'open' and cs.outlet_id = any(v_outlets)
    ), '[]'::jsonb),
    'recent_sales', coalesce((
      select jsonb_agg(t.x order by t.ord) from (
        select jsonb_build_object(
          'id', s.id, 'invoice', s.invoice_number, 'outlet', o.name, 'cashier', p.full_name,
          'total', s.grand_total, 'status', s.status, 'sold_at', s.sold_at
        ) as x, row_number() over (order by s.sold_at desc) as ord
        from sales s
        join outlets o on o.id = s.outlet_id
        join profiles p on p.id = s.cashier_id
        where s.outlet_id = any(v_outlets)
        order by s.sold_at desc
        limit 8
      ) t
    ), '[]'::jsonb),
    'recent_purchases', coalesce((
      select jsonb_agg(t.x order by t.ord) from (
        select jsonb_build_object(
          'id', pu.id, 'invoice', pu.invoice_number, 'supplier', sp.name, 'location', l.name,
          'total', pu.total_cost, 'date', pu.purchase_date, 'payment_status', pu.payment_status,
          'is_chicken', pu.is_chicken_purchase
        ) as x, row_number() over (order by pu.purchase_date desc, pu.created_at desc) as ord
        from purchases pu
        join locs l on l.id = pu.receiving_location_id
        join suppliers sp on sp.id = pu.supplier_id
        order by pu.purchase_date desc, pu.created_at desc
        limit 6
      ) t
    ), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;

revoke all on function dashboard_snapshot(uuid) from public;
grant execute on function dashboard_snapshot(uuid) to authenticated;

-- The 0014 low-stock view ignored outlet scope for admins; the dashboard
-- now uses dashboard_snapshot instead.
drop view if exists v_low_stock;

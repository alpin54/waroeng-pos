-- Views and report RPCs. These run as the view/function owner (a
-- privileged role) so they can read cost-bearing tables even though the
-- underlying RLS above denies cashiers direct access; each one re-checks
-- auth_is_owner_or_admin() internally wherever it returns cost/profit data.

-- POS stock view: quantity only, no cost, outlet-scoped. Safe for cashiers.
create view v_pos_stock
with (security_invoker = false) as
select
  ib.inventory_item_id,
  ib.location_id,
  il.outlet_id,
  ib.quantity_on_hand
from inventory_balances ib
join inventory_locations il on il.id = ib.location_id
where il.outlet_id is not null and auth_has_outlet_access(il.outlet_id);

grant select on v_pos_stock to authenticated;

-- Low stock alert view: owner/admin only (exposes threshold + qty, no cost).
create view v_low_stock
with (security_invoker = false) as
select
  ii.id as inventory_item_id,
  ii.name,
  ii.min_stock_threshold,
  ib.location_id,
  il.outlet_id,
  ib.quantity_on_hand
from inventory_items ii
join inventory_balances ib on ib.inventory_item_id = ii.id
join inventory_locations il on il.id = ib.location_id
where ii.is_active and ib.quantity_on_hand <= ii.min_stock_threshold
  and auth_is_owner_or_admin();

grant select on v_low_stock to authenticated;

-- Dashboard summary cards: single RPC to avoid N+1 client-side aggregation.
-- p_outlet_id = null means "all outlets" (owner/admin only in that case).
create or replace function dashboard_summary(p_start date, p_end date, p_outlet_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_is_admin boolean := auth_is_owner_or_admin();
  v_sales numeric(16,2);
  v_transactions bigint;
  v_purchases numeric(16,2);
  v_expenses numeric(16,2);
  v_cogs numeric(16,2);
  v_gross_profit numeric(16,2);
  v_net_profit numeric(16,2);
  v_avg_transaction numeric(16,2);
begin
  if p_outlet_id is not null and not auth_has_outlet_access(p_outlet_id) then
    raise exception 'Anda tidak memiliki akses ke outlet ini' using errcode = '42501';
  end if;

  if p_outlet_id is null and not v_is_admin then
    raise exception 'Hanya owner atau admin yang dapat melihat seluruh outlet' using errcode = '42501';
  end if;

  select coalesce(sum(grand_total), 0), count(*), coalesce(sum(total_hpp), 0)
    into v_sales, v_transactions, v_cogs
    from sales
    where status in ('completed', 'partially_refunded')
      and sold_at::date between p_start and p_end
      and (p_outlet_id is null or outlet_id = p_outlet_id);

  v_avg_transaction := case when v_transactions > 0 then v_sales / v_transactions else 0 end;
  v_gross_profit := v_sales - v_cogs;

  if v_is_admin then
    select coalesce(sum(total_cost), 0) into v_purchases
      from purchases
      where purchase_date between p_start and p_end
        and (p_outlet_id is null or receiving_location_id in (select id from inventory_locations where outlet_id = p_outlet_id));

    select coalesce(sum(amount), 0) into v_expenses
      from expenses
      where expense_date between p_start and p_end
        and (p_outlet_id is null or outlet_id = p_outlet_id);

    v_net_profit := v_gross_profit - v_expenses;
  else
    v_purchases := null;
    v_expenses := null;
    v_net_profit := null;
    v_cogs := null;
    v_gross_profit := null;
  end if;

  return jsonb_build_object(
    'sales_total', v_sales,
    'transaction_count', v_transactions,
    'average_transaction', v_avg_transaction,
    'purchases_total', v_purchases,
    'expenses_total', v_expenses,
    'cogs', v_cogs,
    'gross_profit', v_gross_profit,
    'estimated_net_profit', v_net_profit
  );
end;
$$;

revoke all on function dashboard_summary(date, date, uuid) from public;
grant execute on function dashboard_summary(date, date, uuid) to authenticated;

-- Financial report: Net Sales, COGS, Gross Profit, Expenses, Operating
-- Profit, per the formulas in the spec. Owner/admin only.
create or replace function financial_report(p_start date, p_end date, p_outlet_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_gross_sales numeric(16,2);
  v_discounts numeric(16,2);
  v_returns numeric(16,2);
  v_net_sales numeric(16,2);
  v_cogs numeric(16,2);
  v_gross_profit numeric(16,2);
  v_expenses numeric(16,2);
  v_wastes numeric(16,2);
  v_operating_profit numeric(16,2);
begin
  if not auth_is_owner_or_admin() then
    raise exception 'Hanya owner atau admin yang dapat melihat laporan keuangan' using errcode = '42501';
  end if;

  select coalesce(sum(subtotal + discount), 0), coalesce(sum(discount), 0), coalesce(sum(total_hpp), 0)
    into v_gross_sales, v_discounts, v_cogs
    from sales
    where status in ('completed', 'partially_refunded')
      and sold_at::date between p_start and p_end
      and (p_outlet_id is null or outlet_id = p_outlet_id);

  select coalesce(sum(sr.total_refund_amount), 0) into v_returns
    from sale_refunds sr
    join sales s on s.id = sr.sale_id
    where sr.approved_at::date between p_start and p_end
      and (p_outlet_id is null or s.outlet_id = p_outlet_id);

  v_net_sales := v_gross_sales - v_discounts - v_returns;
  v_gross_profit := v_net_sales - v_cogs;

  select coalesce(sum(amount), 0) into v_expenses
    from expenses
    where expense_date between p_start and p_end
      and (p_outlet_id is null or outlet_id = p_outlet_id);

  select coalesce(sum(total_cost), 0) into v_wastes
    from inventory_wastes
    where wasted_at::date between p_start and p_end
      and (p_outlet_id is null or location_id in (select id from inventory_locations where outlet_id = p_outlet_id));

  -- Waste is recognized separately from COGS (COGS only reflects what was
  -- consumed in completed sales), so it is subtracted here rather than
  -- being double-counted inside v_cogs.
  v_operating_profit := v_gross_profit - v_expenses - v_wastes;

  return jsonb_build_object(
    'gross_sales', v_gross_sales,
    'discounts', v_discounts,
    'sales_returns', v_returns,
    'net_sales', v_net_sales,
    'cogs', v_cogs,
    'gross_profit', v_gross_profit,
    'operating_expenses', v_expenses,
    'recognized_inventory_losses', v_wastes,
    'estimated_operating_profit', v_operating_profit
  );
end;
$$;

revoke all on function financial_report(date, date, uuid) from public;
grant execute on function financial_report(date, date, uuid) to authenticated;

-- Cash flow summary: actual cash in/out, not accrual profit.
create or replace function cash_flow_summary(p_start date, p_end date, p_outlet_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_cash_in numeric(16,2);
  v_cash_out numeric(16,2);
begin
  if not auth_is_owner_or_admin() then
    raise exception 'Hanya owner atau admin yang dapat melihat arus kas' using errcode = '42501';
  end if;

  select coalesce(sum(amount) filter (where direction = 'in'), 0),
         coalesce(sum(amount) filter (where direction = 'out'), 0)
    into v_cash_in, v_cash_out
    from cash_movements
    where occurred_at::date between p_start and p_end
      and (p_outlet_id is null or outlet_id = p_outlet_id);

  return jsonb_build_object('cash_in', v_cash_in, 'cash_out', v_cash_out, 'net_cash_flow', v_cash_in - v_cash_out);
end;
$$;

revoke all on function cash_flow_summary(date, date, uuid) from public;
grant execute on function cash_flow_summary(date, date, uuid) to authenticated;

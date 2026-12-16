-- 0021: Sales history support.
--   * v_staff_names: names only, so receipts and history show the cashier
--     even to users who cannot read other profiles (profiles RLS).
--   * sales_history_summary: totals for a date range / outlet, scoped to
--     the caller's outlets. No HPP or profit figures.
--   * log_receipt_reprint: audited receipt reprints (audit_logs is
--     read-only over the API).

create or replace view v_staff_names
with (security_invoker = false) as
select id, full_name
from profiles
where auth.uid() is not null;

revoke all on v_staff_names from anon, public;
grant select on v_staff_names to authenticated;

-- p_outlet_id null = every outlet the caller can access.
create or replace function sales_history_summary(p_from timestamptz, p_to timestamptz, p_outlet_id uuid default null)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with s as (
    select id, status, grand_total, discount
    from sales
    where sold_at >= p_from and sold_at < p_to
      and auth_has_outlet_access(outlet_id)
      and (p_outlet_id is null or outlet_id = p_outlet_id)
  ),
  refunds as (
    select coalesce(sum(r.total_refund_amount), 0) as amount, count(*) as n
    from sale_refunds r join s on s.id = r.sale_id
  ),
  payments as (
    select coalesce(jsonb_object_agg(payment_method, amount), '{}'::jsonb) as by_method
    from (
      select p.payment_method::text as payment_method, sum(p.amount) as amount
      from sale_payments p join s on s.id = p.sale_id
      where s.status <> 'void'
      group by p.payment_method
    ) x
  )
  select jsonb_build_object(
    'transactions', (select count(*) from s where status <> 'void'),
    'voided', (select count(*) from s where status = 'void'),
    'gross_sales', (select coalesce(sum(grand_total), 0) from s where status <> 'void'),
    'discounts', (select coalesce(sum(discount), 0) from s where status <> 'void'),
    'refunds', (select amount from refunds),
    'refund_count', (select n from refunds),
    'net_sales', (select coalesce(sum(grand_total), 0) from s where status <> 'void') - (select amount from refunds),
    'by_payment_method', (select by_method from payments)
  );
$$;

revoke all on function sales_history_summary(timestamptz, timestamptz, uuid) from public;
grant execute on function sales_history_summary(timestamptz, timestamptz, uuid) to authenticated;

-- Records a reprint and returns how many times this receipt has been
-- reprinted (including this one), so the copy can be marked accordingly.
create or replace function log_receipt_reprint(p_sale_id uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_outlet uuid;
  v_invoice text;
  v_count integer;
begin
  if auth.uid() is null then
    raise exception 'Sesi tidak valid, silakan login ulang' using errcode = '42501';
  end if;

  select outlet_id, invoice_number into v_outlet, v_invoice from sales where id = p_sale_id;

  if v_outlet is null or not auth_has_outlet_access(v_outlet) then
    raise exception 'Transaksi tidak ditemukan' using errcode = '42501';
  end if;

  insert into audit_logs (actor_id, action, entity_type, entity_id, outlet_id, after_data)
  values (auth.uid(), 'sale.receipt_reprint', 'sale', p_sale_id, v_outlet,
    jsonb_build_object('invoice_number', v_invoice));

  select count(*) into v_count from audit_logs
    where entity_type = 'sale' and entity_id = p_sale_id and action = 'sale.receipt_reprint';

  return v_count;
end;
$$;

revoke all on function log_receipt_reprint(uuid) from public;
grant execute on function log_receipt_reprint(uuid) to authenticated;

create index if not exists idx_audit_logs_entity on audit_logs(entity_type, entity_id);

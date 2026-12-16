-- 0023: Refund / void request + approval workflow.
--
-- Problems in the previous process_sale_refund:
--   * refund quantities/amounts came from the client and were never checked
--     against what was sold or already refunded (refunding twice was possible);
--   * every refund was booked as cash out of the drawer, even for QRIS/transfer;
--   * "fully refunded" was decided by counting items, not quantities;
--   * there was no way for a cashier to ask for a refund (spec: cashiers
--     cannot void/refund independently; an owner/admin approves).
--
-- New flow:
--   request_sale_refund(payload)  any staff with outlet access -> 'pending'
--                                 (owner/admin may auto-approve in one step)
--   approve_sale_refund(id)       owner/admin with outlet access
--   reject_sale_refund(id, why)   owner/admin with outlet access
--   process_sale_refund(payload)  kept for compatibility: owner/admin request
--                                 + approve in one call
--
-- Amounts are computed by the database: a line's share of what the customer
-- actually paid (line_total x qty/sold_qty x grand_total/subtotal), rounded to
-- 2 decimals; the approval that completes a sale absorbs the rounding so
-- approved refunds total exactly grand_total. Quantities pending approval are
-- reserved, so two requests can't exceed what was sold.
--
-- A void cancels the whole transaction (every item, nothing refunded before)
-- and sets the sale to 'void'. Cash refunds are paid from the requester's
-- open shift at the outlet (else the approver's), recorded in
-- paid_from_shift_id and counted in that shift's expected cash.

create type refund_status as enum ('pending', 'approved', 'rejected');
create type refund_kind as enum ('refund', 'void');

alter table sale_refunds
  add column status refund_status not null default 'approved',
  add column kind refund_kind not null default 'refund',
  add column refund_method payment_method_type not null default 'cash',
  add column paid_from_shift_id uuid references cashier_shifts(id),
  add column idempotency_key text unique,
  add column rejected_by uuid references profiles(id),
  add column rejected_at timestamptz,
  add column rejection_reason text;

-- Existing rows were processed (approved, cash) by the old function.
alter table sale_refunds alter column status set default 'pending';
alter table sale_refunds alter column refund_method drop default;

create index idx_sale_refunds_status on sale_refunds(status, created_at desc);
create index idx_sale_refunds_shift on sale_refunds(paid_from_shift_id);

revoke insert, update, delete on sale_refunds, sale_refund_items from authenticated, anon;

-- ---------------------------------------------------------------------
-- Internal approval (no caller checks; wrappers below do them).

create or replace function _approve_sale_refund(p_refund_id uuid, p_actor uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_refund sale_refunds%rowtype;
  v_sale sales%rowtype;
  v_location uuid;
  v_line record;
  v_ing record;
  v_ratio numeric;
  v_total numeric(14,2);
  v_prev numeric(14,2);
  v_complete boolean;
  v_last_item uuid;
  v_shift uuid;
begin
  select * into v_refund from sale_refunds where id = p_refund_id for update;
  if v_refund.id is null then
    raise exception 'Pengajuan refund tidak ditemukan';
  end if;
  if v_refund.status <> 'pending' then
    raise exception 'Pengajuan refund sudah diproses sebelumnya';
  end if;

  select * into v_sale from sales where id = v_refund.sale_id for update;
  if v_sale.status not in ('completed', 'partially_refunded') then
    raise exception 'Transaksi sudah direfund penuh atau dibatalkan';
  end if;

  -- Re-check quantities against approved refunds (pending ones were
  -- reserved at request time, but verify the invariant here too).
  for v_line in
    select ri.sale_item_id, ri.quantity, si.quantity as sold,
      coalesce((
        select sum(x.quantity) from sale_refund_items x join sale_refunds r on r.id = x.refund_id
        where x.sale_item_id = ri.sale_item_id and r.status = 'approved'
      ), 0) as done
    from sale_refund_items ri join sale_items si on si.id = ri.sale_item_id
    where ri.refund_id = p_refund_id
  loop
    if v_line.done + v_line.quantity > v_line.sold then
      raise exception 'Jumlah refund melebihi jumlah yang terjual';
    end if;
  end loop;

  -- Does this approval leave nothing else refundable?
  select not exists (
    select 1 from sale_items si
    where si.sale_id = v_sale.id
      and si.quantity > coalesce((
        select sum(x.quantity) from sale_refund_items x join sale_refunds r on r.id = x.refund_id
        where x.sale_item_id = si.id and (r.status = 'approved' or r.id = p_refund_id)
      ), 0)
  ) into v_complete;

  if v_complete then
    select coalesce(sum(total_refund_amount), 0) into v_prev
      from sale_refunds where sale_id = v_sale.id and status = 'approved';
    select coalesce(sum(refund_amount), 0) into v_total from sale_refund_items where refund_id = p_refund_id;
    if v_prev + v_total <> v_sale.grand_total then
      select id into v_last_item from sale_refund_items where refund_id = p_refund_id
        order by refund_amount desc, id limit 1;
      update sale_refund_items
        set refund_amount = refund_amount + (v_sale.grand_total - v_prev - v_total)
        where id = v_last_item;
    end if;
  end if;

  select coalesce(sum(refund_amount), 0) into v_total from sale_refund_items where refund_id = p_refund_id;
  if v_total < 0 then
    raise exception 'Nilai refund tidak valid';
  end if;

  -- Restock ingredients at the cost they left the shelf with.
  select id into v_location from inventory_locations where outlet_id = v_sale.outlet_id and is_active;
  for v_line in
    select ri.sale_item_id, ri.quantity, si.quantity as sold
    from sale_refund_items ri join sale_items si on si.id = ri.sale_item_id
    where ri.refund_id = p_refund_id and ri.restock
    order by ri.sale_item_id
  loop
    v_ratio := v_line.quantity / v_line.sold;
    for v_ing in
      select inventory_item_id, quantity_consumed, unit_cost_snapshot
      from sale_item_ingredients where sale_item_id = v_line.sale_item_id
      order by inventory_item_id
    loop
      perform record_inventory_movement(
        v_ing.inventory_item_id, v_location, 'sales_return',
        round(v_ing.quantity_consumed * v_ratio, 4), v_ing.unit_cost_snapshot,
        'sale_refund', p_refund_id, p_actor,
        'Retur penjualan ' || v_sale.invoice_number || ' (' || v_refund.refund_number || ')'
      );
    end loop;
  end loop;

  if v_refund.refund_method = 'cash' and v_total > 0 then
    select id into v_shift from cashier_shifts
      where cashier_id = v_refund.requested_by and outlet_id = v_sale.outlet_id and status = 'open';
    if v_shift is null then
      select id into v_shift from cashier_shifts
        where cashier_id = p_actor and outlet_id = v_sale.outlet_id and status = 'open';
    end if;

    insert into cash_movements (outlet_id, direction, amount, source_type, source_id, description, created_by)
    values (v_sale.outlet_id, 'out', v_total, 'sale_refund', p_refund_id,
      case when v_refund.kind = 'void' then 'Void ' else 'Refund ' end || v_refund.refund_number, p_actor);
  end if;

  update sale_refunds set
    status = 'approved',
    approved_by = p_actor,
    approved_at = now(),
    total_refund_amount = v_total,
    paid_from_shift_id = v_shift
  where id = p_refund_id;

  update sales set status = (
    case
      when v_complete and v_refund.kind = 'void' then 'void'
      when v_complete then 'refunded'
      else 'partially_refunded'
    end
  )::sale_status
  where id = v_sale.id;

  insert into audit_logs (actor_id, action, entity_type, entity_id, outlet_id, after_data)
  values (p_actor, 'sale.' || v_refund.kind::text || '_approve', 'sale_refund', p_refund_id, v_sale.outlet_id,
    jsonb_build_object('sale_id', v_sale.id, 'invoice_number', v_sale.invoice_number,
      'amount', v_total, 'refund_method', v_refund.refund_method));

  return jsonb_build_object(
    'refund_id', p_refund_id, 'refund_number', v_refund.refund_number,
    'status', 'approved', 'total_refund_amount', v_total
  );
end;
$$;

revoke all on function _approve_sale_refund(uuid, uuid) from public, authenticated, anon;

-- ---------------------------------------------------------------------

create or replace function request_sale_refund(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_sale sales%rowtype;
  v_key text := nullif(trim(coalesce(p_payload ->> 'idempotency_key', '')), '');
  v_reason text := trim(coalesce(p_payload ->> 'reason', ''));
  v_kind refund_kind;
  v_method payment_method_type;
  v_methods payment_method_type[];
  v_existing sale_refunds%rowtype;
  v_refund_id uuid;
  v_refund_number text;
  v_item jsonb;
  v_si sale_items%rowtype;
  v_qty numeric;
  v_reserved numeric;
  v_amount numeric(14,2);
  v_total numeric(14,2) := 0;
  v_count integer := 0;
  v_seen uuid[] := '{}';
  v_auto boolean := coalesce((p_payload ->> 'auto_approve')::boolean, false);
begin
  if v_user is null then
    raise exception 'Sesi tidak valid, silakan login ulang' using errcode = '42501';
  end if;
  if not exists (select 1 from profiles where id = v_user and is_active) then
    raise exception 'Akun Anda tidak aktif' using errcode = '42501';
  end if;

  if v_key is not null then
    select * into v_existing from sale_refunds where idempotency_key = v_key;
    if v_existing.id is not null then
      if v_existing.requested_by <> v_user then
        raise exception 'Idempotency key sudah dipakai' using errcode = '42501';
      end if;
      return jsonb_build_object(
        'refund_id', v_existing.id, 'refund_number', v_existing.refund_number,
        'status', v_existing.status, 'total_refund_amount', v_existing.total_refund_amount,
        'idempotent_replay', true
      );
    end if;
  end if;

  -- Serialises concurrent requests/approvals on the same sale.
  select * into v_sale from sales where id = nullif(p_payload ->> 'sale_id', '')::uuid for update;
  if v_sale.id is null or not auth_has_outlet_access(v_sale.outlet_id) then
    raise exception 'Transaksi tidak ditemukan atau bukan outlet Anda' using errcode = '42501';
  end if;
  if v_sale.status not in ('completed', 'partially_refunded') then
    raise exception 'Transaksi sudah direfund penuh atau dibatalkan';
  end if;

  if length(v_reason) < 3 then
    raise exception 'Alasan refund wajib diisi';
  end if;

  begin
    v_kind := coalesce(nullif(p_payload ->> 'kind', ''), 'refund')::refund_kind;
  exception when invalid_text_representation then
    raise exception 'Jenis pengajuan tidak valid';
  end;

  select array_agg(distinct payment_method) into v_methods from sale_payments where sale_id = v_sale.id;
  begin
    v_method := nullif(p_payload ->> 'refund_method', '')::payment_method_type;
  exception when invalid_text_representation then
    raise exception 'Metode refund tidak valid';
  end;
  if v_method is null then
    if coalesce(array_length(v_methods, 1), 0) <> 1 then
      raise exception 'Pilih metode pengembalian dana';
    end if;
    v_method := v_methods[1];
  elsif not (v_method = any (v_methods)) then
    raise exception 'Metode refund harus salah satu metode pembayaran transaksi';
  end if;

  if v_kind = 'void' then
    if exists (select 1 from sale_refunds where sale_id = v_sale.id and status in ('pending', 'approved')) then
      raise exception 'Transaksi yang sudah memiliki refund tidak dapat di-void. Ajukan refund untuk sisa item.';
    end if;
  elsif coalesce(jsonb_typeof(p_payload -> 'items'), '') <> 'array' or jsonb_array_length(p_payload -> 'items') = 0 then
    raise exception 'Pilih minimal satu item untuk direfund';
  end if;

  v_refund_number := next_document_number(case when v_kind = 'void' then 'VOID' else 'RFD' end);

  insert into sale_refunds (sale_id, refund_number, reason, total_refund_amount, requested_by, status, kind, refund_method, idempotency_key)
  values (v_sale.id, v_refund_number, v_reason, 0, v_user, 'pending', v_kind, v_method, v_key)
  returning id into v_refund_id;

  if v_kind = 'void' then
    -- Everything, restocked unless the payload says otherwise.
    for v_si in select * from sale_items where sale_id = v_sale.id order by created_at, id
    loop
      v_amount := case when v_sale.subtotal > 0
        then round(v_si.line_total * v_sale.grand_total / v_sale.subtotal, 2) else 0 end;
      insert into sale_refund_items (refund_id, sale_item_id, quantity, refund_amount, restock)
      values (v_refund_id, v_si.id, v_si.quantity, v_amount, coalesce((p_payload ->> 'restock')::boolean, true));
      v_total := v_total + v_amount;
      v_count := v_count + 1;
    end loop;
  else
    for v_item in select * from jsonb_array_elements(p_payload -> 'items')
    loop
      select * into v_si from sale_items
        where id = nullif(v_item ->> 'sale_item_id', '')::uuid and sale_id = v_sale.id;
      if v_si.id is null then
        raise exception 'Item tidak termasuk dalam transaksi ini';
      end if;
      if v_si.id = any (v_seen) then
        raise exception 'Item refund tidak boleh duplikat';
      end if;
      v_seen := v_seen || v_si.id;

      v_qty := (v_item ->> 'quantity')::numeric;
      if v_qty is null or v_qty <= 0 then
        raise exception 'Jumlah refund harus lebih dari 0';
      end if;

      select coalesce(sum(x.quantity), 0) into v_reserved
        from sale_refund_items x join sale_refunds r on r.id = x.refund_id
        where x.sale_item_id = v_si.id and r.status in ('pending', 'approved') and r.id <> v_refund_id;
      if v_reserved + v_qty > v_si.quantity then
        raise exception 'Jumlah refund % melebihi sisa yang dapat direfund (%)',
          v_si.product_name_snapshot, v_si.quantity - v_reserved;
      end if;

      v_amount := case when v_sale.subtotal > 0
        then round(v_si.line_total * v_qty / v_si.quantity * v_sale.grand_total / v_sale.subtotal, 2) else 0 end;

      insert into sale_refund_items (refund_id, sale_item_id, quantity, refund_amount, restock)
      values (v_refund_id, v_si.id, v_qty, v_amount, coalesce((v_item ->> 'restock')::boolean, true));
      v_total := v_total + v_amount;
      v_count := v_count + 1;
    end loop;
  end if;

  if v_count = 0 then
    raise exception 'Transaksi tidak memiliki item';
  end if;

  update sale_refunds set total_refund_amount = v_total where id = v_refund_id;

  insert into audit_logs (actor_id, action, entity_type, entity_id, outlet_id, after_data)
  values (v_user, 'sale.' || v_kind::text || '_request', 'sale_refund', v_refund_id, v_sale.outlet_id,
    jsonb_build_object('sale_id', v_sale.id, 'invoice_number', v_sale.invoice_number,
      'amount', v_total, 'refund_method', v_method, 'reason', v_reason));

  if v_auto then
    if not auth_is_owner_or_admin() then
      raise exception 'Hanya owner atau admin yang dapat menyetujui refund/void' using errcode = '42501';
    end if;
    return _approve_sale_refund(v_refund_id, v_user) || jsonb_build_object('idempotent_replay', false);
  end if;

  return jsonb_build_object(
    'refund_id', v_refund_id, 'refund_number', v_refund_number,
    'status', 'pending', 'total_refund_amount', v_total, 'idempotent_replay', false
  );
end;
$$;

revoke all on function request_sale_refund(jsonb) from public;
grant execute on function request_sale_refund(jsonb) to authenticated;

-- ---------------------------------------------------------------------

create or replace function approve_sale_refund(p_refund_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_outlet uuid;
begin
  if auth.uid() is null or not auth_is_owner_or_admin() then
    raise exception 'Hanya owner atau admin yang dapat menyetujui refund/void' using errcode = '42501';
  end if;
  select s.outlet_id into v_outlet from sale_refunds r join sales s on s.id = r.sale_id where r.id = p_refund_id;
  if v_outlet is null or not auth_has_outlet_access(v_outlet) then
    raise exception 'Pengajuan refund tidak ditemukan atau bukan outlet Anda' using errcode = '42501';
  end if;
  -- Lock order matches request_sale_refund (sale, then refund).
  perform 1 from sales s join sale_refunds r on r.sale_id = s.id where r.id = p_refund_id for update of s;
  return _approve_sale_refund(p_refund_id, auth.uid());
end;
$$;

revoke all on function approve_sale_refund(uuid) from public;
grant execute on function approve_sale_refund(uuid) to authenticated;

create or replace function reject_sale_refund(p_refund_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_refund sale_refunds%rowtype;
  v_outlet uuid;
  v_reason text := trim(coalesce(p_reason, ''));
begin
  if v_user is null or not auth_is_owner_or_admin() then
    raise exception 'Hanya owner atau admin yang dapat menolak refund/void' using errcode = '42501';
  end if;
  select * into v_refund from sale_refunds where id = p_refund_id for update;
  select outlet_id into v_outlet from sales where id = v_refund.sale_id;
  if v_refund.id is null or not auth_has_outlet_access(v_outlet) then
    raise exception 'Pengajuan refund tidak ditemukan atau bukan outlet Anda' using errcode = '42501';
  end if;
  if v_refund.status <> 'pending' then
    raise exception 'Pengajuan refund sudah diproses sebelumnya';
  end if;
  if length(v_reason) < 3 then
    raise exception 'Alasan penolakan wajib diisi';
  end if;

  update sale_refunds set status = 'rejected', rejected_by = v_user, rejected_at = now(), rejection_reason = v_reason
    where id = p_refund_id;

  insert into audit_logs (actor_id, action, entity_type, entity_id, outlet_id, after_data)
  values (v_user, 'sale.' || v_refund.kind::text || '_reject', 'sale_refund', p_refund_id, v_outlet,
    jsonb_build_object('reason', v_reason));

  return jsonb_build_object('refund_id', p_refund_id, 'status', 'rejected');
end;
$$;

revoke all on function reject_sale_refund(uuid, text) from public;
grant execute on function reject_sale_refund(uuid, text) to authenticated;

-- ---------------------------------------------------------------------
-- Compatibility: owner/admin request + approve in one call. Client
-- refund_amount / approved_by / requested_by are ignored.

drop function if exists process_sale_refund(jsonb);
drop function if exists process_sale_refund_impl(jsonb);

create function process_sale_refund(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not auth_is_owner_or_admin() then
    raise exception 'Refund/void hanya dapat diproses oleh owner atau admin' using errcode = '42501';
  end if;
  return request_sale_refund(p_payload || jsonb_build_object('auto_approve', true));
end;
$$;

revoke all on function process_sale_refund(jsonb) from public;
grant execute on function process_sale_refund(jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- Shift figures: cash refunds are those paid from this shift's drawer.

create or replace function _cashier_shift_figures(p_shift_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_shift cashier_shifts%rowtype;
  v_cash_sales numeric(14,2);
  v_cash_refunds numeric(14,2);
  v_tx integer;
  v_gross numeric(14,2);
  v_by_method jsonb;
begin
  select * into v_shift from cashier_shifts where id = p_shift_id;
  if v_shift.id is null then
    return null;
  end if;

  select count(*), coalesce(sum(grand_total), 0) into v_tx, v_gross
    from sales where shift_id = p_shift_id;

  select coalesce(sum(sp.amount), 0) into v_cash_sales
    from sale_payments sp join sales s on s.id = sp.sale_id
    where s.shift_id = p_shift_id and sp.payment_method = 'cash';

  select coalesce(sum(total_refund_amount), 0) into v_cash_refunds
    from sale_refunds
    where paid_from_shift_id = p_shift_id and status = 'approved' and refund_method = 'cash';

  select coalesce(jsonb_object_agg(payment_method, total), '{}'::jsonb) into v_by_method
    from (
      select sp.payment_method::text as payment_method, sum(sp.amount) as total
      from sale_payments sp join sales s on s.id = sp.sale_id
      where s.shift_id = p_shift_id
      group by sp.payment_method
    ) t;

  return jsonb_build_object(
    'transactions', v_tx,
    'gross_sales', v_gross,
    'by_payment_method', v_by_method,
    'opening_cash', v_shift.opening_cash,
    'cash_sales', v_cash_sales,
    'cash_refunds', v_cash_refunds,
    'expected_cash', v_shift.opening_cash + v_cash_sales - v_cash_refunds
  );
end;
$$;

revoke all on function _cashier_shift_figures(uuid) from public, authenticated, anon;

-- ---------------------------------------------------------------------
-- Sales history summary: only approved refunds; void sales are excluded
-- from gross, so their refund must not be subtracted again.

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
    where r.status = 'approved' and s.status <> 'void'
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
    'by_payment_method', (select by_method from payments),
    'pending_refunds', (
      select count(*) from sale_refunds r join sales x on x.id = r.sale_id
      where r.status = 'pending' and auth_has_outlet_access(x.outlet_id)
        and (p_outlet_id is null or x.outlet_id = p_outlet_id)
    )
  );
$$;

revoke all on function sales_history_summary(timestamptz, timestamptz, uuid) from public;
grant execute on function sales_history_summary(timestamptz, timestamptz, uuid) to authenticated;

-- 0022: Cashier shifts (open / close / cash reconciliation).
--
-- Before this migration, shifts were written directly through RLS: a
-- cashier could insert or update their own row, including expected_cash
-- and closing_cash, so the reconciliation figures could not be trusted.
-- Checkout also accepted sales without any shift.
--
-- Now:
--   * open_cashier_shift / close_cashier_shift are the only write path.
--   * expected_cash is computed by the database at close time:
--       opening_cash
--     + cash payments of sales in this shift
--     - cash refunds (cash_movements 'out', source 'sale_refund') of sales in
--       this shift, booked while the shift was open
--     and a reconciliation snapshot is stored in close_summary.
--   * A non-zero difference requires a note.
--   * checkout_sale requires an open shift for the caller at the outlet
--     (app_settings 'pos.require_open_shift', default true). When the
--     client sends no shift_id, the caller's open shift is used.
--   * cashier_shift_summary exposes live totals. Expected cash of an OPEN
--     shift is visible to owner/admin only, so cashiers count blind.

alter table cashier_shifts
  add column if not exists closed_by uuid references profiles(id),
  add column if not exists closing_notes text,
  add column if not exists close_summary jsonb;

create index if not exists idx_cashier_shifts_outlet_opened on cashier_shifts(outlet_id, opened_at desc);

drop policy if exists cashier_shifts_insert on cashier_shifts;
drop policy if exists cashier_shifts_update on cashier_shifts;
revoke insert, update, delete on cashier_shifts from authenticated, anon;

insert into app_settings (key, value, description)
values ('pos.require_open_shift', 'true'::jsonb, 'Transaksi POS wajib dalam shift kasir yang sedang dibuka')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------
-- Internal: compute shift figures (no access checks; not exposed).

create or replace function _cashier_shift_figures(p_shift_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_shift cashier_shifts%rowtype;
  v_until timestamptz;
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
  v_until := coalesce(v_shift.closed_at, now());

  select count(*), coalesce(sum(grand_total), 0)
    into v_tx, v_gross
    from sales where shift_id = p_shift_id;

  select coalesce(sum(sp.amount), 0) into v_cash_sales
    from sale_payments sp join sales s on s.id = sp.sale_id
    where s.shift_id = p_shift_id and sp.payment_method = 'cash';

  select coalesce(sum(cm.amount), 0) into v_cash_refunds
    from cash_movements cm
    join sale_refunds sr on sr.id = cm.source_id
    join sales s on s.id = sr.sale_id
    where cm.source_type = 'sale_refund' and cm.direction = 'out'
      and s.shift_id = p_shift_id
      and cm.occurred_at <= v_until;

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

create or replace function open_cashier_shift(p_outlet_id uuid, p_opening_cash numeric, p_notes text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_id uuid;
begin
  if v_user is null then
    raise exception 'Sesi tidak valid, silakan login ulang' using errcode = '42501';
  end if;
  if not exists (select 1 from profiles where id = v_user and is_active) then
    raise exception 'Akun Anda tidak aktif' using errcode = '42501';
  end if;
  if p_outlet_id is null or not auth_has_outlet_access(p_outlet_id) then
    raise exception 'Anda tidak memiliki akses ke outlet ini' using errcode = '42501';
  end if;
  if not exists (select 1 from outlets where id = p_outlet_id and is_active and not is_central_warehouse) then
    raise exception 'Outlet tidak aktif atau bukan outlet penjualan';
  end if;
  if p_opening_cash is null or p_opening_cash < 0 then
    raise exception 'Modal awal kas tidak boleh negatif';
  end if;

  if exists (select 1 from cashier_shifts where cashier_id = v_user and status = 'open') then
    raise exception 'Anda masih memiliki shift yang belum ditutup';
  end if;

  begin
    insert into cashier_shifts (outlet_id, cashier_id, opening_cash, notes)
    values (p_outlet_id, v_user, round(p_opening_cash, 2), nullif(trim(coalesce(p_notes, '')), ''))
    returning id into v_id;
  exception when unique_violation then
    raise exception 'Anda masih memiliki shift yang belum ditutup';
  end;

  insert into audit_logs (actor_id, action, entity_type, entity_id, outlet_id, after_data)
  values (v_user, 'shift.open', 'cashier_shift', v_id, p_outlet_id,
    jsonb_build_object('opening_cash', round(p_opening_cash, 2)));

  return jsonb_build_object('shift_id', v_id);
end;
$$;

revoke all on function open_cashier_shift(uuid, numeric, text) from public;
grant execute on function open_cashier_shift(uuid, numeric, text) to authenticated;

-- ---------------------------------------------------------------------

create or replace function close_cashier_shift(p_shift_id uuid, p_closing_cash numeric, p_notes text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_shift cashier_shifts%rowtype;
  v_fig jsonb;
  v_expected numeric(14,2);
  v_closing numeric(14,2);
  v_notes text := nullif(trim(coalesce(p_notes, '')), '');
begin
  if v_user is null then
    raise exception 'Sesi tidak valid, silakan login ulang' using errcode = '42501';
  end if;

  -- Locks out concurrent checkouts on this shift until we commit.
  select * into v_shift from cashier_shifts where id = p_shift_id for update;
  if v_shift.id is null then
    raise exception 'Shift tidak ditemukan';
  end if;

  if not (
    (v_shift.cashier_id = v_user and auth_has_outlet_access(v_shift.outlet_id))
    or (auth_is_owner_or_admin() and auth_has_outlet_access(v_shift.outlet_id))
  ) then
    raise exception 'Anda tidak dapat menutup shift ini' using errcode = '42501';
  end if;

  if v_shift.status <> 'open' then
    raise exception 'Shift sudah ditutup';
  end if;
  if p_closing_cash is null or p_closing_cash < 0 then
    raise exception 'Jumlah kas akhir tidak boleh negatif';
  end if;
  v_closing := round(p_closing_cash, 2);

  v_fig := _cashier_shift_figures(p_shift_id);
  v_expected := (v_fig ->> 'expected_cash')::numeric;

  if v_closing <> v_expected and v_notes is null then
    raise exception 'Kas akhir berbeda dari sistem. Isi catatan penjelasan selisih.';
  end if;

  update cashier_shifts set
    status = 'closed',
    closed_at = now(),
    closed_by = v_user,
    closing_cash = v_closing,
    expected_cash = v_expected,
    closing_notes = v_notes,
    close_summary = v_fig || jsonb_build_object('closing_cash', v_closing, 'cash_difference', v_closing - v_expected)
  where id = p_shift_id;

  insert into audit_logs (actor_id, action, entity_type, entity_id, outlet_id, before_data, after_data)
  values (v_user, 'shift.close', 'cashier_shift', p_shift_id, v_shift.outlet_id,
    jsonb_build_object('cashier_id', v_shift.cashier_id),
    jsonb_build_object('closing_cash', v_closing, 'expected_cash', v_expected, 'cash_difference', v_closing - v_expected));

  return v_fig || jsonb_build_object(
    'shift_id', p_shift_id,
    'closing_cash', v_closing,
    'cash_difference', v_closing - v_expected
  );
end;
$$;

revoke all on function close_cashier_shift(uuid, numeric, text) from public;
grant execute on function close_cashier_shift(uuid, numeric, text) to authenticated;

-- ---------------------------------------------------------------------

create or replace function cashier_shift_summary(p_shift_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_shift cashier_shifts%rowtype;
  v_fig jsonb;
  v_manager boolean;
begin
  if v_user is null then
    raise exception 'Sesi tidak valid, silakan login ulang' using errcode = '42501';
  end if;

  select * into v_shift from cashier_shifts where id = p_shift_id;
  if v_shift.id is null then
    raise exception 'Shift tidak ditemukan';
  end if;

  v_manager := auth_is_owner_or_admin() and auth_has_outlet_access(v_shift.outlet_id);
  if not (v_manager or v_shift.cashier_id = v_user) then
    raise exception 'Anda tidak memiliki akses ke shift ini' using errcode = '42501';
  end if;

  if v_shift.status = 'closed' and v_shift.close_summary is not null then
    v_fig := v_shift.close_summary;
  else
    v_fig := _cashier_shift_figures(p_shift_id);
    -- Blind count: cashiers don't see the expected drawer of an open shift.
    if not v_manager then
      v_fig := v_fig - 'expected_cash' - 'cash_sales' - 'cash_refunds';
    end if;
  end if;

  return v_fig || jsonb_build_object('status', v_shift.status, 'opened_at', v_shift.opened_at, 'closed_at', v_shift.closed_at);
end;
$$;

revoke all on function cashier_shift_summary(uuid) from public;
grant execute on function cashier_shift_summary(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- checkout_sale: require/resolve the caller's open shift.

alter function checkout_sale(jsonb) rename to checkout_sale_impl;
revoke all on function checkout_sale_impl(jsonb) from public, authenticated, anon;

create function checkout_sale(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_outlet uuid := nullif(p_payload ->> 'outlet_id', '')::uuid;
  v_shift uuid := nullif(p_payload ->> 'shift_id', '')::uuid;
  v_require boolean;
begin
  if v_user is null then
    raise exception 'Sesi tidak valid, silakan login ulang' using errcode = '42501';
  end if;

  -- Idempotent replay must work even after the shift was closed.
  if exists (select 1 from sales where idempotency_key = nullif(p_payload ->> 'idempotency_key', '')) then
    return checkout_sale_impl(p_payload);
  end if;

  if v_outlet is null or not auth_has_outlet_access(v_outlet) then
    raise exception 'Anda tidak memiliki akses ke outlet ini' using errcode = '42501';
  end if;

  if v_shift is null then
    select id into v_shift from cashier_shifts
      where cashier_id = v_user and outlet_id = v_outlet and status = 'open';
  end if;

  if v_shift is not null then
    -- Share lock: a concurrent close waits for this sale (and counts it),
    -- or wins first and this re-check fails.
    perform 1 from cashier_shifts
      where id = v_shift and cashier_id = v_user and outlet_id = v_outlet and status = 'open'
      for share;
    if not found then
      raise exception 'Shift kasir tidak valid atau sudah ditutup. Buka shift baru.';
    end if;
  else
    select coalesce((value #>> '{}')::boolean, true) into v_require
      from app_settings where key = 'pos.require_open_shift';
    if coalesce(v_require, true) then
      raise exception 'Buka shift kasir terlebih dahulu sebelum bertransaksi';
    end if;
  end if;

  return checkout_sale_impl(p_payload || jsonb_build_object('shift_id', v_shift));
end;
$$;

revoke all on function checkout_sale(jsonb) from public;
grant execute on function checkout_sale(jsonb) to authenticated;

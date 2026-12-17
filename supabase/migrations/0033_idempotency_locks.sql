-- 0033: Serialise idempotent submissions on their key; real shift close time.
--
-- The idempotent RPCs check "does a row with this key exist?" and insert
-- afterwards. Two identical requests arriving at the same moment (double
-- tap, client retry racing the original) both pass the check; the second
-- then fails on the unique constraint. No duplicate is created, but the
-- retry gets an error instead of the original result, so the POS shows a
-- failed payment for a sale that went through.
--
-- Found by tests/concurrency (real PostgreSQL, parallel connections).
--
-- Fix: each public function becomes a thin wrapper that takes a
-- transaction-scoped advisory lock on (function, key) before calling the
-- unchanged implementation. A concurrent duplicate waits for the first
-- transaction to commit, then sees its row and returns the replay. Requests
-- with different keys never wait on each other.

create or replace function _idempotency_lock(p_scope text, p_key text)
returns void
language sql
volatile
as $$
  select case when nullif(trim(coalesce(p_key, '')), '') is null then null
    else pg_advisory_xact_lock(hashtextextended(p_scope || ':' || trim(p_key), 0)) end;
$$;
revoke all on function _idempotency_lock(text, text) from public, authenticated, anon;

-- ---------------------------------------------------------------- checkout
alter function checkout_sale(jsonb) rename to _checkout_sale_charged;
revoke all on function _checkout_sale_charged(jsonb) from public, authenticated, anon;

create function checkout_sale(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  perform _idempotency_lock('checkout_sale', p_payload ->> 'idempotency_key');
  return _checkout_sale_charged(p_payload);
end;
$$;
revoke all on function checkout_sale(jsonb) from public;
grant execute on function checkout_sale(jsonb) to authenticated;

-- ---------------------------------------------------------- refund request
alter function request_sale_refund(jsonb) rename to _request_sale_refund_unlocked;
revoke all on function _request_sale_refund_unlocked(jsonb) from public, authenticated, anon;

create function request_sale_refund(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  perform _idempotency_lock('request_sale_refund', p_payload ->> 'idempotency_key');
  return _request_sale_refund_unlocked(p_payload);
end;
$$;
revoke all on function request_sale_refund(jsonb) from public;
grant execute on function request_sale_refund(jsonb) to authenticated;

-- -------------------------------------------------------------- hold order
alter function hold_pos_order(jsonb) rename to _hold_pos_order_unlocked;
revoke all on function _hold_pos_order_unlocked(jsonb) from public, authenticated, anon;

create function hold_pos_order(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  perform _idempotency_lock('hold_pos_order', p_payload ->> 'id');
  return _hold_pos_order_unlocked(p_payload);
end;
$$;
revoke all on function hold_pos_order(jsonb) from public;
grant execute on function hold_pos_order(jsonb) to authenticated;

-- ----------------------------------------------------------------- expense
alter function create_expense(jsonb) rename to _create_expense_unlocked;
revoke all on function _create_expense_unlocked(jsonb) from public, authenticated, anon;

create function create_expense(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  perform _idempotency_lock('create_expense', p_payload ->> 'idempotency_key');
  return _create_expense_unlocked(p_payload);
end;
$$;
revoke all on function create_expense(jsonb) from public;
grant execute on function create_expense(jsonb) to authenticated;

-- ------------------------------------------------------------ stock opname
alter function submit_stock_opname(jsonb) rename to _submit_stock_opname_unlocked;
revoke all on function _submit_stock_opname_unlocked(jsonb) from public, authenticated, anon;

create function submit_stock_opname(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  perform _idempotency_lock('submit_stock_opname', p_payload ->> 'idempotency_key');
  return _submit_stock_opname_unlocked(p_payload);
end;
$$;
revoke all on function submit_stock_opname(jsonb) from public;
grant execute on function submit_stock_opname(jsonb) to authenticated;

-- ------------------------------------------------------------------- waste
alter function record_inventory_waste(jsonb) rename to _record_inventory_waste_unlocked;
revoke all on function _record_inventory_waste_unlocked(jsonb) from public, authenticated, anon;

create function record_inventory_waste(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  perform _idempotency_lock('record_inventory_waste', p_payload ->> 'idempotency_key');
  return _record_inventory_waste_unlocked(p_payload);
end;
$$;
revoke all on function record_inventory_waste(jsonb) from public;
grant execute on function record_inventory_waste(jsonb) to authenticated;

-- ------------------------------------------------------------ shift close
-- closed_at was now() (the close transaction's start). A close that waited
-- for in-flight sales was stamped before the sales it counts. Use the
-- actual time of closing instead.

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
    closed_at = clock_timestamp(),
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

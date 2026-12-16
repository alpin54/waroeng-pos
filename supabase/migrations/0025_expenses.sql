-- 0025: Operational expenses (Pengeluaran).
--
-- Before: expenses were written directly through RLS by owner/admin with no
-- status, no audit trail, no cash ledger entry, and admins could read and
-- write expenses of outlets they are not assigned to. No expense category
-- existed, so nothing could be recorded.
--
-- Now:
--   * Default categories from the specification are created.
--   * create_expense / update_expense_details / void_expense are the only
--     write path for expenses (direct writes revoked).
--   * Expenses are never deleted. Amount, date, location and payment method
--     cannot be edited: a mistake is corrected by voiding the expense (with
--     a reason) and recording it again. Only descriptive fields may be
--     edited, and every change is audited.
--   * Cash-paid expenses write a cash_movements 'out' row; voiding one writes
--     the reversing 'in' row, so the cash ledger stays append-only.
--   * outlet_id null means a central (business-level) expense. Owners and
--     admins may record central expenses; outlet expenses require access to
--     that outlet. Admins only see central expenses and their outlets.
--   * Inventory purchases are NOT expenses: they are capitalised into stock
--     and reach the P&L as COGS. Categories here are for operating costs only.

create type expense_status as enum ('posted', 'void');

alter table expense_categories
  add column if not exists description text,
  add column if not exists sort_order integer not null default 0,
  add column if not exists created_at timestamptz not null default now();

insert into expense_categories (name, sort_order) values
  ('Gaji Karyawan', 10),
  ('Listrik', 20),
  ('Air', 30),
  ('Internet', 40),
  ('Sewa Tempat', 50),
  ('Transportasi', 60),
  ('Kebersihan', 70),
  ('Perawatan Peralatan', 80),
  ('Marketing', 90),
  ('Biaya Administrasi', 100),
  ('Biaya Operasional Lainnya', 110)
on conflict (name) do nothing;

alter table expenses
  add column if not exists status expense_status not null default 'posted',
  add column if not exists idempotency_key uuid unique,
  add column if not exists voided_by uuid references profiles(id),
  add column if not exists voided_at timestamptz,
  add column if not exists void_reason text,
  add column if not exists updated_by uuid references profiles(id);

create index if not exists idx_expenses_status_date on expenses(status, expense_date);

drop policy if exists expenses_write on expenses;
drop policy if exists expenses_select on expenses;
create policy expenses_select on expenses for select
  using (auth_is_owner_or_admin() and (outlet_id is null or auth_has_outlet_access(outlet_id)));
revoke insert, update, delete on expenses from authenticated, anon;

-- Categories stay owner/admin master data, but are never deleted (they are
-- referenced by historical expenses): deactivate instead.
revoke delete on expense_categories from authenticated, anon;

-- ---------------------------------------------------------------------
-- Internal: who may record / change an expense at a location.

create or replace function _require_expense_manager(p_outlet_id uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_user uuid := _require_active_user();
begin
  if not auth_is_owner_or_admin() then
    raise exception 'Hanya owner atau admin yang dapat mengelola pengeluaran' using errcode = '42501';
  end if;
  if p_outlet_id is not null and not auth_has_outlet_access(p_outlet_id) then
    raise exception 'Anda tidak memiliki akses ke outlet ini' using errcode = '42501';
  end if;
  return v_user;
end;
$$;

revoke all on function _require_expense_manager(uuid) from public, authenticated, anon;

-- Expense date (a Jakarta calendar day) as an instant for the cash ledger.
create or replace function _expense_instant(p_date date)
returns timestamptz
language sql
stable
as $$
  select case
    when p_date = (now() at time zone 'Asia/Jakarta')::date then now()
    else (p_date::timestamp + time '12:00') at time zone 'Asia/Jakarta'
  end
$$;

revoke all on function _expense_instant(date) from public, authenticated, anon;

-- ---------------------------------------------------------------------
-- p_payload:
--   idempotency_key  uuid (required)
--   expense_date     date (Jakarta), not in the future
--   outlet_id        uuid | null (null = central / pusat)
--   category_id      uuid (active category)
--   description      text 3..200
--   amount           numeric > 0
--   payment_method   cash | qris | bank_transfer | debit | other
--   reference_number text
--   notes            text

create or replace function create_expense(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid;
  v_key uuid;
  v_outlet uuid;
  v_category uuid;
  v_date date;
  v_amount numeric;
  v_method payment_method_type;
  v_description text := trim(coalesce(p_payload->>'description', ''));
  v_existing expenses%rowtype;
  v_id uuid;
begin
  begin
    v_key := (p_payload->>'idempotency_key')::uuid;
    v_outlet := nullif(p_payload->>'outlet_id', '')::uuid;
    v_category := (p_payload->>'category_id')::uuid;
    v_date := (p_payload->>'expense_date')::date;
    v_amount := (p_payload->>'amount')::numeric;
    v_method := (p_payload->>'payment_method')::payment_method_type;
  exception when others then
    raise exception 'Data pengeluaran tidak valid';
  end;

  v_user := _require_expense_manager(v_outlet);

  if v_key is null then
    raise exception 'Kunci idempotensi wajib diisi';
  end if;
  select * into v_existing from expenses where idempotency_key = v_key;
  if found then
    if v_existing.created_by <> v_user then
      raise exception 'Kunci idempotensi sudah dipakai';
    end if;
    return jsonb_build_object('expense_id', v_existing.id, 'replayed', true);
  end if;

  if v_outlet is not null and not exists (select 1 from outlets where id = v_outlet and is_active) then
    raise exception 'Outlet tidak aktif';
  end if;
  if v_category is null or not exists (select 1 from expense_categories where id = v_category and is_active) then
    raise exception 'Kategori pengeluaran tidak ditemukan atau tidak aktif';
  end if;
  if v_date is null then
    raise exception 'Tanggal pengeluaran wajib diisi';
  end if;
  if v_date > (now() at time zone 'Asia/Jakarta')::date then
    raise exception 'Tanggal pengeluaran tidak boleh di masa depan';
  end if;
  if v_amount is null or v_amount <= 0 or v_amount > 999999999999 then
    raise exception 'Jumlah pengeluaran harus lebih dari 0';
  end if;
  if v_method is null then
    raise exception 'Metode pembayaran wajib diisi';
  end if;
  if length(v_description) < 3 then
    raise exception 'Deskripsi minimal 3 karakter';
  end if;

  insert into expenses (
    expense_date, outlet_id, category_id, description, amount, payment_method,
    reference_number, notes, created_by, idempotency_key
  ) values (
    v_date, v_outlet, v_category, left(v_description, 200), round(v_amount, 2), v_method,
    nullif(left(trim(coalesce(p_payload->>'reference_number', '')), 100), ''),
    nullif(left(trim(coalesce(p_payload->>'notes', '')), 500), ''),
    v_user, v_key
  )
  returning id into v_id;

  if v_method = 'cash' then
    insert into cash_movements (outlet_id, direction, amount, source_type, source_id, description, created_by, occurred_at)
    values (v_outlet, 'out', round(v_amount, 2), 'expense', v_id, 'Pengeluaran: ' || left(v_description, 100), v_user,
      _expense_instant(v_date));
  end if;

  insert into audit_logs (actor_id, action, entity_type, entity_id, outlet_id, after_data)
  values (v_user, 'expense.create', 'expense', v_id, v_outlet,
    jsonb_build_object('amount', round(v_amount, 2), 'expense_date', v_date, 'category_id', v_category,
      'payment_method', v_method, 'description', left(v_description, 200)));

  return jsonb_build_object('expense_id', v_id, 'replayed', false);
end;
$$;

revoke all on function create_expense(jsonb) from public;
grant execute on function create_expense(jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- Descriptive fields only: category, description, reference_number, notes.

create or replace function update_expense_details(p_id uuid, p_payload jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid;
  v_row expenses%rowtype;
  v_category uuid;
  v_description text := trim(coalesce(p_payload->>'description', ''));
begin
  select * into v_row from expenses where id = p_id for update;
  if not found then
    raise exception 'Pengeluaran tidak ditemukan';
  end if;
  v_user := _require_expense_manager(v_row.outlet_id);
  if v_row.status <> 'posted' then
    raise exception 'Pengeluaran yang dibatalkan tidak dapat diubah';
  end if;

  begin
    v_category := (p_payload->>'category_id')::uuid;
  exception when others then
    raise exception 'Kategori pengeluaran tidak valid';
  end;
  if v_category is null or not exists (
    select 1 from expense_categories where id = v_category and (is_active or id = v_row.category_id)
  ) then
    raise exception 'Kategori pengeluaran tidak ditemukan atau tidak aktif';
  end if;
  if length(v_description) < 3 then
    raise exception 'Deskripsi minimal 3 karakter';
  end if;

  update expenses
  set category_id = v_category,
      description = left(v_description, 200),
      reference_number = nullif(left(trim(coalesce(p_payload->>'reference_number', '')), 100), ''),
      notes = nullif(left(trim(coalesce(p_payload->>'notes', '')), 500), ''),
      updated_by = v_user
  where id = p_id;

  insert into audit_logs (actor_id, action, entity_type, entity_id, outlet_id, before_data, after_data)
  values (v_user, 'expense.update', 'expense', p_id, v_row.outlet_id,
    jsonb_build_object('category_id', v_row.category_id, 'description', v_row.description,
      'reference_number', v_row.reference_number, 'notes', v_row.notes),
    (select jsonb_build_object('category_id', category_id, 'description', description,
      'reference_number', reference_number, 'notes', notes) from expenses where id = p_id));
end;
$$;

revoke all on function update_expense_details(uuid, jsonb) from public;
grant execute on function update_expense_details(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------

create or replace function void_expense(p_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid;
  v_row expenses%rowtype;
  v_reason text := trim(coalesce(p_reason, ''));
begin
  select * into v_row from expenses where id = p_id for update;
  if not found then
    raise exception 'Pengeluaran tidak ditemukan';
  end if;
  v_user := _require_expense_manager(v_row.outlet_id);
  if v_row.status <> 'posted' then
    raise exception 'Pengeluaran ini sudah dibatalkan';
  end if;
  if length(v_reason) < 3 then
    raise exception 'Isi alasan pembatalan (minimal 3 karakter)';
  end if;

  update expenses
  set status = 'void', voided_by = v_user, voided_at = now(), void_reason = left(v_reason, 300)
  where id = p_id;

  if v_row.payment_method = 'cash' then
    insert into cash_movements (outlet_id, direction, amount, source_type, source_id, description, created_by)
    values (v_row.outlet_id, 'in', v_row.amount, 'expense_void', p_id,
      'Pembatalan pengeluaran: ' || left(v_row.description, 100), v_user);
  end if;

  insert into audit_logs (actor_id, action, entity_type, entity_id, outlet_id, before_data, after_data)
  values (v_user, 'expense.void', 'expense', p_id, v_row.outlet_id,
    jsonb_build_object('amount', v_row.amount, 'expense_date', v_row.expense_date,
      'payment_method', v_row.payment_method, 'description', v_row.description),
    jsonb_build_object('reason', left(v_reason, 300)));
end;
$$;

revoke all on function void_expense(uuid, text) from public;
grant execute on function void_expense(uuid, text) to authenticated;

-- ---------------------------------------------------------------------
-- Totals for the expense page (same visibility rules as the list).
-- p_outlet: null = every location the caller can see; p_central_only = only
-- expenses without an outlet.

create or replace function expense_summary(
  p_start date,
  p_end date,
  p_outlet_id uuid default null,
  p_central_only boolean default false,
  p_category_id uuid default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_result jsonb;
begin
  if not auth_is_owner_or_admin() then
    raise exception 'Hanya owner atau admin yang dapat melihat pengeluaran' using errcode = '42501';
  end if;
  if p_outlet_id is not null and not auth_has_outlet_access(p_outlet_id) then
    raise exception 'Anda tidak memiliki akses ke outlet ini' using errcode = '42501';
  end if;

  with visible as (
    select e.*
    from expenses e
    where e.status = 'posted'
      and e.expense_date between p_start and p_end
      and (e.outlet_id is null or auth_has_outlet_access(e.outlet_id))
      and (p_outlet_id is null or e.outlet_id = p_outlet_id)
      and (not p_central_only or e.outlet_id is null)
      and (p_category_id is null or e.category_id = p_category_id)
  )
  select jsonb_build_object(
    'total', coalesce((select sum(amount) from visible), 0),
    'count', (select count(*) from visible),
    'cash_total', coalesce((select sum(amount) from visible where payment_method = 'cash'), 0),
    'by_category', coalesce((
      select jsonb_agg(jsonb_build_object('category', c.name, 'total', t.total) order by t.total desc)
      from (select category_id, sum(amount) as total from visible group by category_id) t
      join expense_categories c on c.id = t.category_id
    ), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;

revoke all on function expense_summary(date, date, uuid, boolean, uuid) from public;
grant execute on function expense_summary(date, date, uuid, boolean, uuid) to authenticated;

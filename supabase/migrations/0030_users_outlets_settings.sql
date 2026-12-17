-- 0030: User, outlet and system settings management through RPCs.
--
-- Problems before this migration:
--   * user_outlets_write let any admin insert user_outlets rows, including
--     assigning themselves to every outlet, which defeated outlet isolation.
--   * profiles_update_self let a deactivated user set is_active back to
--     true; profiles_update_owner / profiles_insert_owner allowed any column.
--   * auth_has_outlet_access() did not check is_active for assigned users.
--   * Anyone could sign up through the public auth endpoint and become an
--     active cashier (0018 fixed the role, not the activation).
--   * outlets_write / inventory_locations_write let admins create outlets,
--     change codes, toggle the central-warehouse flag or deactivate an
--     outlet that still held stock or an open shift.
--   * app_settings_write / payment_methods_write let admins change
--     owner-level settings. Checkout accepted payment types whose method
--     was deactivated.
--   * audit_logs were readable by admins; the spec reserves them for owners.
--
-- Rules implemented here:
--   Owner  manages every user and outlet and the system settings.
--   Admin  manages cashiers only, and only cashiers whose outlets are all
--          within the admin's own outlets (or who have none yet); edits
--          details of assigned outlets; cannot create/deactivate outlets.
--   Nobody changes their own role, outlets or active status, and the last
--   active owner cannot be demoted or deactivated.
-- Creating a user needs the Supabase Auth admin API (service role), so the
-- server action calls authorize_user_creation() first, creates the auth
-- user, then setup_new_user() as the acting user. Password resets are
-- authorized (and audited) by authorize_password_reset() before the server
-- calls the admin API.

-- ------------------------------------------------------ helper fixes

create or replace function auth_has_outlet_access(p_outlet_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from profiles p
    where p.id = auth.uid() and p.is_active
      and (p.role = 'owner' or exists (
        select 1 from user_outlets uo where uo.user_id = p.id and uo.outlet_id = p_outlet_id
      ))
  );
$$;

-- Self-registered accounts (no role in app metadata, which only the
-- service role can set) start inactive until an owner/admin sets them up.
create or replace function handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role app_role := 'cashier';
  v_managed boolean := coalesce((new.raw_app_meta_data ->> 'role') in ('owner', 'admin', 'cashier'), false);
begin
  if v_managed then
    v_role := (new.raw_app_meta_data ->> 'role')::app_role;
  end if;

  insert into public.profiles (id, full_name, role, is_active)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), new.email),
    v_role,
    v_managed
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

-- ------------------------------------------------------ lock down writes

drop policy if exists profiles_update_self on profiles;
drop policy if exists profiles_update_owner on profiles;
drop policy if exists profiles_insert_owner on profiles;
drop policy if exists user_outlets_write on user_outlets;
drop policy if exists outlets_write on outlets;
drop policy if exists inventory_locations_write on inventory_locations;
drop policy if exists app_settings_write on app_settings;
drop policy if exists payment_methods_write on payment_methods;

revoke insert, update, delete on profiles, user_outlets, outlets, inventory_locations, app_settings, payment_methods
  from authenticated, anon;

drop policy if exists audit_logs_select on audit_logs;
create policy audit_logs_select on audit_logs for select using (
  exists (select 1 from profiles where id = auth.uid() and role = 'owner' and is_active)
);
revoke insert, update, delete on audit_logs from authenticated, anon;

create index if not exists idx_audit_logs_created on audit_logs(created_at desc);
create index if not exists idx_audit_logs_entity on audit_logs(entity_type, entity_id);
create index if not exists idx_audit_logs_actor on audit_logs(actor_id, created_at desc);

-- ------------------------------------------------------ actor helpers

create or replace function _actor_role()
returns app_role
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_role app_role;
begin
  perform _require_active_user();
  select role into v_role from profiles where id = auth.uid();
  if v_role not in ('owner', 'admin') then
    raise exception 'Hanya owner atau admin yang dapat mengelola pengaturan ini' using errcode = '42501';
  end if;
  return v_role;
end;
$$;
revoke all on function _actor_role() from public, authenticated, anon;

create or replace function _require_owner()
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_user uuid := _require_active_user();
begin
  if not exists (select 1 from profiles where id = v_user and role = 'owner') then
    raise exception 'Hanya owner yang dapat mengubah pengaturan ini' using errcode = '42501';
  end if;
  return v_user;
end;
$$;
revoke all on function _require_owner() from public, authenticated, anon;

-- Can the current user manage the target user as they are now?
create or replace function _can_manage_user(p_target uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
    when not exists (select 1 from profiles where id = auth.uid() and is_active and role in ('owner', 'admin')) then false
    when exists (select 1 from profiles where id = auth.uid() and role = 'owner') then true
    else exists (
      select 1 from profiles t
      where t.id = p_target and t.role = 'cashier' and t.id <> auth.uid()
        and not exists (
          select 1 from user_outlets uo
          where uo.user_id = t.id
            and not exists (select 1 from user_outlets mine where mine.user_id = auth.uid() and mine.outlet_id = uo.outlet_id)
        )
    )
  end;
$$;
revoke all on function _can_manage_user(uuid) from public, authenticated, anon;

-- Validates a role + outlet assignment the current user is allowed to grant.
create or replace function _check_grant(p_role app_role, p_outlets uuid[])
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_actor app_role := _actor_role();
  v_bad text;
begin
  if p_role is null then
    raise exception 'Peran wajib dipilih';
  end if;
  if v_actor = 'admin' and p_role <> 'cashier' then
    raise exception 'Admin hanya dapat mengelola akun kasir' using errcode = '42501';
  end if;
  if coalesce(cardinality(p_outlets), 0) > 50 then
    raise exception 'Terlalu banyak outlet';
  end if;
  select o.name into v_bad
  from unnest(coalesce(p_outlets, '{}')) as x(id)
  left join outlets o on o.id = x.id
  where o.id is null or not o.is_active
  limit 1;
  if found then
    raise exception 'Outlet % tidak ditemukan atau tidak aktif', coalesce(v_bad, '');
  end if;
  if v_actor = 'admin' and exists (
    select 1 from unnest(coalesce(p_outlets, '{}')) as x(id)
    where not exists (select 1 from user_outlets where user_id = auth.uid() and outlet_id = x.id)
  ) then
    raise exception 'Anda hanya dapat menugaskan kasir ke outlet Anda sendiri' using errcode = '42501';
  end if;
  if p_role = 'cashier' and coalesce(cardinality(p_outlets), 0) = 0 then
    raise exception 'Kasir wajib ditugaskan ke minimal satu outlet';
  end if;
end;
$$;
revoke all on function _check_grant(app_role, uuid[]) from public, authenticated, anon;

create or replace function _user_snapshot(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'full_name', p.full_name, 'phone', p.phone, 'role', p.role, 'is_active', p.is_active,
    'outlet_ids', coalesce((select jsonb_agg(outlet_id order by outlet_id) from user_outlets where user_id = p.id), '[]'::jsonb)
  )
  from profiles p where p.id = p_user;
$$;
revoke all on function _user_snapshot(uuid) from public, authenticated, anon;

-- ------------------------------------------------------------ users

create or replace function list_users()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, auth
as $$
declare
  v_role app_role := _actor_role();
  v_me uuid := auth.uid();
begin
  return coalesce((
    select jsonb_agg(row_to_json(t)::jsonb order by t.is_active desc, t.role, t.full_name)
    from (
      select p.id, p.full_name, p.phone, p.role, p.is_active, p.created_at,
        u.email, u.last_sign_in_at,
        coalesce((select array_agg(uo.outlet_id) from user_outlets uo where uo.user_id = p.id), '{}') as outlet_ids,
        _can_manage_user(p.id) as can_manage,
        p.id = v_me as is_self
      from profiles p
      left join auth.users u on u.id = p.id
      where v_role = 'owner'
        or p.id = v_me
        or _can_manage_user(p.id)
        -- Admins also see (read-only) colleagues at their outlets.
        or exists (
          select 1 from user_outlets uo join user_outlets mine on mine.outlet_id = uo.outlet_id and mine.user_id = v_me
          where uo.user_id = p.id
        )
    ) t
  ), '[]'::jsonb);
end;
$$;
revoke all on function list_users() from public;
grant execute on function list_users() to authenticated;

create or replace function authorize_user_creation(p_role app_role, p_outlet_ids uuid[])
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform _check_grant(p_role, p_outlet_ids);
  return true;
end;
$$;
revoke all on function authorize_user_creation(app_role, uuid[]) from public;
grant execute on function authorize_user_creation(app_role, uuid[]) to authenticated;

-- p_payload: { full_name, phone, role, outlet_ids }
create or replace function setup_new_user(p_user_id uuid, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := _require_active_user();
  v_profile profiles%rowtype;
  v_role app_role;
  v_outlets uuid[];
  v_name text := trim(coalesce(p_payload->>'full_name', ''));
begin
  begin
    v_role := (p_payload->>'role')::app_role;
    v_outlets := coalesce(array(select jsonb_array_elements_text(p_payload->'outlet_ids')::uuid), '{}');
  exception when others then
    raise exception 'Data pengguna tidak valid';
  end;
  perform _check_grant(v_role, v_outlets);

  select * into v_profile from profiles where id = p_user_id for update;
  if not found then
    raise exception 'Akun pengguna tidak ditemukan';
  end if;
  -- Only a freshly created, never set-up account can be claimed this way.
  if v_profile.created_at < now() - interval '15 minutes'
     or v_profile.role <> v_role
     or exists (select 1 from user_outlets where user_id = p_user_id)
     or exists (select 1 from audit_logs where entity_type = 'user' and entity_id = p_user_id) then
    raise exception 'Akun ini tidak dapat disiapkan ulang' using errcode = '42501';
  end if;
  if length(v_name) < 2 then
    raise exception 'Nama minimal 2 karakter';
  end if;

  update profiles
    set full_name = left(v_name, 100),
        phone = nullif(left(trim(coalesce(p_payload->>'phone', '')), 30), ''),
        is_active = true
  where id = p_user_id;
  insert into user_outlets (user_id, outlet_id) select p_user_id, x from unnest(v_outlets) x on conflict do nothing;

  insert into audit_logs (actor_id, action, entity_type, entity_id, after_data)
  values (v_actor, 'user.create', 'user', p_user_id, _user_snapshot(p_user_id));

  return jsonb_build_object('user_id', p_user_id);
end;
$$;
revoke all on function setup_new_user(uuid, jsonb) from public;
grant execute on function setup_new_user(uuid, jsonb) to authenticated;

-- p_payload: { full_name, phone, role, is_active, outlet_ids }
-- Returns whether the active flag changed, so the server can also block or
-- unblock sign-in at the auth layer.
create or replace function update_user_access(p_user_id uuid, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := _require_active_user();
  v_actor_role app_role := _actor_role();
  v_before jsonb;
  v_target profiles%rowtype;
  v_role app_role;
  v_active boolean;
  v_outlets uuid[];
  v_name text := trim(coalesce(p_payload->>'full_name', ''));
  v_self boolean := p_user_id = v_actor;
  v_outlets_changed boolean;
begin
  begin
    v_role := (p_payload->>'role')::app_role;
    v_active := (p_payload->>'is_active')::boolean;
    v_outlets := coalesce(array(select jsonb_array_elements_text(p_payload->'outlet_ids')::uuid), '{}');
  exception when others then
    raise exception 'Data pengguna tidak valid';
  end;

  select * into v_target from profiles where id = p_user_id for update;
  if not found then
    raise exception 'Pengguna tidak ditemukan';
  end if;
  v_before := _user_snapshot(p_user_id);
  v_outlets_changed := (select coalesce(array_agg(x order by x), '{}') from unnest(v_outlets) x)
    is distinct from (select coalesce(array_agg(outlet_id order by outlet_id), '{}') from user_outlets where user_id = p_user_id);

  if v_self then
    if v_role <> v_target.role or v_active <> v_target.is_active or (v_outlets_changed and v_actor_role <> 'owner') then
      raise exception 'Anda tidak dapat mengubah peran, status, atau outlet akun Anda sendiri' using errcode = '42501';
    end if;
  elsif not _can_manage_user(p_user_id) then
    raise exception 'Anda tidak memiliki izin untuk mengubah pengguna ini' using errcode = '42501';
  end if;

  if not v_self or v_outlets_changed then
    perform _check_grant(v_role, v_outlets);
  end if;

  if v_target.role = 'owner' and v_target.is_active and (v_role <> 'owner' or not v_active)
     and (select count(*) from profiles where role = 'owner' and is_active) <= 1 then
    raise exception 'Harus ada minimal satu owner aktif';
  end if;
  if length(v_name) < 2 then
    raise exception 'Nama minimal 2 karakter';
  end if;

  update profiles
    set full_name = left(v_name, 100),
        phone = nullif(left(trim(coalesce(p_payload->>'phone', '')), 30), ''),
        role = v_role,
        is_active = v_active
  where id = p_user_id;

  if v_outlets_changed then
    delete from user_outlets where user_id = p_user_id and outlet_id <> all (v_outlets);
    insert into user_outlets (user_id, outlet_id) select p_user_id, x from unnest(v_outlets) x on conflict do nothing;
  end if;

  if _user_snapshot(p_user_id) is distinct from v_before then
    insert into audit_logs (actor_id, action, entity_type, entity_id, before_data, after_data)
    values (v_actor,
      case when v_active <> v_target.is_active then (case when v_active then 'user.activate' else 'user.deactivate' end)
           when v_role <> v_target.role then 'user.role_change'
           else 'user.update' end,
      'user', p_user_id, v_before, _user_snapshot(p_user_id));
  end if;

  return jsonb_build_object('user_id', p_user_id, 'active_changed', v_active <> v_target.is_active, 'is_active', v_active);
end;
$$;
revoke all on function update_user_access(uuid, jsonb) from public;
grant execute on function update_user_access(uuid, jsonb) to authenticated;

create or replace function authorize_password_reset(p_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := _require_active_user();
begin
  perform _actor_role();
  if p_user_id <> v_actor and not _can_manage_user(p_user_id) then
    raise exception 'Anda tidak memiliki izin untuk mengatur ulang kata sandi pengguna ini' using errcode = '42501';
  end if;
  insert into audit_logs (actor_id, action, entity_type, entity_id)
  values (v_actor, 'user.password_reset', 'user', p_user_id);
  return true;
end;
$$;
revoke all on function authorize_password_reset(uuid) from public;
grant execute on function authorize_password_reset(uuid) to authenticated;

-- ---------------------------------------------------------- outlets
-- p_payload: { id?, code, name, address, phone, operating_hours,
--              receipt_footer_message, is_central_warehouse, is_active }

create or replace function save_outlet(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := _require_active_user();
  v_role app_role := _actor_role();
  v_id uuid;
  v_before outlets%rowtype;
  v_code text := upper(trim(coalesce(p_payload->>'code', '')));
  v_name text := trim(coalesce(p_payload->>'name', ''));
  v_central boolean;
  v_active boolean;
  v_location uuid;
  v_after outlets%rowtype;
begin
  begin
    v_id := nullif(p_payload->>'id', '')::uuid;
    v_central := coalesce((p_payload->>'is_central_warehouse')::boolean, false);
    v_active := coalesce((p_payload->>'is_active')::boolean, true);
  exception when others then
    raise exception 'Data outlet tidak valid';
  end;

  if length(v_name) < 2 then
    raise exception 'Nama outlet minimal 2 karakter';
  end if;

  if v_id is null then
    if v_role <> 'owner' then
      raise exception 'Hanya owner yang dapat menambah outlet' using errcode = '42501';
    end if;
    if v_code !~ '^[A-Z0-9-]{2,12}$' then
      raise exception 'Kode outlet 2–12 karakter: huruf, angka, atau tanda hubung';
    end if;
    if exists (select 1 from outlets where code = v_code) then
      raise exception 'Kode outlet % sudah dipakai', v_code;
    end if;
    insert into outlets (code, name, address, phone, operating_hours, receipt_footer_message, is_central_warehouse, is_active)
    values (v_code, left(v_name, 100),
      nullif(left(trim(coalesce(p_payload->>'address', '')), 300), ''),
      nullif(left(trim(coalesce(p_payload->>'phone', '')), 30), ''),
      nullif(left(trim(coalesce(p_payload->>'operating_hours', '')), 100), ''),
      nullif(left(trim(coalesce(p_payload->>'receipt_footer_message', '')), 200), ''),
      v_central, true)
    returning id into v_id;
    insert into inventory_locations (outlet_id, type, name)
    values (v_id, case when v_central then 'warehouse' else 'outlet' end::location_type,
      case when v_central then left(v_name, 100) else 'Lokasi ' || left(v_name, 93) end);

    select * into v_after from outlets where id = v_id;
    insert into audit_logs (actor_id, action, entity_type, entity_id, outlet_id, after_data)
    values (v_actor, 'outlet.create', 'outlet', v_id, v_id, to_jsonb(v_after));
    return jsonb_build_object('outlet_id', v_id, 'created', true);
  end if;

  select * into v_before from outlets where id = v_id for update;
  if not found then
    raise exception 'Outlet tidak ditemukan';
  end if;
  if v_role = 'admin' then
    if not exists (select 1 from user_outlets where user_id = v_actor and outlet_id = v_id) then
      raise exception 'Anda hanya dapat mengubah outlet yang ditugaskan kepada Anda' using errcode = '42501';
    end if;
    if v_code <> v_before.code or v_active <> v_before.is_active then
      raise exception 'Hanya owner yang dapat mengubah kode atau status outlet' using errcode = '42501';
    end if;
  end if;
  if v_central <> v_before.is_central_warehouse then
    raise exception 'Jenis outlet (gudang pusat atau outlet penjualan) tidak dapat diubah';
  end if;
  if v_code <> v_before.code then
    if v_code !~ '^[A-Z0-9-]{2,12}$' then
      raise exception 'Kode outlet 2–12 karakter: huruf, angka, atau tanda hubung';
    end if;
    if exists (select 1 from outlets where code = v_code and id <> v_id) then
      raise exception 'Kode outlet % sudah dipakai', v_code;
    end if;
  end if;

  if v_before.is_active and not v_active then
    if exists (select 1 from cashier_shifts where outlet_id = v_id and status = 'open') then
      raise exception 'Masih ada shift kasir yang terbuka di outlet ini';
    end if;
    if exists (select 1 from held_orders where outlet_id = v_id and status = 'held') then
      raise exception 'Masih ada pesanan ditahan di outlet ini';
    end if;
    if exists (
      select 1 from stock_transfers t join inventory_locations l
        on l.id in (t.source_location_id, t.destination_location_id)
      where l.outlet_id = v_id and t.status in ('draft', 'in_transit')
    ) then
      raise exception 'Masih ada transfer stok yang belum selesai untuk outlet ini';
    end if;
    if exists (
      select 1 from inventory_balances b join inventory_locations l on l.id = b.location_id
      where l.outlet_id = v_id and b.quantity_on_hand > 0
    ) then
      raise exception 'Outlet masih memiliki stok. Pindahkan atau catat stok sebelum menonaktifkan outlet.';
    end if;
    if exists (select 1 from stock_opnames o join inventory_locations l on l.id = o.location_id
               where l.outlet_id = v_id and o.status = 'submitted') then
      raise exception 'Masih ada stok opname yang menunggu persetujuan';
    end if;
  end if;

  update outlets set
    code = v_code,
    name = left(v_name, 100),
    address = nullif(left(trim(coalesce(p_payload->>'address', '')), 300), ''),
    phone = nullif(left(trim(coalesce(p_payload->>'phone', '')), 30), ''),
    operating_hours = nullif(left(trim(coalesce(p_payload->>'operating_hours', '')), 100), ''),
    receipt_footer_message = nullif(left(trim(coalesce(p_payload->>'receipt_footer_message', '')), 200), ''),
    is_active = v_active
  where id = v_id;
  update inventory_locations set is_active = v_active where outlet_id = v_id and is_active <> v_active;

  select * into v_after from outlets where id = v_id;
  if to_jsonb(v_after) - 'updated_at' is distinct from to_jsonb(v_before) - 'updated_at' then
    insert into audit_logs (actor_id, action, entity_type, entity_id, outlet_id, before_data, after_data)
    values (v_actor,
      case when v_active <> v_before.is_active then (case when v_active then 'outlet.activate' else 'outlet.deactivate' end)
           else 'outlet.update' end,
      'outlet', v_id, v_id, to_jsonb(v_before) - 'updated_at', to_jsonb(v_after) - 'updated_at');
  end if;
  return jsonb_build_object('outlet_id', v_id, 'created', false);
end;
$$;
revoke all on function save_outlet(jsonb) from public;
grant execute on function save_outlet(jsonb) to authenticated;

-- --------------------------------------------------------- settings

insert into app_settings (key, value, description)
values ('business.name', '"Ayam Penyet"'::jsonb, 'Nama usaha yang tampil di struk dan laporan')
on conflict (key) do nothing;

-- p_values: { key: value, ... } limited to the keys below.
create or replace function update_app_settings(p_values jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := _require_owner();
  v_key text;
  v_value jsonb;
  v_before jsonb;
  v_changed jsonb := '{}'::jsonb;
begin
  if jsonb_typeof(p_values) is distinct from 'object' then
    raise exception 'Data pengaturan tidak valid';
  end if;
  for v_key, v_value in select key, value from jsonb_each(p_values) loop
    case v_key
      when 'business.name' then
        if jsonb_typeof(v_value) <> 'string' or length(trim(v_value #>> '{}')) not between 2 and 80 then
          raise exception 'Nama usaha 2–80 karakter';
        end if;
        v_value := to_jsonb(trim(v_value #>> '{}'));
      when 'pos.require_open_shift' then
        if jsonb_typeof(v_value) <> 'boolean' then
          raise exception 'Nilai wajib shift tidak valid';
        end if;
      when 'pos.max_held_orders' then
        if jsonb_typeof(v_value) <> 'number' or (v_value #>> '{}')::numeric <> trunc((v_value #>> '{}')::numeric)
           or (v_value #>> '{}')::numeric not between 1 and 200 then
          raise exception 'Maksimum pesanan ditahan harus bilangan bulat 1–200';
        end if;
      else
        raise exception 'Pengaturan % tidak dikenal', v_key;
    end case;

    select value into v_before from app_settings where key = v_key for update;
    if v_before is distinct from v_value then
      insert into app_settings (key, value, updated_by, updated_at)
      values (v_key, v_value, v_actor, now())
      on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now();
      v_changed := v_changed || jsonb_build_object(v_key, jsonb_build_object('before', v_before, 'after', v_value));
    end if;
  end loop;

  if v_changed <> '{}'::jsonb then
    insert into audit_logs (actor_id, action, entity_type, after_data)
    values (v_actor, 'settings.update', 'app_settings', v_changed);
  end if;
  return jsonb_build_object('changed', (select count(*) from jsonb_object_keys(v_changed)));
end;
$$;
revoke all on function update_app_settings(jsonb) from public;
grant execute on function update_app_settings(jsonb) to authenticated;

-- p_payload: { id?, code, name, type, is_active, sort_order }
create or replace function save_payment_method(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := _require_owner();
  v_id uuid;
  v_before payment_methods%rowtype;
  v_code text := lower(trim(coalesce(p_payload->>'code', '')));
  v_name text := trim(coalesce(p_payload->>'name', ''));
  v_type payment_method_type;
  v_active boolean;
  v_sort integer;
  v_after payment_methods%rowtype;
begin
  begin
    v_id := nullif(p_payload->>'id', '')::uuid;
    v_type := (p_payload->>'type')::payment_method_type;
    v_active := coalesce((p_payload->>'is_active')::boolean, true);
    v_sort := coalesce((p_payload->>'sort_order')::integer, 0);
  exception when others then
    raise exception 'Data metode pembayaran tidak valid';
  end;
  if length(v_name) < 2 or length(v_name) > 40 then
    raise exception 'Nama metode 2–40 karakter';
  end if;
  if v_type is null then
    raise exception 'Jenis metode wajib dipilih';
  end if;

  if v_id is null then
    if v_code !~ '^[a-z0-9_]{2,30}$' then
      raise exception 'Kode metode 2–30 karakter: huruf kecil, angka, atau garis bawah';
    end if;
    if exists (select 1 from payment_methods where code = v_code) then
      raise exception 'Kode metode % sudah dipakai', v_code;
    end if;
    insert into payment_methods (code, name, type, is_active, sort_order)
    values (v_code, v_name, v_type, v_active, v_sort)
    returning * into v_after;
    insert into audit_logs (actor_id, action, entity_type, entity_id, after_data)
    values (v_actor, 'payment_method.create', 'payment_method', v_after.id, to_jsonb(v_after));
    return jsonb_build_object('id', v_after.id);
  end if;

  select * into v_before from payment_methods where id = v_id for update;
  if not found then
    raise exception 'Metode pembayaran tidak ditemukan';
  end if;
  if v_type <> v_before.type then
    raise exception 'Jenis metode pembayaran tidak dapat diubah; buat metode baru';
  end if;

  update payment_methods set name = v_name, is_active = v_active, sort_order = v_sort where id = v_id
  returning * into v_after;
  if not exists (select 1 from payment_methods where is_active) then
    raise exception 'Minimal satu metode pembayaran harus aktif';
  end if;
  if to_jsonb(v_after) is distinct from to_jsonb(v_before) then
    insert into audit_logs (actor_id, action, entity_type, entity_id, before_data, after_data)
    values (v_actor, 'payment_method.update', 'payment_method', v_id, to_jsonb(v_before), to_jsonb(v_after));
  end if;
  return jsonb_build_object('id', v_id);
end;
$$;
revoke all on function save_payment_method(jsonb) from public;
grant execute on function save_payment_method(jsonb) to authenticated;

-- Checkout only accepts payment types that still have an active method.
create or replace function _check_payment_method_active()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from payment_methods where type = new.payment_method and is_active) then
    raise exception 'Metode pembayaran % sedang tidak aktif', new.payment_method using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function _check_payment_method_active() from public, authenticated, anon;

drop trigger if exists trg_sale_payments_method_active on sale_payments;
create trigger trg_sale_payments_method_active before insert on sale_payments
  for each row execute function _check_payment_method_active();

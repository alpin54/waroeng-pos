-- 0032: Server-computed service charge and tax; cashier discount limit.
--
-- checkout_sale_impl took tax and service_charge amounts from the request,
-- and the POS always sent 0, so the "optional tax and service charge" in
-- the spec could not be used, and any client could have sent arbitrary
-- amounts. Discounts were accepted up to the full subtotal from any role,
-- although the spec asks for "authorized discounts".
--
-- Now (owner settings, both default 0 = off):
--   pos.service_charge_percent  0–20   service = round((subtotal − discounts) × s%)
--   pos.tax_percent             0–15   tax     = round((subtotal − discounts + service) × t%)
-- Amounts are rounded to whole rupiah. Client-sent tax/service values are
-- ignored. pos.cashier_max_discount_percent (0–100, default 100 = no limit)
-- caps the total discount a cashier may give, as a share of the gross
-- line amount; owners and admins are not capped.
--
-- The 0022 wrapper (shift checks) is kept as _checkout_sale_with_shift and
-- the new checkout_sale computes charges in front of it. Idempotent
-- replays bypass the new checks so a retry returns the original sale even
-- if the settings changed in between.

insert into app_settings (key, value, description) values
  ('pos.service_charge_percent', '0'::jsonb, 'Service charge (%) dari subtotal setelah diskon; 0 = tidak dipakai'),
  ('pos.tax_percent', '0'::jsonb, 'Pajak (%) dari subtotal setelah diskon + service charge; 0 = tidak dipakai'),
  ('pos.cashier_max_discount_percent', '100'::jsonb, 'Diskon maksimum yang boleh diberikan kasir (% dari total harga)')
on conflict (key) do nothing;

create or replace function _setting_numeric(p_key text, p_default numeric)
returns numeric
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select (value #>> '{}')::numeric from app_settings where key = p_key), p_default);
$$;
revoke all on function _setting_numeric(text, numeric) from public, authenticated, anon;

-- Gross line amount and line discounts priced exactly as checkout_sale_impl
-- prices them (outlet price, variant delta). Invalid lines return null and
-- are rejected by the impl with its own message.
create or replace function _checkout_gross(p_payload jsonb)
returns table (gross numeric, line_discounts numeric)
language sql
stable
security definer
set search_path = public
as $$
  select
    sum((coalesce(pop.selling_price, p.selling_price) + coalesce(v.price_delta, 0)) * (i ->> 'quantity')::numeric),
    sum(coalesce((i ->> 'discount')::numeric, 0))
  from jsonb_array_elements(case when jsonb_typeof(p_payload -> 'items') = 'array' then p_payload -> 'items' else '[]'::jsonb end) i
  join products p on p.id = (i ->> 'product_id')::uuid
  left join product_outlet_prices pop on pop.product_id = p.id and pop.outlet_id = (p_payload ->> 'outlet_id')::uuid
  left join product_variants v on v.id = nullif(i ->> 'variant_id', '')::uuid and v.product_id = p.id;
$$;
revoke all on function _checkout_gross(jsonb) from public, authenticated, anon;

alter function checkout_sale(jsonb) rename to _checkout_sale_with_shift;
revoke all on function _checkout_sale_with_shift(jsonb) from public, authenticated, anon;

create function checkout_sale(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := _require_active_user();
  v_role app_role;
  v_gross numeric;
  v_line_discounts numeric;
  v_discount numeric;
  v_base numeric;
  v_service numeric;
  v_tax numeric;
  v_max_pct numeric;
begin
  if exists (select 1 from sales where idempotency_key = nullif(p_payload ->> 'idempotency_key', '')) then
    return _checkout_sale_with_shift(p_payload);
  end if;

  begin
    v_discount := coalesce((p_payload ->> 'discount')::numeric, 0);
  exception when others then
    raise exception 'Diskon tidak valid';
  end;

  select g.gross, g.line_discounts into v_gross, v_line_discounts from _checkout_gross(p_payload) g;
  v_gross := coalesce(v_gross, 0);
  v_line_discounts := coalesce(v_line_discounts, 0);

  select role into v_role from profiles where id = v_user;
  if v_role = 'cashier' and v_gross > 0 and (v_discount + v_line_discounts) > 0 then
    v_max_pct := least(greatest(_setting_numeric('pos.cashier_max_discount_percent', 100), 0), 100);
    if v_max_pct < 100 and (v_discount + v_line_discounts) > round(v_gross * v_max_pct / 100, 2) then
      raise exception 'Diskon melebihi batas kasir (% persen). Minta owner atau admin untuk memproses.', v_max_pct
        using errcode = 'P0001';
    end if;
  end if;

  v_base := greatest(v_gross - v_line_discounts - v_discount, 0);
  v_service := round(v_base * least(greatest(_setting_numeric('pos.service_charge_percent', 0), 0), 20) / 100, 0);
  v_tax := round((v_base + v_service) * least(greatest(_setting_numeric('pos.tax_percent', 0), 0), 15) / 100, 0);

  return _checkout_sale_with_shift(
    p_payload || jsonb_build_object('tax', v_tax, 'service_charge', v_service)
  );
end;
$$;
revoke all on function checkout_sale(jsonb) from public;
grant execute on function checkout_sale(jsonb) to authenticated;

-- Allow the owner to change the new settings through update_app_settings.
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
  v_num numeric;
begin
  if jsonb_typeof(p_values) is distinct from 'object' then
    raise exception 'Data pengaturan tidak valid';
  end if;
  for v_key, v_value in select key, value from jsonb_each(p_values) loop
    if v_key in ('pos.max_held_orders', 'pos.service_charge_percent', 'pos.tax_percent', 'pos.cashier_max_discount_percent') then
      if jsonb_typeof(v_value) <> 'number' then
        raise exception 'Nilai % harus berupa angka', v_key;
      end if;
      v_num := (v_value #>> '{}')::numeric;
    end if;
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
        if v_num <> trunc(v_num) or v_num not between 1 and 200 then
          raise exception 'Maksimum pesanan ditahan harus bilangan bulat 1–200';
        end if;
      when 'pos.service_charge_percent' then
        if v_num not between 0 and 20 or round(v_num, 2) <> v_num then
          raise exception 'Service charge 0–20%% (maksimal 2 desimal)';
        end if;
      when 'pos.tax_percent' then
        if v_num not between 0 and 15 or round(v_num, 2) <> v_num then
          raise exception 'Pajak 0–15%% (maksimal 2 desimal)';
        end if;
      when 'pos.cashier_max_discount_percent' then
        if v_num not between 0 and 100 or round(v_num, 2) <> v_num then
          raise exception 'Batas diskon kasir 0–100%%';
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

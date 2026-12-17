-- 0031: Item-specific unit conversions, managed through audited RPCs.
--
-- Conversions were global only (one factor per unit pair), but "1 pack" or
-- "1 dus" means a different number of pieces for different items. A
-- conversion can now be scoped to one inventory item; the item-specific
-- factor wins over the global one.
--
-- unit_conversions had a direct write policy for owner/admin. A changed or
-- deleted factor silently changes what checkout deducts for every recipe
-- using that unit, so writes now go through RPCs that audit the change and
-- refuse a delete that would leave a recipe line unconvertible.

alter table unit_conversions
  add column inventory_item_id uuid references inventory_items(id) on delete cascade,
  add column updated_at timestamptz not null default now();

alter table unit_conversions drop constraint if exists unit_conversions_from_unit_id_to_unit_id_key;
alter table unit_conversions add constraint unit_conversions_distinct_units check (from_unit_id <> to_unit_id);
create unique index if not exists uq_unit_conversions_scope
  on unit_conversions (from_unit_id, to_unit_id, coalesce(inventory_item_id, '00000000-0000-0000-0000-000000000000'::uuid));
create index if not exists idx_unit_conversions_item on unit_conversions(inventory_item_id);

drop policy if exists unit_conversions_write on unit_conversions;
revoke insert, update, delete on unit_conversions from authenticated, anon;

create or replace function convert_to_base_quantity(p_item_id uuid, p_unit_id uuid, p_quantity numeric, p_strict boolean default true)
returns numeric
language plpgsql
stable
set search_path = public
as $$
declare
  v_base_unit uuid;
  v_factor numeric;
  v_inverse boolean;
begin
  select base_unit_id into v_base_unit from inventory_items where id = p_item_id;

  if v_base_unit is null then
    raise exception 'Item inventory tidak ditemukan';
  end if;

  if p_unit_id is null or p_unit_id = v_base_unit then
    return p_quantity;
  end if;

  -- Item-specific first, then global; either direction.
  select factor, from_unit_id = v_base_unit into v_factor, v_inverse
  from unit_conversions
  where (inventory_item_id = p_item_id or inventory_item_id is null)
    and ((from_unit_id = p_unit_id and to_unit_id = v_base_unit) or (from_unit_id = v_base_unit and to_unit_id = p_unit_id))
  order by inventory_item_id is null, from_unit_id = v_base_unit
  limit 1;

  if v_factor is not null then
    return case when v_inverse then p_quantity / v_factor else p_quantity * v_factor end;
  end if;

  if not p_strict then
    return null;
  end if;

  raise exception 'Konversi satuan untuk item % belum diatur', (select name from inventory_items where id = p_item_id)
    using errcode = 'P0001';
end;
$$;

-- Recipe lines that can no longer be converted to their item's base unit.
create or replace function _unconvertible_recipe_item()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select ii.name || ' (' || u.code || ')'
  from product_recipe_items ri
  join inventory_items ii on ii.id = ri.inventory_item_id
  join units u on u.id = ri.unit_id
  where convert_to_base_quantity(ri.inventory_item_id, ri.unit_id, 1, false) is null
  limit 1;
$$;
revoke all on function _unconvertible_recipe_item() from public, authenticated, anon;

-- p_payload: { id?, from_unit_id, to_unit_id, factor, inventory_item_id? }
-- Meaning: 1 from_unit = factor to_unit.
create or replace function save_unit_conversion(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := _require_active_user();
  v_id uuid;
  v_from uuid;
  v_to uuid;
  v_item uuid;
  v_factor numeric;
  v_before unit_conversions%rowtype;
  v_after unit_conversions%rowtype;
  v_broken text;
begin
  perform _actor_role();
  begin
    v_id := nullif(p_payload->>'id', '')::uuid;
    v_from := (p_payload->>'from_unit_id')::uuid;
    v_to := (p_payload->>'to_unit_id')::uuid;
    v_item := nullif(p_payload->>'inventory_item_id', '')::uuid;
    v_factor := (p_payload->>'factor')::numeric;
  exception when others then
    raise exception 'Data konversi satuan tidak valid';
  end;

  if v_from is null or v_to is null or v_from = v_to then
    raise exception 'Pilih dua satuan yang berbeda';
  end if;
  if not exists (select 1 from units where id = v_from) or not exists (select 1 from units where id = v_to) then
    raise exception 'Satuan tidak ditemukan';
  end if;
  if v_factor is null or v_factor <= 0 or v_factor > 1000000 or round(v_factor, 6) <> v_factor then
    raise exception 'Faktor harus lebih dari 0 (maksimal 6 angka desimal)';
  end if;
  if v_item is not null and not exists (select 1 from inventory_items where id = v_item and is_active) then
    raise exception 'Item persediaan tidak ditemukan atau tidak aktif';
  end if;
  -- One definition per unit pair and scope, whichever direction it was entered in.
  if exists (
    select 1 from unit_conversions
    where id is distinct from v_id
      and inventory_item_id is not distinct from v_item
      and ((from_unit_id = v_from and to_unit_id = v_to) or (from_unit_id = v_to and to_unit_id = v_from))
  ) then
    raise exception 'Konversi untuk pasangan satuan ini sudah ada; ubah yang sudah ada';
  end if;

  if v_id is null then
    insert into unit_conversions (from_unit_id, to_unit_id, factor, inventory_item_id)
    values (v_from, v_to, v_factor, v_item)
    returning * into v_after;
    insert into audit_logs (actor_id, action, entity_type, entity_id, after_data)
    values (v_actor, 'unit_conversion.create', 'unit_conversion', v_after.id, to_jsonb(v_after) - 'updated_at' - 'created_at');
    return jsonb_build_object('id', v_after.id);
  end if;

  select * into v_before from unit_conversions where id = v_id for update;
  if not found then
    raise exception 'Konversi satuan tidak ditemukan';
  end if;
  update unit_conversions
    set from_unit_id = v_from, to_unit_id = v_to, factor = v_factor, inventory_item_id = v_item, updated_at = now()
  where id = v_id
  returning * into v_after;

  v_broken := _unconvertible_recipe_item();
  if v_broken is not null then
    raise exception 'Resep yang memakai % tidak bisa dihitung tanpa konversi ini', v_broken;
  end if;

  insert into audit_logs (actor_id, action, entity_type, entity_id, before_data, after_data)
  values (v_actor, 'unit_conversion.update', 'unit_conversion', v_id,
    to_jsonb(v_before) - 'updated_at' - 'created_at', to_jsonb(v_after) - 'updated_at' - 'created_at');
  return jsonb_build_object('id', v_id);
end;
$$;
revoke all on function save_unit_conversion(jsonb) from public;
grant execute on function save_unit_conversion(jsonb) to authenticated;

create or replace function delete_unit_conversion(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := _require_active_user();
  v_before unit_conversions%rowtype;
  v_broken text;
begin
  perform _actor_role();
  delete from unit_conversions where id = p_id returning * into v_before;
  if not found then
    raise exception 'Konversi satuan tidak ditemukan';
  end if;
  v_broken := _unconvertible_recipe_item();
  if v_broken is not null then
    raise exception 'Konversi ini masih dipakai resep (%); ubah resepnya dulu', v_broken;
  end if;
  insert into audit_logs (actor_id, action, entity_type, entity_id, before_data)
  values (v_actor, 'unit_conversion.delete', 'unit_conversion', p_id, to_jsonb(v_before) - 'updated_at' - 'created_at');
  return jsonb_build_object('id', p_id);
end;
$$;
revoke all on function delete_unit_conversion(uuid) from public;
grant execute on function delete_unit_conversion(uuid) to authenticated;

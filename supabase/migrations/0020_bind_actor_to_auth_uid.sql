-- 0020: Bind the acting user to auth.uid() in the remaining RPCs that took
-- it from the caller.
--
-- Security fix: process_sale_refund accepted `approved_by` from the payload
-- and only checked that the id belonged to an owner/admin, so a cashier
-- could call it directly with an admin's id and approve their own refund
-- (cash out of the drawer). record_chicken_purchase, process_chicken_batch
-- and approve_stock_opname similarly trusted caller-supplied user ids for
-- attribution.
--
-- Each original function is renamed to *_impl and made non-callable over
-- the API; a public wrapper with the original signature overwrites the
-- actor fields with auth.uid() after checking the role. Refunds now require
-- the caller to be the approving owner/admin. A cashier-initiated request
-- + approval flow is still to be built (see docs/IMPLEMENTATION_PLAN.md).

alter function process_sale_refund(jsonb) rename to process_sale_refund_impl;
revoke all on function process_sale_refund_impl(jsonb) from public, authenticated, anon;

create function process_sale_refund(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null or not auth_is_owner_or_admin() then
    raise exception 'Refund/void hanya dapat diproses oleh owner atau admin' using errcode = '42501';
  end if;

  if not auth_has_outlet_access((select outlet_id from sales where id = nullif(p_payload ->> 'sale_id', '')::uuid)) then
    raise exception 'Anda tidak memiliki akses ke outlet transaksi ini' using errcode = '42501';
  end if;

  return process_sale_refund_impl(
    p_payload
      || jsonb_build_object('approved_by', v_user)
      || jsonb_build_object('requested_by', coalesce(nullif(p_payload ->> 'requested_by', ''), v_user::text))
  );
end;
$$;

revoke all on function process_sale_refund(jsonb) from public;
grant execute on function process_sale_refund(jsonb) to authenticated;

-- ---------------------------------------------------------------------

alter function record_chicken_purchase(jsonb) rename to record_chicken_purchase_impl;
revoke all on function record_chicken_purchase_impl(jsonb) from public, authenticated, anon;

create function record_chicken_purchase(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not auth_is_owner_or_admin() then
    raise exception 'Hanya owner atau admin yang dapat mencatat pembelian' using errcode = '42501';
  end if;
  if not auth_can_manage_location(nullif(p_payload ->> 'receiving_location_id', '')::uuid) then
    raise exception 'Lokasi penerimaan tidak valid atau tidak dapat Anda akses' using errcode = '42501';
  end if;
  return record_chicken_purchase_impl(p_payload || jsonb_build_object('created_by', auth.uid()));
end;
$$;

revoke all on function record_chicken_purchase(jsonb) from public;
grant execute on function record_chicken_purchase(jsonb) to authenticated;

-- ---------------------------------------------------------------------

alter function process_chicken_batch(jsonb) rename to process_chicken_batch_impl;
revoke all on function process_chicken_batch_impl(jsonb) from public, authenticated, anon;

create function process_chicken_batch(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not auth_is_owner_or_admin() then
    raise exception 'Hanya owner atau admin yang dapat memproses ayam' using errcode = '42501';
  end if;
  if not auth_can_manage_location(nullif(p_payload ->> 'processing_location_id', '')::uuid) then
    raise exception 'Lokasi pemotongan tidak valid atau tidak dapat Anda akses' using errcode = '42501';
  end if;
  return process_chicken_batch_impl(p_payload || jsonb_build_object('processed_by', auth.uid()));
end;
$$;

revoke all on function process_chicken_batch(jsonb) from public;
grant execute on function process_chicken_batch(jsonb) to authenticated;

-- ---------------------------------------------------------------------

alter function approve_stock_opname(uuid, uuid) rename to approve_stock_opname_impl;
revoke all on function approve_stock_opname_impl(uuid, uuid) from public, authenticated, anon;

create function approve_stock_opname(p_opname_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not auth_is_owner_or_admin() then
    raise exception 'Hanya owner atau admin yang dapat menyetujui stok opname' using errcode = '42501';
  end if;
  if not auth_can_manage_location((select location_id from stock_opnames where id = p_opname_id)) then
    raise exception 'Anda tidak memiliki akses ke lokasi stok opname ini' using errcode = '42501';
  end if;
  return approve_stock_opname_impl(p_opname_id, auth.uid());
end;
$$;

revoke all on function approve_stock_opname(uuid) from public;
grant execute on function approve_stock_opname(uuid) to authenticated;

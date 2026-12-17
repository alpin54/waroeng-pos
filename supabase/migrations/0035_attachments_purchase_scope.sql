-- 0035: Document attachments; outlet scoping for purchase reads.
--
-- 1. Attachments. purchases.attachment_url and expenses.attachment_url
--    existed but nothing could fill them, and there was no storage bucket.
--    Invoices and receipts are financial documents, so:
--      * bucket 'attachments' is private (no public URLs) and has no policies
--        for API roles: the browser can neither list nor read it;
--      * the server uploads with the service role only after checking the
--        user can see the record, then links the file through
--        set_document_attachment(), which checks access again in the
--        database, accepts only a path under '<entity>/<id>/', and audits;
--      * viewing creates a short-lived signed URL, again only after the
--        record is visible to the user;
--      * a replaced file is kept in storage (and named in the audit log), so
--        what was attached before stays available as evidence.
--
-- 2. Purchase reads. purchases, purchase_items, purchase_payments,
--    chicken_purchase_details and chicken processing were readable by every
--    admin, including purchase prices of outlets they are not assigned to,
--    while writes were already limited to their locations (0020). Reads now
--    follow the same rule as inventory (0029): owner everything, admin the
--    assigned outlets plus central locations.

-- ------------------------------------------------------------- bucket
-- storage exists on Supabase; skipped where it does not (local test DBs).
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'buckets') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('attachments', 'attachments', false, 5242880,
      array['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
    on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
  end if;
end;
$$;

-- -------------------------------------------------- link an attachment
-- p_entity: 'purchase' | 'expense'; p_path null removes the link.

create or replace function set_document_attachment(p_entity text, p_id uuid, p_path text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := _require_active_user();
  v_before text;
  v_outlet uuid;
  v_location uuid;
  v_path text := nullif(trim(coalesce(p_path, '')), '');
begin
  if p_entity not in ('purchase', 'expense') then
    raise exception 'Jenis dokumen tidak dikenal';
  end if;
  if not auth_is_owner_or_admin() then
    raise exception 'Hanya owner atau admin yang dapat mengelola lampiran' using errcode = '42501';
  end if;
  if v_path is not null and v_path !~ ('^' || p_entity || '/' || p_id::text || '/[0-9a-f-]{36}\.(pdf|jpg|png|webp)$') then
    raise exception 'Lokasi berkas lampiran tidak valid';
  end if;

  if p_entity = 'purchase' then
    select attachment_url, receiving_location_id into v_before, v_location from purchases where id = p_id for update;
    if not found or not auth_can_manage_location(v_location) then
      raise exception 'Pembelian tidak ditemukan' using errcode = '42501';
    end if;
    select outlet_id into v_outlet from inventory_locations where id = v_location;
    update purchases set attachment_url = v_path where id = p_id;
  else
    select attachment_url, outlet_id into v_before, v_outlet from expenses where id = p_id for update;
    if not found then
      raise exception 'Pengeluaran tidak ditemukan' using errcode = '42501';
    end if;
    perform _require_expense_manager(v_outlet);
    update expenses set attachment_url = v_path where id = p_id;
  end if;

  if v_before is distinct from v_path then
    insert into audit_logs (actor_id, action, entity_type, entity_id, outlet_id, before_data, after_data)
    values (v_user, p_entity || case when v_path is null then '.attachment_remove' else '.attachment' end,
      p_entity, p_id, v_outlet,
      jsonb_build_object('attachment', v_before), jsonb_build_object('attachment', v_path));
  end if;

  return jsonb_build_object('previous', v_before, 'attachment', v_path);
end;
$$;
revoke all on function set_document_attachment(text, uuid, text) from public;
grant execute on function set_document_attachment(text, uuid, text) to authenticated;

-- -------------------------------------------------- purchase read scope

drop policy if exists purchases_select on purchases;
create policy purchases_select on purchases for select
  using (auth_is_owner_or_admin() and auth_can_manage_location(receiving_location_id));

drop policy if exists purchase_items_select on purchase_items;
create policy purchase_items_select on purchase_items for select
  using (exists (select 1 from purchases p where p.id = purchase_id and auth_is_owner_or_admin()
    and auth_can_manage_location(p.receiving_location_id)));

drop policy if exists purchase_payments_select on purchase_payments;
create policy purchase_payments_select on purchase_payments for select
  using (exists (select 1 from purchases p where p.id = purchase_id and auth_is_owner_or_admin()
    and auth_can_manage_location(p.receiving_location_id)));

drop policy if exists chicken_purchase_details_select on chicken_purchase_details;
create policy chicken_purchase_details_select on chicken_purchase_details for select
  using (exists (select 1 from purchases p where p.id = purchase_id and auth_is_owner_or_admin()
    and auth_can_manage_location(p.receiving_location_id)));

drop policy if exists chicken_processing_batches_select on chicken_processing_batches;
create policy chicken_processing_batches_select on chicken_processing_batches for select
  using (auth_is_owner_or_admin() and auth_can_manage_location(processing_location_id));

drop policy if exists chicken_processing_items_select on chicken_processing_items;
create policy chicken_processing_items_select on chicken_processing_items for select
  using (exists (select 1 from chicken_processing_batches b where b.id = batch_id and auth_is_owner_or_admin()
    and auth_can_manage_location(b.processing_location_id)));

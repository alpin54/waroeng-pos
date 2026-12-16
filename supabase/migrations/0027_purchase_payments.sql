-- 0027: Purchase payments.
--
-- Chicken purchases (0011) stored a payment_status chosen by the client and
-- never wrote purchase_payments, so a "paid" chicken purchase had no
-- payment amount, date or method: it was missing from cash flow and could
-- not be reconciled. There was also no way to pay an unpaid purchase later.
-- Chicken purchases also lacked basic validation (weight, price, discount,
-- item type, supplier, duplicate invoice).
--
-- Now:
--   * record_chicken_purchase_impl validates its input like other
--     purchases and records the payment (paid_amount + payment_method) in
--     purchase_payments; the status is derived from the amount paid.
--     For older clients, payment_status 'paid' without paid_amount means
--     "paid in full"; 'partial' without an amount is rejected.
--   * record_purchase_payment(purchase_id, amount, method, reference, date)
--     pays (part of) an outstanding purchase, recalculates the status and
--     writes the audit log.
--   * Existing purchases marked paid without any payment row get one
--     backfill payment (method 'other', dated on the purchase date) so
--     reports stay consistent. Partial ones without rows cannot be
--     reconstructed and are left as they are.

create or replace function record_chicken_purchase_impl(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_purchase_id uuid;
  v_invoice_number text := nullif(trim(coalesce(p_payload ->> 'invoice_number', '')), '');
  v_total_chickens integer;
  v_total_weight numeric(14,3);
  v_pricing_method pricing_method;
  v_purchase_price numeric(16,2);
  v_additional_costs numeric(16,2);
  v_discount numeric(16,2);
  v_paid_amount numeric(16,2);
  v_payment_method payment_method_type;
  v_purchase_date date;
  v_supplier_id uuid;
  v_subtotal numeric(16,2);
  v_total_cost numeric(16,2);
  v_avg_cost_per_chicken numeric(16,4);
  v_status payment_status;
  v_location_id uuid;
  v_whole_chicken_item_id uuid;
  v_created_by uuid := (p_payload ->> 'created_by')::uuid;
begin
  if not auth_is_owner_or_admin() then
    raise exception 'Hanya owner atau admin yang dapat mencatat pembelian ayam' using errcode = '42501';
  end if;

  begin
    v_total_chickens := (p_payload ->> 'total_chickens')::integer;
    v_total_weight := (p_payload ->> 'total_weight_kg')::numeric;
    v_pricing_method := (p_payload ->> 'pricing_method')::pricing_method;
    v_purchase_price := (p_payload ->> 'purchase_price')::numeric;
    v_additional_costs := coalesce(nullif(p_payload ->> 'additional_costs', '')::numeric, 0);
    v_discount := coalesce(nullif(p_payload ->> 'discount', '')::numeric, 0);
    v_paid_amount := nullif(p_payload ->> 'paid_amount', '')::numeric;
    v_payment_method := coalesce(nullif(p_payload ->> 'payment_method', ''), 'cash')::payment_method_type;
    v_purchase_date := coalesce(nullif(p_payload ->> 'purchase_date', '')::date, (now() at time zone 'Asia/Jakarta')::date);
    v_supplier_id := nullif(p_payload ->> 'supplier_id', '')::uuid;
    v_location_id := nullif(p_payload ->> 'receiving_location_id', '')::uuid;
    v_whole_chicken_item_id := nullif(p_payload ->> 'whole_chicken_item_id', '')::uuid;
  exception when others then
    raise exception 'Data pembelian ayam tidak valid';
  end;

  if v_total_chickens is null or v_total_chickens <= 0 then
    raise exception 'Jumlah ayam harus lebih dari 0';
  end if;
  if v_total_weight is null or v_total_weight <= 0 then
    raise exception 'Total berat harus lebih dari 0';
  end if;
  if v_pricing_method is null then
    raise exception 'Metode harga wajib dipilih';
  end if;
  if v_purchase_price is null or v_purchase_price < 0 then
    raise exception 'Harga pembelian tidak valid';
  end if;
  if v_additional_costs < 0 or v_discount < 0 then
    raise exception 'Diskon dan biaya tambahan tidak boleh negatif';
  end if;
  if v_purchase_date > (now() at time zone 'Asia/Jakarta')::date then
    raise exception 'Tanggal pembelian tidak boleh di masa depan';
  end if;
  if v_supplier_id is null or not exists (select 1 from suppliers where id = v_supplier_id and is_active) then
    raise exception 'Supplier tidak valid atau nonaktif';
  end if;
  if v_whole_chicken_item_id is null or not exists (
    select 1 from inventory_items where id = v_whole_chicken_item_id and type = 'whole_chicken' and is_active
  ) then
    raise exception 'Item ayam utuh tidak valid';
  end if;

  v_subtotal := round(case v_pricing_method
    when 'per_kg' then v_purchase_price * v_total_weight
    when 'per_chicken' then v_purchase_price * v_total_chickens
    else v_purchase_price
  end, 2);

  if v_discount > v_subtotal + v_additional_costs then
    raise exception 'Diskon pembelian melebihi total';
  end if;
  v_total_cost := v_subtotal + v_additional_costs - v_discount;
  v_avg_cost_per_chicken := v_total_cost / v_total_chickens;

  if v_paid_amount is null then
    v_paid_amount := case p_payload ->> 'payment_status'
      when 'paid' then v_total_cost
      when 'partial' then null
      else 0
    end;
    if v_paid_amount is null then
      raise exception 'Isi jumlah yang sudah dibayar untuk pembayaran sebagian';
    end if;
  end if;
  if v_paid_amount < 0 then
    raise exception 'Jumlah dibayar tidak boleh negatif';
  end if;
  if v_paid_amount > v_total_cost then
    raise exception 'Jumlah dibayar melebihi total pembelian';
  end if;
  v_status := case
    when v_paid_amount = 0 then 'unpaid'
    when v_paid_amount >= v_total_cost then 'paid'
    else 'partial'
  end::payment_status;

  if v_invoice_number is null then
    v_invoice_number := next_document_number('PO-AYAM');
  elsif exists (select 1 from purchases where invoice_number = v_invoice_number) then
    raise exception 'Nomor invoice % sudah digunakan', v_invoice_number;
  end if;

  insert into purchases (
    invoice_number, purchase_date, supplier_id, receiving_location_id,
    is_chicken_purchase, subtotal, additional_costs, discount, total_cost,
    payment_status, notes, attachment_url, created_by
  ) values (
    v_invoice_number, v_purchase_date, v_supplier_id,
    v_location_id, true, v_subtotal, v_additional_costs, v_discount, v_total_cost,
    v_status, nullif(trim(coalesce(p_payload ->> 'notes', '')), ''), p_payload ->> 'attachment_url', v_created_by
  ) returning id into v_purchase_id;

  insert into chicken_purchase_details (
    purchase_id, total_weight_kg, total_chickens, pricing_method, purchase_price,
    avg_cost_per_chicken, remaining_chickens, status
  ) values (
    v_purchase_id, v_total_weight, v_total_chickens, v_pricing_method, v_purchase_price,
    v_avg_cost_per_chicken, v_total_chickens, 'pending'
  );

  perform record_inventory_movement(
    v_whole_chicken_item_id, v_location_id, 'purchase', v_total_chickens,
    v_avg_cost_per_chicken, 'purchase', v_purchase_id, v_created_by,
    'Pembelian ayam ' || v_invoice_number
  );

  if v_paid_amount > 0 then
    insert into purchase_payments (purchase_id, payment_method, amount, reference_number, created_by)
    values (v_purchase_id, v_payment_method, v_paid_amount, nullif(trim(coalesce(p_payload ->> 'payment_reference', '')), ''), v_created_by);
  end if;

  insert into audit_logs (actor_id, action, entity_type, entity_id, after_data)
  values (v_created_by, 'purchase.create', 'purchase', v_purchase_id,
    jsonb_build_object('invoice_number', v_invoice_number, 'total_cost', v_total_cost, 'type', 'chicken',
      'paid_amount', v_paid_amount));

  return jsonb_build_object(
    'purchase_id', v_purchase_id,
    'invoice_number', v_invoice_number,
    'avg_cost_per_chicken', v_avg_cost_per_chicken,
    'total_cost', v_total_cost,
    'payment_status', v_status
  );
end;
$$;

revoke all on function record_chicken_purchase_impl(jsonb) from public, authenticated, anon;

-- ---------------------------------------------------------------------

create or replace function record_purchase_payment(
  p_purchase_id uuid,
  p_amount numeric,
  p_payment_method text,
  p_reference text default null,
  p_paid_on date default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := _require_active_user();
  v_purchase purchases%rowtype;
  v_paid numeric(16,2);
  v_method payment_method_type;
  v_paid_on date := coalesce(p_paid_on, (now() at time zone 'Asia/Jakarta')::date);
  v_status payment_status;
begin
  if not auth_is_owner_or_admin() then
    raise exception 'Hanya owner atau admin yang dapat mencatat pembayaran pembelian' using errcode = '42501';
  end if;

  select * into v_purchase from purchases where id = p_purchase_id for update;
  if not found then
    raise exception 'Pembelian tidak ditemukan';
  end if;
  if not auth_can_manage_location(v_purchase.receiving_location_id) then
    raise exception 'Anda tidak memiliki akses ke lokasi pembelian ini' using errcode = '42501';
  end if;

  begin
    v_method := p_payment_method::payment_method_type;
  exception when others then
    raise exception 'Metode pembayaran tidak valid';
  end;
  if v_method is null then
    raise exception 'Metode pembayaran wajib diisi';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'Jumlah pembayaran harus lebih dari 0';
  end if;
  if v_paid_on > (now() at time zone 'Asia/Jakarta')::date then
    raise exception 'Tanggal pembayaran tidak boleh di masa depan';
  end if;
  if v_paid_on < v_purchase.purchase_date then
    raise exception 'Tanggal pembayaran tidak boleh sebelum tanggal pembelian';
  end if;

  select coalesce(sum(amount), 0) into v_paid from purchase_payments where purchase_id = p_purchase_id;
  if round(p_amount, 2) > v_purchase.total_cost - v_paid then
    raise exception 'Jumlah pembayaran melebihi sisa tagihan (%)', v_purchase.total_cost - v_paid;
  end if;

  insert into purchase_payments (purchase_id, payment_method, amount, paid_at, reference_number, created_by)
  values (
    p_purchase_id, v_method, round(p_amount, 2),
    case when v_paid_on = (now() at time zone 'Asia/Jakarta')::date then now()
      else (v_paid_on::timestamp + time '12:00') at time zone 'Asia/Jakarta' end,
    nullif(left(trim(coalesce(p_reference, '')), 100), ''), v_user
  );

  v_paid := v_paid + round(p_amount, 2);
  v_status := case when v_paid >= v_purchase.total_cost then 'paid' else 'partial' end::payment_status;
  update purchases set payment_status = v_status where id = p_purchase_id;

  insert into audit_logs (actor_id, action, entity_type, entity_id, after_data)
  values (v_user, 'purchase.payment', 'purchase', p_purchase_id,
    jsonb_build_object('amount', round(p_amount, 2), 'method', v_method, 'paid_on', v_paid_on,
      'total_paid', v_paid, 'status', v_status));

  return jsonb_build_object('payment_status', v_status, 'paid', v_paid, 'outstanding', v_purchase.total_cost - v_paid);
end;
$$;

revoke all on function record_purchase_payment(uuid, numeric, text, text, date) from public;
grant execute on function record_purchase_payment(uuid, numeric, text, text, date) to authenticated;

-- ---------------------------------------------------------------------
-- Backfill: purchases marked paid with no payment rows.

insert into purchase_payments (purchase_id, payment_method, amount, paid_at, reference_number, created_by)
select p.id, 'other', p.total_cost,
  (p.purchase_date::timestamp + time '12:00') at time zone 'Asia/Jakarta',
  'Migrasi 0027: status lunas tanpa catatan pembayaran', p.created_by
from purchases p
where p.payment_status = 'paid' and p.total_cost > 0
  and not exists (select 1 from purchase_payments pp where pp.purchase_id = p.id);

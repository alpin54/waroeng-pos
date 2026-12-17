-- 0036: Header notifications.
--
-- The bell in the header was a placeholder. my_notifications() returns what
-- needs the current user's attention, computed from live data (nothing is
-- stored), scoped exactly like the pages it links to:
--   owner / admin (locations they manage, outlets they can access):
--     refund/void requests waiting for approval, stock opnames waiting for
--     approval, transfers in transit to them, draft transfers not yet sent,
--     low stock (chicken and other items), unpaid purchases, cashier shifts
--     open for more than 18 hours;
--   cashier (own records only, no cost or purchase information):
--     own refund requests still pending, own requests decided in the last
--     24 hours, own shift open for more than 12 hours.
-- Each entry: { kind, title, detail, count, href, tone }.

create or replace function my_notifications()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_user uuid := _require_active_user();
  v_role app_role;
  v_items jsonb := '[]'::jsonb;
  v_n bigint;
  v_m bigint;
  v_amount numeric;

  -- Appends an entry when n > 0.
  v_entry jsonb;
begin
  select role into v_role from profiles where id = v_user;

  if v_role in ('owner', 'admin') then
    select count(*) into v_n
    from sale_refunds r join sales s on s.id = r.sale_id
    where r.status = 'pending' and auth_has_outlet_access(s.outlet_id);
    if v_n > 0 then
      v_items := v_items || jsonb_build_object('kind', 'refund_pending', 'count', v_n, 'tone', 'warning',
        'title', 'Refund/void menunggu persetujuan', 'detail', v_n || ' pengajuan', 'href', '/sales/refunds');
    end if;

    select count(*) into v_n from stock_opnames
    where status = 'submitted' and auth_can_manage_location(location_id);
    if v_n > 0 then
      v_items := v_items || jsonb_build_object('kind', 'opname_pending', 'count', v_n, 'tone', 'warning',
        'title', 'Stok opname menunggu persetujuan', 'detail', v_n || ' dokumen', 'href', '/inventory/opname');
    end if;

    select count(*) into v_n from stock_transfers
    where status = 'in_transit' and auth_can_manage_location(destination_location_id);
    if v_n > 0 then
      v_items := v_items || jsonb_build_object('kind', 'transfer_incoming', 'count', v_n, 'tone', 'info',
        'title', 'Transfer stok menunggu diterima', 'detail', v_n || ' transfer dalam perjalanan', 'href', '/inventory/transfers');
    end if;

    select count(*) into v_n from stock_transfers
    where status = 'draft' and auth_can_manage_location(source_location_id);
    if v_n > 0 then
      v_items := v_items || jsonb_build_object('kind', 'transfer_draft', 'count', v_n, 'tone', 'neutral',
        'title', 'Transfer draf belum dikirim', 'detail', v_n || ' transfer', 'href', '/inventory/transfers');
    end if;

    select count(*) filter (where ii.type in ('whole_chicken', 'chicken_part')),
           count(*) filter (where ii.type not in ('whole_chicken', 'chicken_part'))
      into v_n, v_m
    from inventory_balances b
    join inventory_items ii on ii.id = b.inventory_item_id
    join inventory_locations l on l.id = b.location_id
    where ii.is_active and l.is_active and ii.min_stock_threshold > 0
      and b.quantity_on_hand <= ii.min_stock_threshold
      and auth_can_manage_location(b.location_id);
    if v_n > 0 then
      v_items := v_items || jsonb_build_object('kind', 'low_stock_chicken', 'count', v_n, 'tone', 'danger',
        'title', 'Stok ayam menipis', 'detail', v_n || ' item × lokasi', 'href', '/inventory/chicken-stock');
    end if;
    if v_m > 0 then
      v_items := v_items || jsonb_build_object('kind', 'low_stock_items', 'count', v_m, 'tone', 'danger',
        'title', 'Stok bahan menipis', 'detail', v_m || ' item × lokasi', 'href', '/inventory/ingredient-stock');
    end if;

    select count(*), coalesce(sum(p.total_cost - coalesce(pp.paid, 0)), 0) into v_n, v_amount
    from purchases p
    left join lateral (select sum(amount) as paid from purchase_payments where purchase_id = p.id) pp on true
    where p.payment_status <> 'paid' and auth_can_manage_location(p.receiving_location_id);
    if v_n > 0 then
      v_items := v_items || jsonb_build_object('kind', 'purchase_unpaid', 'count', v_n, 'tone', 'neutral',
        'title', 'Pembelian belum lunas', 'detail', v_n || ' faktur', 'amount', round(v_amount, 2),
        'href', '/purchases/history');
    end if;

    select count(*) into v_n from cashier_shifts
    where status = 'open' and opened_at < now() - interval '18 hours' and auth_has_outlet_access(outlet_id);
    if v_n > 0 then
      v_items := v_items || jsonb_build_object('kind', 'shift_overdue', 'count', v_n, 'tone', 'warning',
        'title', 'Shift kasir belum ditutup', 'detail', v_n || ' shift terbuka lebih dari 18 jam', 'href', '/sales/shifts');
    end if;
  else
    select count(*) into v_n from sale_refunds where requested_by = v_user and status = 'pending';
    if v_n > 0 then
      v_items := v_items || jsonb_build_object('kind', 'my_refund_pending', 'count', v_n, 'tone', 'info',
        'title', 'Pengajuan refund Anda menunggu persetujuan', 'detail', v_n || ' pengajuan', 'href', '/sales/refunds');
    end if;

    select count(*) filter (where status = 'approved'), count(*) filter (where status = 'rejected') into v_n, v_m
    from sale_refunds
    where requested_by = v_user and coalesce(approved_at, rejected_at) > now() - interval '24 hours';
    if v_n > 0 then
      v_items := v_items || jsonb_build_object('kind', 'my_refund_approved', 'count', v_n, 'tone', 'success',
        'title', 'Pengajuan refund disetujui', 'detail', v_n || ' dalam 24 jam terakhir', 'href', '/sales/refunds');
    end if;
    if v_m > 0 then
      v_items := v_items || jsonb_build_object('kind', 'my_refund_rejected', 'count', v_m, 'tone', 'danger',
        'title', 'Pengajuan refund ditolak', 'detail', v_m || ' dalam 24 jam terakhir', 'href', '/sales/refunds');
    end if;
  end if;

  -- Everyone: own shift left open for a long time.
  select count(*) into v_n from cashier_shifts
  where cashier_id = v_user and status = 'open' and opened_at < now() - interval '12 hours';
  if v_n > 0 then
    v_items := v_items || jsonb_build_object('kind', 'my_shift_long', 'count', v_n, 'tone', 'warning',
      'title', 'Shift Anda masih terbuka', 'detail', 'Dibuka lebih dari 12 jam lalu. Tutup shift setelah selesai.',
      'href', '/sales/shifts');
  end if;

  return jsonb_build_object('items', v_items, 'generated_at', now());
end;
$$;
revoke all on function my_notifications() from public;
grant execute on function my_notifications() to authenticated;

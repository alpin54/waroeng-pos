-- Row Level Security. All writes to transactional tables go exclusively
-- through the SECURITY DEFINER RPC functions defined in prior migrations
-- (they run with elevated privileges and validate role/outlet access
-- internally), so these tables intentionally have SELECT-only policies for
-- end users; no INSERT/UPDATE/DELETE policy means those operations are
-- denied for the `authenticated` role once RLS is enabled.

alter table profiles enable row level security;
alter table outlets enable row level security;
alter table inventory_locations enable row level security;
alter table user_outlets enable row level security;
alter table suppliers enable row level security;
alter table categories enable row level security;
alter table units enable row level security;
alter table unit_conversions enable row level security;
alter table inventory_items enable row level security;
alter table products enable row level security;
alter table product_outlets enable row level security;
alter table product_outlet_prices enable row level security;
alter table product_variants enable row level security;
alter table product_recipes enable row level security;
alter table product_recipe_items enable row level security;
alter table chicken_cutting_templates enable row level security;
alter table chicken_cutting_template_items enable row level security;
alter table purchases enable row level security;
alter table purchase_items enable row level security;
alter table purchase_payments enable row level security;
alter table chicken_purchase_details enable row level security;
alter table chicken_processing_batches enable row level security;
alter table chicken_processing_items enable row level security;
alter table inventory_balances enable row level security;
alter table inventory_batches enable row level security;
alter table inventory_movements enable row level security;
alter table stock_transfers enable row level security;
alter table stock_transfer_items enable row level security;
alter table stock_opnames enable row level security;
alter table stock_opname_items enable row level security;
alter table inventory_wastes enable row level security;
alter table payment_methods enable row level security;
alter table cashier_shifts enable row level security;
alter table held_orders enable row level security;
alter table sales enable row level security;
alter table sale_items enable row level security;
alter table sale_item_ingredients enable row level security;
alter table sale_payments enable row level security;
alter table sale_refunds enable row level security;
alter table sale_refund_items enable row level security;
alter table expense_categories enable row level security;
alter table expenses enable row level security;
alter table cash_movements enable row level security;
alter table app_settings enable row level security;
alter table audit_logs enable row level security;
alter table document_sequences enable row level security;

-- Profiles ----------------------------------------------------------------

create policy profiles_select on profiles for select
  using (id = auth.uid() or auth_is_owner_or_admin());

create policy profiles_update_self on profiles for update
  using (id = auth.uid())
  with check (id = auth.uid() and role = (select role from profiles where id = auth.uid()));

create policy profiles_update_owner on profiles for update
  using (
    exists (select 1 from profiles me where me.id = auth.uid() and me.role = 'owner')
  );

create policy profiles_insert_owner on profiles for insert
  with check (exists (select 1 from profiles me where me.id = auth.uid() and me.role = 'owner'));

-- Outlets & locations: readable by any active authenticated user with
-- outlet access; owner/admin manage.

create policy outlets_select on outlets for select
  using (auth_has_outlet_access(id));

create policy outlets_write on outlets for all
  using (auth_is_owner_or_admin())
  with check (auth_is_owner_or_admin());

create policy inventory_locations_select on inventory_locations for select
  using (outlet_id is null or auth_has_outlet_access(outlet_id));

create policy inventory_locations_write on inventory_locations for all
  using (auth_is_owner_or_admin())
  with check (auth_is_owner_or_admin());

create policy user_outlets_select on user_outlets for select
  using (user_id = auth.uid() or auth_is_owner_or_admin());

create policy user_outlets_write on user_outlets for all
  using (auth_is_owner_or_admin())
  with check (auth_is_owner_or_admin());

-- Reference data shared by all authenticated, writable by owner/admin.

create policy suppliers_select on suppliers for select using (auth_is_owner_or_admin());
create policy suppliers_write on suppliers for all using (auth_is_owner_or_admin()) with check (auth_is_owner_or_admin());

create policy categories_select on categories for select using (auth.uid() is not null);
create policy categories_write on categories for all using (auth_is_owner_or_admin()) with check (auth_is_owner_or_admin());

create policy units_select on units for select using (auth.uid() is not null);
create policy units_write on units for all using (auth_is_owner_or_admin()) with check (auth_is_owner_or_admin());

create policy unit_conversions_select on unit_conversions for select using (auth.uid() is not null);
create policy unit_conversions_write on unit_conversions for all using (auth_is_owner_or_admin()) with check (auth_is_owner_or_admin());

-- Inventory items: visible to all (needed for POS/product browsing),
-- cost figures live only in inventory_balances (locked down below).
create policy inventory_items_select on inventory_items for select using (auth.uid() is not null);
create policy inventory_items_write on inventory_items for all using (auth_is_owner_or_admin()) with check (auth_is_owner_or_admin());

-- Products: visible to all authenticated (POS needs this); managed by owner/admin.
create policy products_select on products for select using (auth.uid() is not null);
create policy products_write on products for all using (auth_is_owner_or_admin()) with check (auth_is_owner_or_admin());

create policy product_outlets_select on product_outlets for select using (auth.uid() is not null);
create policy product_outlets_write on product_outlets for all using (auth_is_owner_or_admin()) with check (auth_is_owner_or_admin());

create policy product_outlet_prices_select on product_outlet_prices for select using (auth.uid() is not null);
create policy product_outlet_prices_write on product_outlet_prices for all using (auth_is_owner_or_admin()) with check (auth_is_owner_or_admin());

create policy product_variants_select on product_variants for select using (auth.uid() is not null);
create policy product_variants_write on product_variants for all using (auth_is_owner_or_admin()) with check (auth_is_owner_or_admin());

-- Recipes expose ingredient quantities (a proxy for HPP) -- owner/admin only.
create policy product_recipes_select on product_recipes for select using (auth_is_owner_or_admin());
create policy product_recipes_write on product_recipes for all using (auth_is_owner_or_admin()) with check (auth_is_owner_or_admin());

create policy product_recipe_items_select on product_recipe_items for select using (auth_is_owner_or_admin());
create policy product_recipe_items_write on product_recipe_items for all using (auth_is_owner_or_admin()) with check (auth_is_owner_or_admin());

create policy chicken_cutting_templates_select on chicken_cutting_templates for select using (auth_is_owner_or_admin());
create policy chicken_cutting_templates_write on chicken_cutting_templates for all using (auth_is_owner_or_admin()) with check (auth_is_owner_or_admin());

create policy chicken_cutting_template_items_select on chicken_cutting_template_items for select using (auth_is_owner_or_admin());
create policy chicken_cutting_template_items_write on chicken_cutting_template_items for all using (auth_is_owner_or_admin()) with check (auth_is_owner_or_admin());

-- Purchasing: owner/admin only, end to end. Cashiers have zero access.

create policy purchases_select on purchases for select using (auth_is_owner_or_admin());
create policy purchase_items_select on purchase_items for select using (auth_is_owner_or_admin());
create policy purchase_payments_select on purchase_payments for select using (auth_is_owner_or_admin());
create policy chicken_purchase_details_select on chicken_purchase_details for select using (auth_is_owner_or_admin());
create policy chicken_processing_batches_select on chicken_processing_batches for select using (auth_is_owner_or_admin());
create policy chicken_processing_items_select on chicken_processing_items for select using (auth_is_owner_or_admin());

-- Non-chicken purchase payment inserts also flow through a simple insert
-- policy since there is no dedicated RPC for recording a payment (lower risk).
create policy purchase_payments_write on purchase_payments for insert with check (auth_is_owner_or_admin());

-- Inventory balances/movements/batches carry cost (HPP) data -- owner/admin
-- only via direct table access. Cashiers read stock levels through the
-- v_pos_stock view (quantity only, no cost) created below.
create policy inventory_balances_select on inventory_balances for select using (auth_is_owner_or_admin());
create policy inventory_batches_select on inventory_batches for select using (auth_is_owner_or_admin());
create policy inventory_movements_select on inventory_movements for select using (auth_is_owner_or_admin());

-- Stock transfers / opname / waste: operational, not strictly financial,
-- but still restricted to owner/admin per role matrix (cashiers manage
-- inventory nowhere in the spec).
create policy stock_transfers_select on stock_transfers for select using (auth_is_owner_or_admin());
create policy stock_transfers_write on stock_transfers for insert with check (auth_is_owner_or_admin());
create policy stock_transfers_update on stock_transfers for update using (auth_is_owner_or_admin());

create policy stock_transfer_items_select on stock_transfer_items for select using (auth_is_owner_or_admin());
create policy stock_transfer_items_write on stock_transfer_items for insert with check (auth_is_owner_or_admin());

create policy stock_opnames_select on stock_opnames for select using (auth_is_owner_or_admin());
create policy stock_opnames_write on stock_opnames for insert with check (auth_is_owner_or_admin());
create policy stock_opnames_update on stock_opnames for update using (auth_is_owner_or_admin());

create policy stock_opname_items_select on stock_opname_items for select using (auth_is_owner_or_admin());
create policy stock_opname_items_write on stock_opname_items for insert with check (auth_is_owner_or_admin());

create policy inventory_wastes_select on inventory_wastes for select using (auth_is_owner_or_admin());
create policy inventory_wastes_write on inventory_wastes for insert with check (auth_is_owner_or_admin());

-- Payment methods: readable by everyone, managed by owner/admin.
create policy payment_methods_select on payment_methods for select using (auth.uid() is not null);
create policy payment_methods_write on payment_methods for all using (auth_is_owner_or_admin()) with check (auth_is_owner_or_admin());

-- Cashier shifts: cashier sees/opens/closes their own; owner/admin see all
-- within their outlet access.
create policy cashier_shifts_select on cashier_shifts for select
  using (cashier_id = auth.uid() or (auth_is_owner_or_admin() and auth_has_outlet_access(outlet_id)));

create policy cashier_shifts_insert on cashier_shifts for insert
  with check (cashier_id = auth.uid() and auth_has_outlet_access(outlet_id));

create policy cashier_shifts_update on cashier_shifts for update
  using (cashier_id = auth.uid() or auth_is_owner_or_admin());

-- Held orders: cashier manages their own outlet's held orders.
create policy held_orders_select on held_orders for select using (auth_has_outlet_access(outlet_id));
create policy held_orders_write on held_orders for all
  using (auth_has_outlet_access(outlet_id))
  with check (auth_has_outlet_access(outlet_id) and cashier_id = auth.uid());

-- Sales: visible to any outlet-assigned user (including cashier), per spec
-- ("view sales history for assigned outlet"). HPP/profit columns are
-- additionally column-revoked below so even this broader row access never
-- exposes cost data.
create policy sales_select on sales for select using (auth_has_outlet_access(outlet_id));
create policy sale_items_select on sale_items for select
  using (exists (select 1 from sales s where s.id = sale_id and auth_has_outlet_access(s.outlet_id)));

-- Ingredient-level cost consumption is owner/admin only outright.
create policy sale_item_ingredients_select on sale_item_ingredients for select using (auth_is_owner_or_admin());

create policy sale_payments_select on sale_payments for select
  using (exists (select 1 from sales s where s.id = sale_id and auth_has_outlet_access(s.outlet_id)));

create policy sale_refunds_select on sale_refunds for select
  using (exists (select 1 from sales s where s.id = sale_id and auth_has_outlet_access(s.outlet_id)));
create policy sale_refund_items_select on sale_refund_items for select
  using (exists (
    select 1 from sale_refunds r join sales s on s.id = r.sale_id
    where r.id = refund_id and auth_has_outlet_access(s.outlet_id)
  ));

-- Expenses: owner/admin only.
create policy expense_categories_select on expense_categories for select using (auth_is_owner_or_admin());
create policy expense_categories_write on expense_categories for all using (auth_is_owner_or_admin()) with check (auth_is_owner_or_admin());

create policy expenses_select on expenses for select using (auth_is_owner_or_admin());
create policy expenses_write on expenses for all using (auth_is_owner_or_admin()) with check (auth_is_owner_or_admin());

create policy cash_movements_select on cash_movements for select using (auth_is_owner_or_admin());

create policy app_settings_select on app_settings for select using (auth.uid() is not null);
create policy app_settings_write on app_settings for all using (auth_is_owner_or_admin()) with check (auth_is_owner_or_admin());

create policy audit_logs_select on audit_logs for select using (auth_is_owner_or_admin());

create policy document_sequences_select on document_sequences for select using (auth_is_owner_or_admin());

-- Column-level lock-down of HPP/profit figures ----------------------------
-- No Postgres role distinguishes "owner/admin" from "cashier" (both are the
-- `authenticated` role), so column grants cannot themselves be role-aware.
-- We therefore revoke these columns from everyone over PostgREST and expose
-- them only via SECURITY DEFINER report functions/views that check
-- auth_is_owner_or_admin() internally (see 0014_views_and_reports.sql).
revoke select (total_hpp) on sales from authenticated;
revoke select (unit_hpp_snapshot) on sale_items from authenticated;

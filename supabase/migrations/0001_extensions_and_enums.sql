-- Extensions
create extension if not exists "pgcrypto";
create extension if not exists "btree_gist";

-- Enums -----------------------------------------------------------------

create type app_role as enum ('owner', 'admin', 'cashier');

create type location_type as enum ('outlet', 'warehouse');

create type pricing_method as enum ('per_kg', 'per_chicken', 'manual_total');

create type payment_status as enum ('unpaid', 'partial', 'paid');

create type order_type as enum ('dine_in', 'takeaway', 'delivery');

create type sale_status as enum ('completed', 'void', 'refunded', 'partially_refunded');

create type payment_method_type as enum ('cash', 'qris', 'bank_transfer', 'debit', 'other');

create type shift_status as enum ('open', 'closed');

create type held_order_status as enum ('held', 'resumed', 'cancelled');

create type transfer_status as enum ('draft', 'in_transit', 'received', 'cancelled');

create type opname_status as enum ('draft', 'submitted', 'approved', 'rejected');

create type movement_type as enum (
  'purchase',
  'chicken_processing_input',
  'chicken_processing_output',
  'sales_deduction',
  'sales_return',
  'transfer_out',
  'transfer_in',
  'stock_adjustment',
  'stock_opname',
  'waste',
  'opening_balance'
);

create type waste_reason as enum (
  'ayam_rusak',
  'ayam_basi',
  'ayam_tidak_terjual',
  'bahan_baku_rusak',
  'kesalahan_produksi',
  'lainnya'
);

create type inventory_item_type as enum (
  'whole_chicken',
  'chicken_part',
  'raw_ingredient',
  'beverage',
  'packaging',
  'finished_product',
  'operational_supply'
);

create type batch_status as enum ('pending', 'partially_processed', 'processed', 'closed');

-- Generic updated_at trigger ---------------------------------------------

create or replace function set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

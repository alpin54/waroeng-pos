-- Auto-create a profile row when a new auth user signs up, and helpers
-- for generating sequential, collision-free document numbers.

create or replace function handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, role)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.email),
    coalesce((new.raw_user_meta_data ->> 'role')::app_role, 'cashier')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function handle_new_user();

create table document_sequences (
  prefix text primary key,
  current_value bigint not null default 0
);

-- Returns e.g. INV-20261214-000123, atomically incrementing per-day-prefix.
create or replace function next_document_number(p_prefix text)
returns text
language plpgsql
as $$
declare
  v_key text;
  v_value bigint;
begin
  v_key := p_prefix || '-' || to_char(now() at time zone 'Asia/Jakarta', 'YYYYMMDD');

  insert into document_sequences (prefix, current_value)
  values (v_key, 1)
  on conflict (prefix) do update set current_value = document_sequences.current_value + 1
  returning current_value into v_value;

  return v_key || '-' || lpad(v_value::text, 6, '0');
end;
$$;

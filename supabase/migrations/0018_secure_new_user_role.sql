-- Security fix: handle_new_user() read the role from raw_user_meta_data,
-- which any visitor can set through the public signUp endpoint, so a
-- self-registered user could make themselves "owner". The role now comes
-- only from raw_app_meta_data, which only the service role (server-side
-- user management) can write. Anything else becomes a cashier.

create or replace function handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role app_role := 'cashier';
begin
  if (new.raw_app_meta_data ->> 'role') in ('owner', 'admin', 'cashier') then
    v_role := (new.raw_app_meta_data ->> 'role')::app_role;
  end if;

  insert into public.profiles (id, full_name, role)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), new.email),
    v_role
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

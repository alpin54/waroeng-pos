-- Base table-level privileges. RLS policies (0013) are the real
-- authorization gate for row access; without a base GRANT, PostgREST
-- cannot even attempt the operation regardless of RLS, so every table that
-- expects direct (non-RPC) writes under RLS also needs the plain GRANT.
-- service_role additionally needs full access for admin scripts, seeding,
-- and the Supabase dashboard's own tooling.

grant usage on schema public to authenticated, service_role;

grant select, insert, update, delete on all tables in schema public to service_role;
grant execute on all functions in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;

alter default privileges in schema public grant select, insert, update, delete on tables to service_role;
alter default privileges in schema public grant execute on functions to service_role;
alter default privileges in schema public grant usage, select on sequences to service_role;

-- `authenticated` gets the same coarse grant; RLS policies from 0013 are
-- what actually restrict which rows each role/outlet can touch, and for
-- tables with select-only policies (purchasing, inventory cost, etc.) RLS
-- denies all inserts/updates/deletes regardless of this base grant.
grant select, insert, update, delete on all tables in schema public to authenticated;

alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;

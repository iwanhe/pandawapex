-- BUG-015: developer code logs in as its workspace role instead of SET ROLE on the engine's connection.
-- SET ROLE can be undone by the code itself (RESET ROLE, set_config('role', 'none', ...)), which then ran as the
-- server's login role. A connection that logs in as ws_<workspace> cannot leave that role.
--
-- Each workspace role gets LOGIN and a random password. The password is kept in rpx.workspaces.db_password, which only
-- the engine reads (developer code has no access to rpx.*). `rpx ws create` does the same for new workspaces.
alter table rpx.workspaces add column if not exists db_password text;

do $$
declare
   r  record;
   pw text;
begin
   for r in select w.db_role from rpx.workspaces w
             where w.db_password is null and exists (select 1 from pg_roles where rolname = w.db_role)
   loop
      pw := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');   -- 2 × 122 random bits, no extension needed
      execute format('alter role %I with login password %L', r.db_role, pw);
      update rpx.workspaces set db_password = pw where db_role = r.db_role;
   end loop;
end $$;

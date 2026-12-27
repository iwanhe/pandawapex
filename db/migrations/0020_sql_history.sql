-- Alat developer PR 1: SQL Commands (padanan APEX SQL Workshop > SQL Commands).
-- The statements a developer ran in the builder, newest first, kept per developer (the 200 latest; older ones are
-- removed when a new one is recorded). Only the statement and its outcome are kept, never its result rows.
create table if not exists rpx.sql_history (
     id          bigint      generated always as identity primary key
   , dev_user_id uuid        not null references rpx.dev_users (id) on delete cascade
   , schema_name text        not null
   , statement   text        not null
   , ran_at      timestamptz not null default now()
   , ok          boolean     not null
   , command     text
   , row_count   int
   , elapsed_ms  int         not null
   , committed   boolean     not null default false
   , constraint sql_history_statement_len check (length(statement) <= 100000)
);
create index if not exists sql_history_dev_idx on rpx.sql_history (dev_user_id, id desc);

-- DDL from SQL Commands: the workspace role may create objects in its own schemas (as an APEX parsing schema can).
-- Workspaces made before this migration get the same grant; a schema the engine cannot grant on is reported and skipped.
do $$
declare
   r record;
begin
   for r in (select w.db_role, s.schema_name from rpx.workspaces w join rpx.workspace_schemas s on s.workspace_id = w.id) loop
      begin
         execute format('grant create on schema %I to %I', r.schema_name, r.db_role);
      exception when others then
         raise notice 'grant create on schema % to % skipped: %', r.schema_name, r.db_role, sqlerrm;
      end;
   end loop;
end $$;

-- Paket B runtime sesi 3: error handling per aplikasi (padanan APEX Error Handling Function).
-- spec `error_handling:` → rpx.applications.error_handling: { constraints: {nama: pesan}, function: kode, hide_database_messages }
-- The engine hands the database error to the function through rpx_rt.error() (code, message, detail, constraint, table,
-- column, component, page, request); the function returns the message the user reads, or null for the default.
alter table rpx.applications add column if not exists error_handling jsonb not null default '{}';

create or replace function rpx_rt.error()
returns jsonb
language sql stable
as $$ select coalesce(nullif(current_setting('rpx.error', true), ''), '{}')::jsonb $$;

revoke all on function rpx_rt.error() from public;
grant execute on function rpx_rt.error() to rpx_engine, rpx_user_code;

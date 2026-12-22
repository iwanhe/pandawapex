-- Activity log (Paket B, runtime sesi 1; padanan APEX "Monitor Activity" / APEX_WORKSPACE_ACTIVITY_LOG).
-- One row per request of every application user: page, kind, user, status, duration, and the error when it failed.
-- Never item values. The session is kept as a short hash (counts sessions without exposing the cookie value).
-- Old rows are removed by the maintenance job after RPX_ACTIVITY_DAYS (default 30).
--
-- 0001 created an activity_log with another shape that nothing ever wrote to. It is replaced while empty; if it holds
-- rows (written by hand), it is kept as activity_log_0001 so nothing is lost.
do $$ begin
   if exists (select 1 from information_schema.columns where table_schema = 'rpx' and table_name = 'activity_log' and column_name = 'ts') then
      if exists (select 1 from rpx.activity_log) then
         alter table rpx.activity_log rename to activity_log_0001;
      else
         drop table rpx.activity_log;
      end if;
   end if;
end $$;

create table if not exists rpx.activity_log (
     id           bigint        generated always as identity primary key
   , app_id       uuid          not null references rpx.applications (id) on delete cascade
   , at           timestamptz   not null default now()
   , page_no      int           not null
   , kind         text          not null   -- show (GET), accept (POST), da, grid, download
   , request      text                     -- REQUEST of a submit, action of a call, region of a grid or download
   , username     text
   , session_hash text
   , status       int           not null
   , elapsed_ms   numeric(10,1) not null
   , error        text                     -- what went wrong (4xx/5xx), with the reference code of an unexpected error
);
create index if not exists activity_log_app_idx on rpx.activity_log (app_id, at desc);
create index if not exists activity_log_at_idx on rpx.activity_log (at);

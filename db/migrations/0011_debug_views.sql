-- Developer toolbar and debug (setelah checkpoint 4). One row per request recorded while debug is on for a session;
-- its messages are in rpx.debug_messages (from 0001), now tied to the view so both go together.
create table if not exists rpx.debug_views (
     id           uuid          primary key default gen_random_uuid()
   , session_id   uuid          not null references rpx.sessions (id) on delete cascade
   , app_id       uuid          not null references rpx.applications (id) on delete cascade
   , page_no      int           not null
   , kind         text          not null   -- show (GET), accept (POST), da, grid, refresh
   , request      text                     -- REQUEST of a submit, action of a call
   , username     text          not null
   , started_at   timestamptz   not null default now()
   , elapsed_ms   numeric(10,1)
   , status       int
);
create index if not exists debug_views_app_idx on rpx.debug_views (app_id, started_at desc);

delete from rpx.debug_messages m where not exists (select 1 from rpx.debug_views v where v.id = m.page_view_id);
do $$ begin
   alter table rpx.debug_messages add constraint debug_messages_view_fk
      foreign key (page_view_id) references rpx.debug_views (id) on delete cascade;
exception when duplicate_object then null;
end $$;

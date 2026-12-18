-- Saved reports of interactive reports (padanan APEX "Saved Reports": primary, public, private).
-- 0001 had rpx.ir_saved_reports keyed by region id, but every spec import (and every save in the builder) replaces the
-- regions, so reports kept there would disappear whenever the developer changed the app. It was never used; this
-- table keys a report by application + page + region static id instead, which survive an import.
drop table if exists rpx.ir_saved_reports;

create table if not exists rpx.saved_reports (
     id           uuid          primary key default gen_random_uuid()
   , app_id       uuid          not null references rpx.applications (id) on delete cascade
   , page_no      int           not null
   , region_sid   text          not null
   , kind         text          not null   -- primary (developer: the report everyone starts from), public, private
   , owner_id     uuid          references rpx.app_users (id) on delete cascade   -- who saved it; null = developer (primary)
   , owner_name   text          not null
   , name         text          not null
   , is_default   boolean       not null default false   -- private only: opened instead of the primary report
   , settings     jsonb         not null default '{}'    -- {q, sort, filters, cols}
   , created_at   timestamptz   not null default now()
   , updated_at   timestamptz   not null default now()
   , constraint saved_reports_kind_chk check (kind in ('primary', 'public', 'private'))
   , constraint saved_reports_owner_chk check (kind = 'primary' or owner_id is not null)
   , constraint saved_reports_default_chk check (not is_default or kind = 'private')
   , constraint saved_reports_name_chk check (length(btrim(name)) between 1 and 80)
);
-- one primary report per region; public names unique per region; private names unique per user
create unique index if not exists saved_reports_primary_uq on rpx.saved_reports (app_id, page_no, region_sid) where kind = 'primary';
create unique index if not exists saved_reports_public_uq on rpx.saved_reports (app_id, page_no, region_sid, lower(name)) where kind = 'public';
create unique index if not exists saved_reports_private_uq on rpx.saved_reports (app_id, page_no, region_sid, owner_id, lower(name)) where kind = 'private';
create unique index if not exists saved_reports_default_uq on rpx.saved_reports (app_id, page_no, region_sid, owner_id) where is_default;
create index if not exists saved_reports_owner_idx on rpx.saved_reports (owner_id);

drop trigger if exists saved_reports_upd on rpx.saved_reports;
create trigger saved_reports_upd before update on rpx.saved_reports for each row execute function rpx.set_updated_at();

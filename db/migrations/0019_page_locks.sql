-- Paket B builder: kunci halaman antar developer (padanan APEX Page Locks).
-- One row per locked page. While a page is locked, builder saves that change it are refused for every developer except
-- the one who holds the lock; a workspace administrator can release anyone's lock. The lock belongs to the application
-- and page number, not to rpx.pages (those rows are rebuilt on every import).
create table if not exists rpx.page_locks (
     app_id      uuid        not null references rpx.applications (id) on delete cascade
   , page_no     int         not null
   , dev_user_id uuid        not null references rpx.dev_users (id) on delete cascade
   , comment     text
   , locked_at   timestamptz not null default now()
   , primary key (app_id, page_no)
   , constraint page_locks_comment_len check (comment is null or length(comment) <= 200)
);

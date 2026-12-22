-- Collections (Paket B, runtime sesi 2; padanan APEX_COLLECTION).
-- A collection is a named list of members kept for one session of an application user (a cart, a list of rows picked
-- before saving them together, a temporary result). Each member is a jsonb object with a sequence number. Everything
-- goes when the session ends (on delete cascade from rpx.sessions).
--
-- Developer code uses it through rpx_rt only:
--   rpx_rt.collection_create('KERANJANG')                        -- error if it already exists
--   rpx_rt.collection_create_or_truncate('KERANJANG')
--   rpx_rt.collection_add('KERANJANG', jsonb_build_object('empno', 7, 'nama', 'Dewi'))  -- returns seq_id
--   rpx_rt.collection_add_member('KERANJANG', 'a', 'b')           -- {"c001": "a", "c002": "b"} like APEX c001..c050
--   select seq_id, data->>'nama' from rpx_rt.collections where collection_name = 'KERANJANG'
-- The functions that touch rpx.* run as their owner (security definer) and only ever see the session named by the
-- request context (rpx.session, set by the engine). They run no dynamic SQL; collection_create_from_query runs the
-- developer's query as the workspace role (security invoker) and hands each row to collection_add.
--
-- 0001 created rpx.collections with another shape that nothing ever wrote to. It is replaced while empty; if it holds
-- rows (written by hand), it is kept as collections_0001 so nothing is lost.
do $$ begin
   if exists (select 1 from information_schema.columns where table_schema = 'rpx' and table_name = 'collections' and column_name = 'data') then
      if exists (select 1 from rpx.collections) then
         alter table rpx.collections rename to collections_0001;
      else
         drop table rpx.collections;
      end if;
   end if;
end $$;

create table if not exists rpx.collections (
     session_id      uuid        not null references rpx.sessions (id) on delete cascade
   , collection_name text        not null
   , created_at      timestamptz not null default now()
   , primary key (session_id, collection_name)
);

create table if not exists rpx.collection_members (
     session_id      uuid        not null
   , collection_name text        not null
   , seq_id          int         not null
   , data            jsonb       not null default '{}'
   , updated_at      timestamptz not null default now()
   , primary key (session_id, collection_name, seq_id)
   , foreign key (session_id, collection_name) references rpx.collections (session_id, collection_name) on delete cascade
);

-- BUG-016: rpx_rt.set_item('P1_X', null) emptied every item of the block (jsonb_set is strict, so a null value made the
-- whole item map null). A null now becomes JSON null: the item is emptied, the others stay.
create or replace function rpx_rt.set_item(p_name text, p_value text)
returns void
language sql
as $$
   select set_config('rpx.items'
                    , jsonb_set(rpx_rt.ctx_items(), array[upper(p_name)], coalesce(to_jsonb(p_value), 'null'::jsonb), true)::text
                    , true);
$$;

-- the session of the current request; collections exist only inside an application session
create or replace function rpx_rt.collection_session()
returns uuid
language plpgsql stable
security definer set search_path = pg_catalog, rpx, pg_temp
as $$
declare
   l_id uuid;
begin
   l_id := nullif(current_setting('rpx.session', true), '')::uuid;
   if l_id is null or not exists (select 1 from rpx.sessions where id = l_id) then
      raise exception 'Collection hanya bisa dipakai di dalam sesi aplikasi.';
   end if;
   return l_id;
end;
$$;

-- names are case-insensitive like APEX: stored in upper case
create or replace function rpx_rt.collection_name(p_name text)
returns text
language plpgsql immutable
as $$
declare
   l_name text := upper(btrim(coalesce(p_name, '')));
begin
   if l_name !~ '^[A-Z][A-Z0-9_]{0,99}$' then
      raise exception 'Nama collection tidak sah: "%".', coalesce(p_name, '')
         using hint = 'Pakai huruf, angka, dan garis bawah, diawali huruf, paling banyak 100 karakter.';
   end if;
   return l_name;
end;
$$;

-- the head row of an existing collection, locked so two requests of one session do not hand out the same seq_id
create or replace function rpx_rt.collection_lock(p_name text)
returns text
language plpgsql
security definer set search_path = pg_catalog, rpx, pg_temp
as $$
declare
   l_name text := rpx_rt.collection_name(p_name);
begin
   perform 1 from rpx.collections
    where session_id = rpx_rt.collection_session() and collection_name = l_name
      for update;
   if not found then
      raise exception 'Collection % belum ada.', l_name
         using hint = 'Buat dulu dengan rpx_rt.collection_create atau rpx_rt.collection_create_or_truncate.';
   end if;
   return l_name;
end;
$$;

create or replace function rpx_rt.collection_exists(p_name text)
returns boolean
language sql stable
security definer set search_path = pg_catalog, rpx, pg_temp
as $$
   select exists (select 1 from rpx.collections
                   where session_id = rpx_rt.collection_session() and collection_name = rpx_rt.collection_name(p_name))
$$;

create or replace function rpx_rt.collection_create(p_name text)
returns void
language plpgsql
security definer set search_path = pg_catalog, rpx, pg_temp
as $$
declare
   l_session uuid := rpx_rt.collection_session();
   l_name    text := rpx_rt.collection_name(p_name);
begin
   if (select count(*) from rpx.collections where session_id = l_session) >= 100 then
      raise exception 'Sesi ini sudah memakai 100 collection.' using hint = 'Hapus collection yang tidak dipakai lagi.';
   end if;
   insert into rpx.collections (session_id, collection_name) values (l_session, l_name);
exception
   when unique_violation then
      raise exception 'Collection % sudah ada.', l_name
         using hint = 'Pakai rpx_rt.collection_create_or_truncate untuk memakainya lagi dari kosong.';
end;
$$;

create or replace function rpx_rt.collection_create_or_truncate(p_name text)
returns void
language plpgsql
security definer set search_path = pg_catalog, rpx, pg_temp
as $$
begin
   if rpx_rt.collection_exists(p_name) then
      perform rpx_rt.collection_truncate(p_name);
   else
      perform rpx_rt.collection_create(p_name);
   end if;
end;
$$;

create or replace function rpx_rt.collection_truncate(p_name text)
returns void
language plpgsql
security definer set search_path = pg_catalog, rpx, pg_temp
as $$
declare
   l_name text := rpx_rt.collection_lock(p_name);
begin
   delete from rpx.collection_members where session_id = rpx_rt.collection_session() and collection_name = l_name;
end;
$$;

-- removing a collection that does not exist is not an error (the wanted state is reached)
create or replace function rpx_rt.collection_delete(p_name text)
returns void
language sql
security definer set search_path = pg_catalog, rpx, pg_temp
as $$
   delete from rpx.collections where session_id = rpx_rt.collection_session() and collection_name = rpx_rt.collection_name(p_name)
$$;

create or replace function rpx_rt.collection_add(p_name text, p_data jsonb)
returns int
language plpgsql
security definer set search_path = pg_catalog, rpx, pg_temp
as $$
declare
   l_session uuid := rpx_rt.collection_session();
   l_name    text := rpx_rt.collection_lock(p_name);
   l_seq     int;
   l_count   int;
begin
   if p_data is null or jsonb_typeof(p_data) <> 'object' then
      raise exception 'Anggota collection % harus berupa objek jsonb, mis. jsonb_build_object(''nama'', ...).', l_name;
   end if;
   if octet_length(p_data::text) > 65536 then
      raise exception 'Anggota collection % terlalu besar (lebih dari 64 KB).', l_name;
   end if;
   select count(*), coalesce(max(seq_id), 0) + 1 into l_count, l_seq
     from rpx.collection_members where session_id = l_session and collection_name = l_name;
   if l_count >= 10000 then
      raise exception 'Collection % sudah berisi 10.000 anggota.', l_name;
   end if;
   insert into rpx.collection_members (session_id, collection_name, seq_id, data) values (l_session, l_name, l_seq, p_data);
   return l_seq;
end;
$$;

-- APEX style: positional text values become c001, c002, ... (at most 50)
create or replace function rpx_rt.collection_add_member(p_name text, variadic p_values text[])
returns int
language plpgsql
security definer set search_path = pg_catalog, rpx, pg_temp
as $$
declare
   l_data jsonb := '{}';
begin
   if coalesce(cardinality(p_values), 0) > 50 then
      raise exception 'collection_add_member menerima paling banyak 50 nilai (c001..c050).';
   end if;
   for i in 1 .. coalesce(cardinality(p_values), 0) loop
      l_data := l_data || jsonb_build_object('c' || lpad(i::text, 3, '0'), p_values[i]);
   end loop;
   return rpx_rt.collection_add(p_name, l_data);
end;
$$;

create or replace function rpx_rt.collection_get(p_name text, p_seq int)
returns jsonb
language sql stable
security definer set search_path = pg_catalog, rpx, pg_temp
as $$
   select data from rpx.collection_members
    where session_id = rpx_rt.collection_session() and collection_name = rpx_rt.collection_name(p_name) and seq_id = p_seq
$$;

create or replace function rpx_rt.collection_update(p_name text, p_seq int, p_data jsonb)
returns void
language plpgsql
security definer set search_path = pg_catalog, rpx, pg_temp
as $$
declare
   l_name text := rpx_rt.collection_lock(p_name);
begin
   if p_data is null or jsonb_typeof(p_data) <> 'object' then
      raise exception 'Anggota collection % harus berupa objek jsonb.', l_name;
   end if;
   if octet_length(p_data::text) > 65536 then
      raise exception 'Anggota collection % terlalu besar (lebih dari 64 KB).', l_name;
   end if;
   update rpx.collection_members set data = p_data, updated_at = now()
    where session_id = rpx_rt.collection_session() and collection_name = l_name and seq_id = p_seq;
   if not found then
      raise exception 'Collection % tidak punya anggota nomor %.', l_name, p_seq;
   end if;
end;
$$;

-- change one attribute of a member (padanan UPDATE_MEMBER_ATTRIBUTE); null removes the attribute
create or replace function rpx_rt.collection_set(p_name text, p_seq int, p_key text, p_value text)
returns void
language plpgsql
security definer set search_path = pg_catalog, rpx, pg_temp
as $$
declare
   l_name text := rpx_rt.collection_lock(p_name);
begin
   if coalesce(btrim(p_key), '') = '' then
      raise exception 'Nama atribut anggota collection % kosong.', l_name;
   end if;
   update rpx.collection_members
      set data = case when p_value is null then data - p_key else data || jsonb_build_object(p_key, p_value) end
        , updated_at = now()
    where session_id = rpx_rt.collection_session() and collection_name = l_name and seq_id = p_seq;
   if not found then
      raise exception 'Collection % tidak punya anggota nomor %.', l_name, p_seq;
   end if;
end;
$$;

create or replace function rpx_rt.collection_delete_member(p_name text, p_seq int)
returns void
language plpgsql
security definer set search_path = pg_catalog, rpx, pg_temp
as $$
declare
   l_name text := rpx_rt.collection_lock(p_name);
begin
   delete from rpx.collection_members
    where session_id = rpx_rt.collection_session() and collection_name = l_name and seq_id = p_seq;
end;
$$;

-- 0 when the collection does not exist
create or replace function rpx_rt.collection_count(p_name text)
returns int
language sql stable
security definer set search_path = pg_catalog, rpx, pg_temp
as $$
   select count(*)::int from rpx.collection_members
    where session_id = rpx_rt.collection_session() and collection_name = rpx_rt.collection_name(p_name)
$$;

-- padanan CREATE_COLLECTION_FROM_QUERY (dibuat dari kosong): runs as the workspace role, one member per row with the
-- column names as keys; returns the number of members
create or replace function rpx_rt.collection_create_from_query(p_name text, p_query text)
returns int
language plpgsql
security invoker
as $$
declare
   l_row jsonb;
   l_n   int := 0;
begin
   perform rpx_rt.collection_create_or_truncate(p_name);
   for l_row in execute format('select to_jsonb(rpx_q) from (%s) rpx_q', regexp_replace(p_query, ';\s*$', '')) loop
      perform rpx_rt.collection_add(p_name, l_row);
      l_n := l_n + 1;
   end loop;
   return l_n;
end;
$$;

-- reading: the members of the current session's collections (padanan APEX_COLLECTIONS), with c001..c050 for members
-- added with collection_add_member
do $$
declare
   l_cols text;
begin
   select string_agg(format('m.data ->> %L as %I', c, c), ', ' order by c) into l_cols
     from (select 'c' || lpad(g::text, 3, '0') as c from generate_series(1, 50) g) s;
   execute format($v$
      create or replace view rpx_rt.collections as
      select m.collection_name, m.seq_id, m.data, %s, m.updated_at
        from rpx.collection_members m
       where m.session_id = nullif(current_setting('rpx.session', true), '')::uuid
   $v$, l_cols);
end $$;

revoke all on rpx_rt.collections from public;
grant select on rpx_rt.collections to rpx_engine, rpx_user_code;
revoke all on function rpx_rt.collection_session(), rpx_rt.collection_lock(text) from public;
grant execute on function rpx_rt.collection_session(), rpx_rt.collection_lock(text) to rpx_engine, rpx_user_code;
grant execute on function rpx_rt.collection_name(text), rpx_rt.collection_exists(text), rpx_rt.collection_create(text)
                        , rpx_rt.collection_create_or_truncate(text), rpx_rt.collection_truncate(text)
                        , rpx_rt.collection_delete(text), rpx_rt.collection_add(text, jsonb)
                        , rpx_rt.collection_add_member(text, text[]), rpx_rt.collection_get(text, int)
                        , rpx_rt.collection_update(text, int, jsonb), rpx_rt.collection_set(text, int, text, text)
                        , rpx_rt.collection_delete_member(text, int), rpx_rt.collection_count(text)
                        , rpx_rt.collection_create_from_query(text, text)
   to rpx_engine, rpx_user_code;
revoke execute on function rpx_rt.collection_name(text), rpx_rt.collection_exists(text), rpx_rt.collection_create(text)
                         , rpx_rt.collection_create_or_truncate(text), rpx_rt.collection_truncate(text)
                         , rpx_rt.collection_delete(text), rpx_rt.collection_add(text, jsonb)
                         , rpx_rt.collection_add_member(text, text[]), rpx_rt.collection_get(text, int)
                         , rpx_rt.collection_update(text, int, jsonb), rpx_rt.collection_set(text, int, text, text)
                         , rpx_rt.collection_delete_member(text, int), rpx_rt.collection_count(text)
                         , rpx_rt.collection_create_from_query(text, text)
   from public;

-- Paket B: terjemahan ID/EN (padanan APEX Translations + Text Messages).
-- spec `languages:`, `translations:`, `text_messages:` → rpx.applications.i18n:
--   { primary: 'id', available: ['id','en'], translations: { en: { teks: terjemahan } }, messages: { NAMA: { id, en } } }
-- The engine translates the developer's texts when it loads the application for a language. Developer code reads the
-- current language with rpx_rt.lang() (or :APP_LANG) and a text message with rpx_rt.msg('NAMA', nilai...).
alter table rpx.applications add column if not exists i18n jsonb not null default '{}';

create or replace function rpx_rt.lang()
returns text
language sql stable
as $$ select rpx_rt.ctx_items() ->> 'APP_LANG' $$;

-- the text of a message in the current language (else the primary language, else the name), %0..%9 replaced by the
-- values given; like APEX_LANG.MESSAGE
create or replace function rpx_rt.msg(p_name text, variadic p_args text[] default '{}')
returns text
language plpgsql stable
security definer set search_path = pg_catalog, rpx, pg_temp
as $$
declare
   l_session uuid := nullif(current_setting('rpx.session', true), '')::uuid;
   l_i18n    jsonb;
   l_name    text := upper(btrim(coalesce(p_name, '')));
   l_text    text;
   i         int;
begin
   select a.i18n into l_i18n from rpx.sessions s join rpx.applications a on a.id = s.app_id where s.id = l_session;
   l_text := coalesce(l_i18n -> 'messages' -> l_name ->> rpx_rt.lang()
                    , l_i18n -> 'messages' -> l_name ->> (l_i18n ->> 'primary')
                    , l_name);
   for i in reverse coalesce(array_length(p_args, 1), 0) .. 1 loop   -- %10 before %1
      l_text := replace(l_text, '%' || (i - 1), coalesce(p_args[i], ''));
   end loop;
   return l_text;
end;
$$;

revoke all on function rpx_rt.lang(), rpx_rt.msg(text, text[]) from public;
grant execute on function rpx_rt.lang(), rpx_rt.msg(text, text[]) to rpx_engine, rpx_user_code;

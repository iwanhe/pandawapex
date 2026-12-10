-- Region selector (tab / navigasi antar-region) dan dynamic content (A1 sesi 2).
alter table rpx.regions drop constraint regions_type_chk;
alter table rpx.regions add constraint regions_type_chk
   check (region_type in ('static','classic_report','interactive_report','interactive_grid'
                         ,'form','cards','chart','faceted_search','plsql_dynamic','breadcrumb','list','content_row'
                         ,'region_selector','dynamic_content'));

-- Escape teks untuk HTML, dipakai di kode dynamic content: rpx_rt.esc(nama) || '</li>'
create or replace function rpx_rt.esc(p_text text)
returns text
language sql immutable
as $$
   select replace(replace(replace(replace(replace(coalesce(p_text, ''), '&', '&amp;'), '<', '&lt;'), '>', '&gt;')
                 , '"', '&quot;'), '''', '&#39;')
$$;
grant execute on function rpx_rt.esc(text) to rpx_engine, rpx_user_code;

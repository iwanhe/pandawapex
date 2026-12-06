-- Region content_row (A1 sesi 1). cards dan list sudah dikenal sejak 0001.
alter table rpx.regions drop constraint regions_type_chk;
alter table rpx.regions add constraint regions_type_chk
   check (region_type in ('static','classic_report','interactive_report','interactive_grid'
                         ,'form','cards','chart','faceted_search','plsql_dynamic','breadcrumb','list','content_row'));

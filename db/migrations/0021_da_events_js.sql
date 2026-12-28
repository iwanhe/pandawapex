-- Dynamic actions: more events (item gets / loses focus, after a region refresh; dialog closed and custom were already
-- allowed), two more actions (trigger a custom event, call a function of the application's JavaScript file), and the
-- application's JavaScript file itself (spec `javascript:`, served from the engine's own origin so CSP stays strict).
alter table rpx.dynamic_actions drop constraint dynamic_actions_event_chk;
alter table rpx.dynamic_actions add constraint dynamic_actions_event_chk check (event in (
   'change', 'click', 'page_load', 'dialog_closed', 'key_release', 'custom', 'get_focus', 'lose_focus', 'after_refresh'));

alter table rpx.da_actions drop constraint da_actions_type_chk;
alter table rpx.da_actions add constraint da_actions_type_chk check (action_type in (
   'set_value', 'show', 'hide', 'enable', 'disable', 'refresh', 'submit_page', 'execute_server_code', 'execute_js',
   'confirm', 'clear', 'close_dialog', 'focus', 'alert', 'trigger_event', 'execute_javascript'));

alter table rpx.applications add column if not exists javascript text;
alter table rpx.applications drop constraint if exists applications_javascript_len;
alter table rpx.applications add constraint applications_javascript_len check (length(javascript) <= 262144);

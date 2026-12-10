-- Interactive Grid (A2): how a grid column is edited. null = not editable (report columns, primary keys).
-- {"type": "text|textarea|number|date|datetime|select|switch|display_only", "lov": {...} | {"name": "LOV"},
--  "required": bool, "max_length": int}
alter table rpx.region_columns add column if not exists edit jsonb;

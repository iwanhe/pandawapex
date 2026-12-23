-- Paket B: theme per aplikasi (padanan APEX Theme Roller / theme style).
-- spec `theme:` → rpx.applications.theme: { accent, accent_dark, mode, density, radius, navigation, logo: { image, alt } }
-- The engine writes the application's stylesheet from it (GET /r/<ws>/<app>/theme.css); the design tokens change, the
-- components do not.
alter table rpx.applications add column if not exists theme jsonb not null default '{}';

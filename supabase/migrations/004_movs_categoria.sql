-- 2+2 · categoría opcional de cada movimiento (por ahora se usa en los retiros: viaje, casa, auto…).
-- Pegalo en Supabase → SQL Editor → Run. Se puede ejecutar más de una vez.
alter table public.movs add column if not exists categoria text;

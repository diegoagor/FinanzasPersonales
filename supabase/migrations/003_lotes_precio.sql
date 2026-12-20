-- 2+2 · precio de compra opcional por acción (en la moneda de la acción), para las señales de venta.
-- Pegalo en Supabase → SQL Editor → Run. Se puede ejecutar más de una vez.
alter table public.lotes add column if not exists precio numeric check (precio is null or precio > 0);

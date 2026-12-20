-- 2+2 · vincula la salida de liquidez ("pase a inversiones") con la compra de acciones que la generó.
-- Si se borra la compra, se borra también su salida de liquidez.
-- Pegalo en Supabase → SQL Editor → Run. Se puede ejecutar más de una vez.
alter table public.movs add column if not exists lote_id uuid references public.lotes(id) on delete cascade;
create index if not exists movs_lote_idx on public.movs(lote_id);

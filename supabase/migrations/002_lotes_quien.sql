-- Quién hizo cada compra de acciones (para el avance de metas por persona).
-- Pegar en Supabase > SQL Editor > Run. Se puede correr más de una vez.
alter table public.lotes add column if not exists quien text not null default 'j';

-- Ahorro en pareja — esquema de base de datos para Supabase
-- Pegar entero en Supabase > SQL Editor > New query > Run.


-- Hogares: un grupo de personas que ahorran juntas
create table if not exists public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null default 'Nuestro ahorro',
  invite_code text not null unique default upper(substr(md5(random()::text || clock_timestamp()::text), 1, 8)),
  config jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- Miembros de cada hogar (usuarios con cuenta)
create table if not exists public.members (
  household_id uuid not null references public.households(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (household_id, user_id)
);

-- Movimientos: aportes, retiros y pases a inversiones
create table if not exists public.movs (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  mes text not null check (mes ~ '^\d{4}-\d{2}$'),
  tipo text not null check (tipo in ('aporte', 'retiro', 'invertir')),
  quien text not null default 'j',
  monto numeric not null check (monto > 0),
  nota text not null default '',
  categoria text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
alter table public.movs add column if not exists categoria text;
-- (lote_id se agrega después de crear lotes, más abajo)

-- Compras de acciones
create table if not exists public.lotes (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  ticker text not null,
  cant numeric not null check (cant > 0),
  mes text not null check (mes ~ '^\d{4}-\d{2}$'),
  quien text not null default 'j',
  precio numeric check (precio is null or precio > 0),
  created_at timestamptz not null default now()
);
alter table public.lotes add column if not exists precio numeric check (precio is null or precio > 0);
alter table public.movs add column if not exists lote_id uuid references public.lotes(id) on delete cascade;
create index if not exists movs_lote_idx on public.movs(lote_id);

-- Cotizaciones por ticker y mes (cierre de mes; el mes actual = último precio)
create table if not exists public.cotiz (
  household_id uuid not null references public.households(id) on delete cascade,
  ticker text not null,
  mes text not null check (mes ~ '^\d{4}-\d{2}$'),
  precio numeric not null check (precio > 0),
  mon text not null,
  fx numeric,
  fecha date,
  fuente text not null default '',
  manual boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (household_id, ticker, mes)
);

create index if not exists movs_household_idx on public.movs(household_id);
create index if not exists lotes_household_idx on public.lotes(household_id);

-- ¿El usuario actual pertenece al hogar?
create or replace function public.is_member(hid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members where household_id = hid and user_id = auth.uid());
$$;

alter table public.households enable row level security;
alter table public.members enable row level security;
alter table public.movs enable row level security;
alter table public.lotes enable row level security;
alter table public.cotiz enable row level security;

drop policy if exists "hogar: leer" on public.households;
drop policy if exists "hogar: editar" on public.households;
create policy "hogar: leer" on public.households for select using (public.is_member(id));
create policy "hogar: editar" on public.households for update using (public.is_member(id)) with check (public.is_member(id));

drop policy if exists "miembros: leer" on public.members;
drop policy if exists "miembros: salir" on public.members;
create policy "miembros: leer" on public.members for select using (public.is_member(household_id));
create policy "miembros: salir" on public.members for delete using (user_id = auth.uid());

do $$
declare t text;
begin
  foreach t in array array['movs', 'lotes', 'cotiz'] loop
    execute format('drop policy if exists "%1$s: todo" on public.%1$I', t);
    execute format('create policy "%1$s: todo" on public.%1$I for all using (public.is_member(household_id)) with check (public.is_member(household_id))', t);
  end loop;
end $$;

-- Crear un hogar y entrar como miembro
create or replace function public.create_household(p_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare hid uuid;
begin
  if auth.uid() is null then raise exception 'Sin sesión'; end if;
  insert into public.households(name) values (coalesce(nullif(trim(p_name), ''), 'Nuestro ahorro')) returning id into hid;
  insert into public.members(household_id, user_id) values (hid, auth.uid());
  return hid;
end $$;

-- Unirse a un hogar con su código de invitación
create or replace function public.join_household(p_code text)
returns uuid language plpgsql security definer set search_path = public as $$
declare hid uuid;
begin
  if auth.uid() is null then raise exception 'Sin sesión'; end if;
  select id into hid from public.households where invite_code = upper(trim(p_code));
  if hid is null then raise exception 'Código inválido'; end if;
  insert into public.members(household_id, user_id) values (hid, auth.uid()) on conflict do nothing;
  return hid;
end $$;

-- Cambiar el código de invitación (por si se compartió de más)
create or replace function public.rotate_invite(p_household uuid)
returns text language plpgsql security definer set search_path = public as $$
declare c text;
begin
  if not public.is_member(p_household) then raise exception 'No autorizado'; end if;
  c := upper(substr(md5(random()::text || clock_timestamp()::text), 1, 8));
  update public.households set invite_code = c where id = p_household;
  return c;
end $$;

revoke all on function public.create_household(text) from public, anon;
revoke all on function public.join_household(text) from public, anon;
revoke all on function public.rotate_invite(uuid) from public, anon;
grant execute on function public.create_household(text) to authenticated;
grant execute on function public.join_household(text) to authenticated;
grant execute on function public.rotate_invite(uuid) to authenticated;

-- Permisos de la API: solo usuarios con sesión, y siempre filtrados por las reglas de arriba
grant usage on schema public to authenticated;
revoke all on public.households, public.members, public.movs, public.lotes, public.cotiz from anon;
grant select, update on public.households to authenticated;
grant select, delete on public.members to authenticated;
grant select, insert, update, delete on public.movs, public.lotes, public.cotiz to authenticated;
grant execute on function public.is_member(uuid) to authenticated;

-- Sincronización en vivo entre los teléfonos del hogar
do $$
declare t text;
begin
  foreach t in array array['households', 'movs', 'lotes', 'cotiz'] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null;
    end;
  end loop;
end $$;

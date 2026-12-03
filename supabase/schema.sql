-- Copy-Paste Producción: tablas y archivos en Supabase.
-- Pegar entero en Supabase → SQL Editor → New query → Run. Se puede correr más de una vez.
--
-- Permisos: cualquier usuario con sesión iniciada lee y escribe todo (los datos son del local,
-- compartidos entre las cuentas). Por eso hay que DESACTIVAR el registro libre de usuarios:
-- Authentication → Sign In / Providers → "Allow new users to sign up" apagado.
-- Las cuentas se crean a mano en Authentication → Users → Add user.

-- ---------- Plantillas ----------
create table if not exists public.plantillas (
  id text primary key,
  data jsonb not null,
  updated_at bigint not null
);
alter table public.plantillas enable row level security;
drop policy if exists "equipo" on public.plantillas;
create policy "equipo" on public.plantillas for all to authenticated using (true) with check (true);

-- ---------- Diseños (ficha + miniatura; el marco PNG va en Storage) ----------
create table if not exists public.disenos (
  id text primary key,
  product_id text not null,
  name text not null,
  w real not null,
  h real not null,
  ventana jsonb not null,
  thumb text not null,
  created_at bigint not null,
  updated_at bigint not null
);
alter table public.disenos enable row level security;
drop policy if exists "equipo" on public.disenos;
create policy "equipo" on public.disenos for all to authenticated using (true) with check (true);

-- Acceso de la app a las tablas (solo con sesión iniciada; los anónimos no ven nada).
grant select, insert, update, delete on public.plantillas, public.disenos to authenticated;
revoke all on public.plantillas, public.disenos from anon;

-- ---------- Archivos: marcos de los diseños (privado) ----------
insert into storage.buckets (id, name, public)
values ('disenos', 'disenos', false)
on conflict (id) do nothing;

drop policy if exists "disenos leer" on storage.objects;
drop policy if exists "disenos subir" on storage.objects;
drop policy if exists "disenos cambiar" on storage.objects;
drop policy if exists "disenos borrar" on storage.objects;
create policy "disenos leer" on storage.objects for select to authenticated using (bucket_id = 'disenos');
create policy "disenos subir" on storage.objects for insert to authenticated with check (bucket_id = 'disenos');
create policy "disenos cambiar" on storage.objects for update to authenticated using (bucket_id = 'disenos') with check (bucket_id = 'disenos');
create policy "disenos borrar" on storage.objects for delete to authenticated using (bucket_id = 'disenos');

-- Football Radar — schema Supabase (rodar no SQL Editor do projeto novo)
-- Tabelas por usuário com RLS: cada pessoa só lê/escreve os próprios dados.

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text check (char_length(display_name) <= 80),
  theme text not null default 'dark' check (theme in ('dark', 'light')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.favorites (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('team', 'league')),
  external_id text not null check (char_length(external_id) between 1 and 64),
  name text not null check (char_length(name) between 1 and 120),
  created_at timestamptz not null default now(),
  unique (user_id, kind, external_id)
);

create table if not exists public.history (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('busca', 'jogo')),
  label text not null check (char_length(label) between 1 and 200),
  created_at timestamptz not null default now()
);

create index if not exists favorites_user_id_idx on public.favorites (user_id);
create index if not exists history_user_created_idx on public.history (user_id, created_at desc);

alter table public.profiles enable row level security;
alter table public.favorites enable row level security;
alter table public.history enable row level security;

-- profiles: dono = id
drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own on public.profiles
  for select using (auth.uid() = id);
drop policy if exists profiles_insert_own on public.profiles;
create policy profiles_insert_own on public.profiles
  for insert with check (auth.uid() = id);
drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles
  for update using (auth.uid() = id) with check (auth.uid() = id);
drop policy if exists profiles_delete_own on public.profiles;
create policy profiles_delete_own on public.profiles
  for delete using (auth.uid() = id);

-- favorites: dono = user_id
drop policy if exists favorites_select_own on public.favorites;
create policy favorites_select_own on public.favorites
  for select using (auth.uid() = user_id);
drop policy if exists favorites_insert_own on public.favorites;
create policy favorites_insert_own on public.favorites
  for insert with check (auth.uid() = user_id);
drop policy if exists favorites_update_own on public.favorites;
create policy favorites_update_own on public.favorites
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists favorites_delete_own on public.favorites;
create policy favorites_delete_own on public.favorites
  for delete using (auth.uid() = user_id);

-- history: dono = user_id
drop policy if exists history_select_own on public.history;
create policy history_select_own on public.history
  for select using (auth.uid() = user_id);
drop policy if exists history_insert_own on public.history;
create policy history_insert_own on public.history
  for insert with check (auth.uid() = user_id);
drop policy if exists history_update_own on public.history;
create policy history_update_own on public.history
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists history_delete_own on public.history;
create policy history_delete_own on public.history
  for delete using (auth.uid() = user_id);

-- Cria o perfil automaticamente quando um usuário se cadastra.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, left(coalesce(new.raw_user_meta_data ->> 'display_name', ''), 80))
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

revoke execute on function public.handle_new_user() from public, anon, authenticated;

create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end;
$$;
drop trigger if exists profiles_touch_updated_at on public.profiles;
create trigger profiles_touch_updated_at
  before update on public.profiles
  for each row execute function public.touch_updated_at();

-- Pocket: run this once in your Supabase project (SQL Editor › New query › paste › Run).
-- It creates the tables, the private audio folder, and the rules that let each person see only their own things.

create table if not exists public.topics (
  id text primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.notes (
  id text primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  created_at timestamptz not null,
  duration_ms integer not null,
  mime text not null,
  size integer not null,
  topic_id text references public.topics on delete set null,
  audio_path text not null,
  recovered boolean not null default false,
  transcript text,
  title text,
  updated_at timestamptz not null default now()
);
create index if not exists notes_user_created on public.notes (user_id, created_at);

-- Row-level security: without these rules nobody can read or write anything; with them, only your own rows.
alter table public.topics enable row level security;
alter table public.notes enable row level security;
drop policy if exists "own topics" on public.topics;
create policy "own topics" on public.topics for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "own notes" on public.notes;
create policy "own notes" on public.notes for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- A private folder for recordings. Each person's files live under a folder named after their account id.
insert into storage.buckets (id, name, public) values ('audio', 'audio', false) on conflict (id) do nothing;
drop policy if exists "own audio read" on storage.objects;
drop policy if exists "own audio add" on storage.objects;
drop policy if exists "own audio change" on storage.objects;
drop policy if exists "own audio delete" on storage.objects;
create policy "own audio read" on storage.objects for select to authenticated using (bucket_id = 'audio' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "own audio add" on storage.objects for insert to authenticated with check (bucket_id = 'audio' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "own audio change" on storage.objects for update to authenticated using (bucket_id = 'audio' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "own audio delete" on storage.objects for delete to authenticated using (bucket_id = 'audio' and (storage.foldername(name))[1] = auth.uid()::text);

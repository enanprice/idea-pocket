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

-- Step 3: daily limits for transcription and AI, so a bug or a stolen sign-in can't run up a bill.
-- Only the server function can change these counts (it uses the service key); you can read your own.
create table if not exists public.usage (
  user_id uuid not null references auth.users on delete cascade,
  day date not null,
  kind text not null,
  count integer not null default 0,
  primary key (user_id, day, kind)
);
alter table public.usage enable row level security;
drop policy if exists "read own usage" on public.usage;
create policy "read own usage" on public.usage for select to authenticated using (auth.uid() = user_id);

-- Count one use for today (UTC). Returns false, and counts nothing, if the limit is already reached.
create or replace function public.take_quota(p_user uuid, p_kind text, p_limit int) returns boolean
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  insert into public.usage as u (user_id, day, kind, count) values (p_user, (now() at time zone 'utc')::date, p_kind, 1)
  on conflict (user_id, day, kind) do update set count = u.count + 1 where u.count < p_limit
  returning u.count into n;
  return n is not null and n <= p_limit;
end $$;

-- Give one back when the AI service failed, so outages don't eat the day's allowance.
create or replace function public.refund_quota(p_user uuid, p_kind text) returns void
language sql security definer set search_path = public as $$
  update public.usage set count = greatest(count - 1, 0) where user_id = p_user and day = (now() at time zone 'utc')::date and kind = p_kind;
$$;

revoke all on function public.take_quota(uuid, text, int) from public, anon, authenticated;
revoke all on function public.refund_quota(uuid, text) from public, anon, authenticated;
grant execute on function public.take_quota(uuid, text, int) to service_role;
grant execute on function public.refund_quota(uuid, text) to service_role;

-- Step 5: decisions (do / park / kill), the first step for a "do", and voice replies.
-- Until this has been run, Pocket keeps these on the phone and Settings says so; nothing breaks.
alter table public.notes add column if not exists decision text check (decision in ('do', 'park', 'kill'));
alter table public.notes add column if not exists decided_at timestamptz;
alter table public.notes add column if not exists park_until timestamptz;
alter table public.notes add column if not exists next_step text;
alter table public.notes add column if not exists done_at timestamptz;
alter table public.notes add column if not exists reply_to text; -- the idea a voice reply belongs to (no foreign key: a reply can arrive first)
create index if not exists notes_reply_to on public.notes (reply_to) where reply_to is not null;

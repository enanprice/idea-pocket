-- Twiceover: run this once in your Supabase project (SQL Editor › New query › paste › Run).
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
-- Backup space: 100 MB of recordings per person (roughly 10 hours), so a few people can't fill the free plan's 1 GB.
-- One recording can't be over 8 MB (3 minutes is 1 to 3 MB). A full person's new ideas wait on their phone, nothing is lost.
update storage.buckets set file_size_limit = 8000000 where id = 'audio';
-- Only ever your own total: it has no say over whose folder it adds up.
create or replace function public.audio_used() returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce(sum((metadata->>'size')::bigint), 0) from storage.objects
  where bucket_id = 'audio' and (storage.foldername(name))[1] = auth.uid()::text;
$$;
revoke all on function public.audio_used() from public, anon;
grant execute on function public.audio_used() to authenticated;
create policy "own audio add" on storage.objects for insert to authenticated with check (bucket_id = 'audio' and (storage.foldername(name))[1] = auth.uid()::text and public.audio_used() < 100000000);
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
-- Until this has been run, Twiceover keeps these on the phone and Settings says so; nothing breaks.
alter table public.notes add column if not exists decision text check (decision in ('do', 'park', 'kill'));
alter table public.notes add column if not exists decided_at timestamptz;
alter table public.notes add column if not exists park_until timestamptz;
alter table public.notes add column if not exists next_step text;
alter table public.notes add column if not exists done_at timestamptz;
alter table public.notes add column if not exists reply_to text; -- the idea a voice reply belongs to (no foreign key: a reply can arrive first)
create index if not exists notes_reply_to on public.notes (reply_to) where reply_to is not null;

-- How important an idea is: 0 normal, 1 big, 2 huge (the size of its moon). Until this is run it stays on the phone.
alter table public.notes add column if not exists importance smallint check (importance between 0 and 2);

-- The redesign: subtopics (a topic can sit under one other topic) and topic colours.
alter table public.topics add column if not exists parent_id text references public.topics on delete set null;
alter table public.topics add column if not exists color text check (color is null or color ~ '^#[0-9a-fA-F]{6}$');

-- Step 7: reminders.
-- Phones you've turned reminders on for. Each row is one phone's "address" for notifications, plus the hour you chose.
create table if not exists public.push_subs (
  endpoint text primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  p256dh text not null,
  auth text not null,
  hour int not null default 9 check (hour between 0 and 23),
  tz text not null default 'UTC',
  last_sent date,
  created_at timestamptz not null default now()
);
alter table public.push_subs enable row level security;
drop policy if exists "own push subs" on public.push_subs;
create policy "own push subs" on public.push_subs for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Private settings only the server function can read: its notification keys (made on first use) and the
-- key the hourly scheduler uses to prove it's the scheduler. No policies = no access for anyone signed in.
create table if not exists public.server_config (key text primary key, value text not null);
alter table public.server_config enable row level security;
revoke all on public.server_config from anon, authenticated;
insert into public.server_config (key, value)
  values ('cron_key', replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''))
  on conflict (key) do nothing;

-- Who may touch which table. Newer Supabase projects don't hand these out automatically, so they're spelled out here.
-- Row-level security (above) still decides WHICH rows: signed-in people only ever reach their own.
-- service_role is the server function's own key; it never leaves Supabase.
grant select, insert, update, delete on public.notes, public.topics, public.push_subs to authenticated, service_role;
grant select on public.usage to authenticated;
grant select, insert, update, delete on public.usage to service_role;
grant select, insert, update on public.server_config to service_role;

-- The hourly run: Supabase's scheduler (pg_cron) calls the server function (through pg_net) at 5 past every hour.
-- If your project refuses to switch these on from here, turn on "pg_cron" and "pg_net" in Database › Extensions
-- (or Integrations › Cron), then run this file again. Everything above still works either way.
do $$ begin
  create extension if not exists pg_cron;
  create extension if not exists pg_net with schema extensions;
exception when others then
  raise warning 'Reminders: could not switch on pg_cron / pg_net (%). Turn them on in Database > Extensions, then run this file again.', sqlerrm;
end $$;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') and exists (select 1 from pg_extension where extname = 'pg_net') then
    -- Calling schedule again with the same name replaces the old job, so re-running this is safe.
    perform cron.schedule('pocket-reminders', '5 * * * *', $job$
      select net.http_post(
        url := 'https://yfzvnyvmgxaoluykbzxl.supabase.co/functions/v1/transcribe',
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-pocket-cron', (select value from public.server_config where key = 'cron_key')),
        body := '{"action":"remind"}'::jsonb,
        timeout_milliseconds := 30000
      );
    $job$);
    -- pg_net keeps a copy of each request for a few hours; signed-in users have no business reading it.
    execute 'revoke all on all tables in schema net from anon, authenticated';
  end if;
end $$;

-- Install tracking: anonymous daily counts of how the app was opened. No user, device or IP is stored, only totals per day.
-- shortcut: anyone with the public key can bump a count, fine for rough numbers; add a rate limit if they ever matter for money.
create table if not exists public.app_opens (
  day date not null default current_date,
  kind text not null check (kind in ('safari', 'home', 'inapp', 'first_safari', 'first_home')),
  n int not null default 0,
  primary key (day, kind)
);
alter table public.app_opens enable row level security;
revoke all on public.app_opens from anon, authenticated;
create or replace function public.count_open(p_kind text) returns void language sql security definer set search_path = '' as $$
  insert into public.app_opens (kind, n) values (p_kind, 1) on conflict (day, kind) do update set n = public.app_opens.n + 1;
$$;
revoke all on function public.count_open(text) from public;
grant execute on function public.count_open(text) to anon, authenticated;
-- To read it: select * from public.app_opens order by day desc;

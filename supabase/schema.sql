-- ORA ASL Platform — Supabase Schema (Postgres + Storage)
-- Compatible with both Local Supabase Docker (`supabase start`) and Supabase Cloud.

-- 1. Rooms (Leader / Teacher creates a room with N ordered ASL topics)
create table if not exists public.rooms (
  id text primary key,
  code text not null unique,
  leader_id text not null,
  leader_name text not null,
  topics jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_rooms_code on public.rooms (code);
create index if not exists idx_rooms_leader_id on public.rooms (leader_id);

-- 2. Sessions (Student recordings, Wasm transcripts, extracted features, AI & Teacher grades)
create table if not exists public.sessions (
  id text primary key,
  room_code text references public.rooms (code) on delete set null,
  user_id text not null,
  user_name text not null,
  user_role text not null default 'participant',
  topic text not null,
  topic_index int not null default 0,
  audio_path text,
  audio_url text,
  duration real not null default 0,
  transcript text not null default '',
  language text not null default 'en',
  words int not null default 0,
  wpm int not null default 0,
  fillers int not null default 0,
  pause_count int not null default 0,
  features jsonb not null default '{}'::jsonb,
  report jsonb not null default '{}'::jsonb,
  ai_evaluation jsonb not null default '{}'::jsonb,
  teacher_grade jsonb,
  teacher_remark text,
  ai_remark text,
  graded_by text,
  graded_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_sessions_room_code on public.sessions (room_code, created_at desc);
create index if not exists idx_sessions_user_id on public.sessions (user_id, created_at desc);
create index if not exists idx_sessions_topic on public.sessions (topic);

-- 3. Teacher Calibrated ML Models (5-pillar Ridge Regression weights per Teacher)
create table if not exists public.teacher_models (
  teacher_id text primary key,
  sample_count int not null default 0,
  mae_total real,
  weights jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- 4. Enable Row Level Security with open classroom prototype policies
alter table public.rooms enable row level security;
alter table public.sessions enable row level security;
alter table public.teacher_models enable row level security;

drop policy if exists "Allow classroom read rooms" on public.rooms;
create policy "Allow classroom read rooms" on public.rooms for select using (true);
drop policy if exists "Allow classroom insert rooms" on public.rooms;
create policy "Allow classroom insert rooms" on public.rooms for insert with check (true);
drop policy if exists "Allow classroom update rooms" on public.rooms;
create policy "Allow classroom update rooms" on public.rooms for update using (true);

drop policy if exists "Allow classroom read sessions" on public.sessions;
create policy "Allow classroom read sessions" on public.sessions for select using (true);
drop policy if exists "Allow classroom insert sessions" on public.sessions;
create policy "Allow classroom insert sessions" on public.sessions for insert with check (true);
drop policy if exists "Allow classroom update sessions" on public.sessions;
create policy "Allow classroom update sessions" on public.sessions for update using (true);
drop policy if exists "Allow classroom delete sessions" on public.sessions;
create policy "Allow classroom delete sessions" on public.sessions for delete using (true);

drop policy if exists "Allow classroom all teacher_models" on public.teacher_models;
create policy "Allow classroom all teacher_models" on public.teacher_models for all using (true) with check (true);

-- 5. Private/Classroom Audio Storage Bucket (`ora-audio`)
insert into storage.buckets (id, name, public)
values ('ora-audio', 'ora-audio', true)
on conflict (id) do nothing;

drop policy if exists "Allow audio read" on storage.objects;
create policy "Allow audio read" on storage.objects
  for select using (bucket_id = 'ora-audio');

drop policy if exists "Allow audio upload" on storage.objects;
create policy "Allow audio upload" on storage.objects
  for insert with check (bucket_id = 'ora-audio');

drop policy if exists "Allow audio update" on storage.objects;
create policy "Allow audio update" on storage.objects
  for update using (bucket_id = 'ora-audio');

drop policy if exists "Allow audio delete" on storage.objects;
create policy "Allow audio delete" on storage.objects
  for delete using (bucket_id = 'ora-audio');

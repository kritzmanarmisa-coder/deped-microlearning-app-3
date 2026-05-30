-- Supabase schema for the DepEd Microlearning AI starter app.
-- Run this once in Supabase Dashboard > SQL Editor.

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique references auth.users(id) on delete cascade,
  role text not null check (role in ('student', 'admin')),
  student_code text unique,
  display_name text not null,
  section text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profile_identity_check check (
    (role = 'student' and student_code is not null)
    or
    (role = 'admin' and auth_user_id is not null)
  )
);

create table if not exists public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid references public.profiles(id) on delete set null,
  learner_code text,
  lesson_id uuid,
  event_type text not null,
  event_value text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists profiles_role_idx on public.profiles(role);
create index if not exists profiles_student_code_idx on public.profiles(student_code);
create index if not exists activity_logs_profile_id_idx on public.activity_logs(profile_id);
create index if not exists activity_logs_event_type_idx on public.activity_logs(event_type);
create index if not exists activity_logs_created_at_idx on public.activity_logs(created_at desc);

alter table public.profiles enable row level security;
alter table public.activity_logs enable row level security;

drop policy if exists "authenticated users can read own profile" on public.profiles;
create policy "authenticated users can read own profile"
on public.profiles
for select
to authenticated
using (auth_user_id = auth.uid());

drop policy if exists "authenticated users can insert own activity logs" on public.activity_logs;
create policy "authenticated users can insert own activity logs"
on public.activity_logs
for insert
to authenticated
with check (
  profile_id in (
    select id from public.profiles where auth_user_id = auth.uid()
  )
);

-- Students in this first classroom pilot use learner-code login.
-- The app calls this RPC with the publishable key, so we keep direct table access closed
-- and allow this controlled function to create/update the student profile and login log.
create or replace function public.student_login(
  p_student_code text,
  p_display_name text,
  p_section text
)
returns table (
  profile_id uuid,
  student_code text,
  display_name text,
  section text,
  logged_in_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_profile_id uuid;
  v_student_code text := upper(trim(p_student_code));
  v_display_name text := trim(p_display_name);
  v_section text := trim(p_section);
  v_now timestamptz := now();
begin
  if length(v_student_code) < 3 then
    raise exception 'Learner code must have at least 3 characters.';
  end if;

  if length(v_display_name) < 2 then
    raise exception 'Display name is required.';
  end if;

  if length(v_section) < 2 then
    raise exception 'Section is required.';
  end if;

  insert into public.profiles (
    role,
    student_code,
    display_name,
    section,
    updated_at
  )
  values (
    'student',
    v_student_code,
    v_display_name,
    v_section,
    v_now
  )
  on conflict (student_code)
  do update set
    display_name = excluded.display_name,
    section = excluded.section,
    updated_at = v_now
  returning id into v_profile_id;

  insert into public.activity_logs (
    profile_id,
    learner_code,
    event_type,
    event_value,
    metadata
  )
  values (
    v_profile_id,
    v_student_code,
    'student_login',
    v_section,
    jsonb_build_object('source', 'expo_app')
  );

  return query
  select
    v_profile_id,
    v_student_code,
    v_display_name,
    v_section,
    v_now;
end;
$$;

grant usage on schema public to anon, authenticated;
grant execute on function public.student_login(text, text, text) to anon, authenticated;

-- After creating your admin user in Supabase Authentication, run this example.
-- Replace YOUR_ADMIN_EMAIL and YOUR_ADMIN_NAME first.
--
-- insert into public.profiles (auth_user_id, role, display_name)
-- select id, 'admin', 'YOUR_ADMIN_NAME'
-- from auth.users
-- where email = 'YOUR_ADMIN_EMAIL'
-- on conflict (auth_user_id)
-- do update set
--   role = 'admin',
--   display_name = excluded.display_name,
--   updated_at = now();

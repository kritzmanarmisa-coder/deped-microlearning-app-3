-- Buluhaton AI Supabase schema
-- Run this in Supabase Dashboard > SQL Editor.
-- Prototype mode requested by user: RLS is disabled on app tables for easier testing.
-- Re-enable RLS and add stricter policies before production/student-wide rollout.

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique references auth.users(id) on delete cascade,
  email text unique,
  role text not null default 'student' check (role in ('student', 'admin')),
  student_code text unique,
  display_name text not null,
  section text,
  school text,
  role_title text,
  department text,
  profile_image_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles drop constraint if exists profile_identity_check;
alter table public.profiles add column if not exists email text;
alter table public.profiles add column if not exists school text;
alter table public.profiles add column if not exists role_title text;
alter table public.profiles add column if not exists department text;
alter table public.profiles add column if not exists profile_image_url text;

create table if not exists public.admin_settings (
  id uuid primary key default gen_random_uuid(),
  owner_profile_id uuid not null unique references public.profiles(id) on delete cascade,
  school_year_beginning integer not null,
  school_year_ending integer not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.subjects (
  id uuid primary key default gen_random_uuid(),
  owner_profile_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(owner_profile_id, name)
);

create table if not exists public.interventions (
  id uuid primary key default gen_random_uuid(),
  owner_profile_id uuid not null references public.profiles(id) on delete cascade,
  subject_id uuid references public.subjects(id) on delete cascade,
  subject_name text not null,
  topic text not null,
  competency text not null,
  description text not null,
  video_source_type text not null check (video_source_type in ('file', 'link')),
  video_uri text not null,
  video_name text,
  video_size_bytes bigint,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.student_records (
  id uuid primary key default gen_random_uuid(),
  owner_profile_id uuid not null references public.profiles(id) on delete cascade,
  profile_id uuid references public.profiles(id) on delete set null,
  student_code text,
  full_name text not null,
  email text,
  section text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.class_records (
  id uuid primary key default gen_random_uuid(),
  owner_profile_id uuid not null references public.profiles(id) on delete cascade,
  school_year_key text not null,
  section text not null,
  intervention_id uuid references public.interventions(id) on delete set null,
  intervention_topic text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.class_students (
  class_id uuid not null references public.class_records(id) on delete cascade,
  student_id uuid not null references public.student_records(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (class_id, student_id)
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


create table if not exists public.student_intervention_progress (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  class_id uuid not null references public.class_records(id) on delete cascade,
  intervention_id uuid not null references public.interventions(id) on delete cascade,
  highest_watched_seconds double precision not null default 0,
  duration_seconds double precision not null default 0,
  progress_percent double precision not null default 0,
  video_completed boolean not null default false,
  video_completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(profile_id, class_id, intervention_id)
);

create table if not exists public.ai_conversation_messages (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  class_id uuid not null references public.class_records(id) on delete cascade,
  intervention_id uuid not null references public.interventions(id) on delete cascade,
  role text not null check (role in ('student', 'assistant')),
  content text not null,
  created_at timestamptz not null default now()
);

create index if not exists profiles_auth_user_id_idx on public.profiles(auth_user_id);
create index if not exists profiles_email_idx on public.profiles(email);
create index if not exists profiles_role_idx on public.profiles(role);
create index if not exists subjects_owner_idx on public.subjects(owner_profile_id);
create index if not exists interventions_owner_idx on public.interventions(owner_profile_id);
create index if not exists class_records_owner_school_year_idx on public.class_records(owner_profile_id, school_year_key);
create index if not exists student_records_owner_idx on public.student_records(owner_profile_id);
create index if not exists student_records_profile_idx on public.student_records(profile_id);
create index if not exists student_records_email_lower_idx on public.student_records(lower(email));
create index if not exists class_students_student_idx on public.class_students(student_id);
create index if not exists class_students_class_idx on public.class_students(class_id);
create index if not exists activity_logs_profile_id_idx on public.activity_logs(profile_id);
create index if not exists activity_logs_event_type_idx on public.activity_logs(event_type);
create index if not exists student_intervention_progress_lookup_idx on public.student_intervention_progress(profile_id, class_id, intervention_id);
create index if not exists ai_conversation_messages_lookup_idx on public.ai_conversation_messages(profile_id, class_id, intervention_id, created_at);

alter table public.profiles disable row level security;
alter table public.admin_settings disable row level security;
alter table public.subjects disable row level security;
alter table public.interventions disable row level security;
alter table public.student_records disable row level security;
alter table public.class_records disable row level security;
alter table public.class_students disable row level security;
alter table public.activity_logs disable row level security;
alter table public.student_intervention_progress disable row level security;
alter table public.ai_conversation_messages disable row level security;

grant usage on schema public to anon, authenticated;
grant all on all tables in schema public to anon, authenticated;
grant all on all sequences in schema public to anon, authenticated;

-- Storage buckets for uploaded intervention videos and profile pictures.
-- Videos may be selected up to 1GB in the app. Supabase project limits still depend on your plan.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('intervention-videos', 'intervention-videos', true, 1073741824, array['video/mp4', 'video/quicktime', 'video/webm', 'video/x-msvideo', 'video/mpeg']),
  ('profile-images', 'profile-images', true, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Prototype-friendly storage policies. Keep these only for testing.
drop policy if exists "public read intervention videos" on storage.objects;
create policy "public read intervention videos"
on storage.objects for select
to public
using (bucket_id in ('intervention-videos', 'profile-images'));

drop policy if exists "authenticated upload app media" on storage.objects;
create policy "authenticated upload app media"
on storage.objects for insert
to authenticated
with check (bucket_id in ('intervention-videos', 'profile-images'));

drop policy if exists "authenticated update app media" on storage.objects;
create policy "authenticated update app media"
on storage.objects for update
to authenticated
using (bucket_id in ('intervention-videos', 'profile-images'))
with check (bucket_id in ('intervention-videos', 'profile-images'));

drop policy if exists "authenticated delete app media" on storage.objects;
create policy "authenticated delete app media"
on storage.objects for delete
to authenticated
using (bucket_id in ('intervention-videos', 'profile-images'));

-- Optional helper to manually promote an existing Google account to admin.
-- Replace the email below, then run after that person has logged in once.
-- update public.profiles
-- set role = 'admin', updated_at = now()
-- where email = 'teacher@gmail.com';

-- Class QR enrollment support.
alter table public.class_records
  add column if not exists join_token text;

alter table public.class_records
  add column if not exists join_enabled boolean not null default true;

update public.class_records
set join_token = encode(gen_random_bytes(18), 'hex')
where join_token is null or btrim(join_token) = '';

alter table public.class_records
  alter column join_token set default encode(gen_random_bytes(18), 'hex');

alter table public.class_records
  alter column join_token set not null;

create unique index if not exists class_records_join_token_unique_idx
  on public.class_records(join_token);

create index if not exists student_records_owner_email_lookup_idx
  on public.student_records(owner_profile_id, lower(email))
  where email is not null and btrim(email) <> '';

notify pgrst, 'reload schema';

-- Buluhaton AI tutor mastery workflow (v2.0)
alter table public.ai_conversation_messages add column if not exists image_url text;
alter table public.ai_conversation_messages add column if not exists message_type text not null default 'text';
alter table public.ai_conversation_messages add column if not exists metadata jsonb not null default '{}'::jsonb;

alter table public.student_intervention_progress add column if not exists mastery_completed boolean not null default false;
alter table public.student_intervention_progress add column if not exists mastery_completed_at timestamptz;
alter table public.student_intervention_progress add column if not exists latest_score integer;
alter table public.student_intervention_progress add column if not exists assessment_attempt_count integer not null default 0;

create table if not exists public.student_tutor_sessions (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  class_id uuid not null references public.class_records(id) on delete cascade,
  intervention_id uuid not null references public.interventions(id) on delete cascade,
  language_preference text check (language_preference in ('english', 'hiligaynon', 'mixed')),
  stage text not null default 'language_selection' check (stage in ('language_selection', 'questions', 'assessment', 'remediation', 'completed')),
  completed boolean not null default false,
  completed_at timestamptz,
  mastery_score integer,
  mastery_summary text,
  skill_gaps jsonb not null default '[]'::jsonb,
  assessment_attempt_count integer not null default 0,
  prompt_version text not null default 'buluhaton-tutor-v2.0',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(profile_id, class_id, intervention_id)
);

create table if not exists public.assessment_attempts (
  id uuid primary key default gen_random_uuid(),
  tutor_session_id uuid not null references public.student_tutor_sessions(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  class_id uuid not null references public.class_records(id) on delete cascade,
  intervention_id uuid not null references public.interventions(id) on delete cascade,
  attempt_number integer not null,
  status text not null default 'in_progress' check (status in ('in_progress', 'completed', 'passed')),
  score integer,
  total_items integer not null default 15,
  percentage numeric(5,2),
  skill_gaps jsonb not null default '[]'::jsonb,
  prompt_version text not null default 'buluhaton-tutor-v2.0',
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(tutor_session_id, attempt_number)
);

create table if not exists public.assessment_items (
  id uuid primary key default gen_random_uuid(),
  attempt_id uuid not null references public.assessment_attempts(id) on delete cascade,
  item_number integer not null,
  question text not null,
  choices jsonb not null,
  correct_answer text not null check (correct_answer in ('A', 'B', 'C', 'D')),
  explanation text not null,
  skill text not null,
  student_answer text check (student_answer in ('A', 'B', 'C', 'D')),
  is_correct boolean,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(attempt_id, item_number)
);

create index if not exists student_tutor_sessions_lookup_idx
  on public.student_tutor_sessions(profile_id, class_id, intervention_id);
create index if not exists student_tutor_sessions_class_idx
  on public.student_tutor_sessions(class_id, completed);
create index if not exists assessment_attempts_session_idx
  on public.assessment_attempts(tutor_session_id, attempt_number);
create index if not exists assessment_attempts_class_profile_idx
  on public.assessment_attempts(class_id, profile_id, completed_at);
create index if not exists assessment_items_attempt_idx
  on public.assessment_items(attempt_id, item_number);

alter table public.student_tutor_sessions disable row level security;
alter table public.assessment_attempts disable row level security;
alter table public.assessment_items disable row level security;
grant all on table public.student_tutor_sessions to anon, authenticated;
grant all on table public.assessment_attempts to anon, authenticated;
grant all on table public.assessment_items to anon, authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('tutor-visuals', 'tutor-visuals', true, 10485760, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "public read tutor visuals" on storage.objects;
create policy "public read tutor visuals"
on storage.objects for select
to public
using (bucket_id = 'tutor-visuals');

notify pgrst, 'reload schema';

-- Data privacy consent and AI-generated teacher performance feedback (v3.0)
create table if not exists public.privacy_consents (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  role text not null check (role in ('admin', 'student')),
  consent_version text not null,
  agreed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique(profile_id, consent_version)
);

create table if not exists public.student_performance_feedback (
  id uuid primary key default gen_random_uuid(),
  attempt_id uuid not null references public.assessment_attempts(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  class_id uuid not null references public.class_records(id) on delete cascade,
  intervention_id uuid not null references public.interventions(id) on delete cascade,
  score integer not null,
  percentage numeric(5,2) not null,
  passed boolean not null default false,
  overall_performance text not null,
  demonstrated_strengths jsonb not null default '[]'::jsonb,
  skills_needing_improvement jsonb not null default '[]'::jsonb,
  common_misconceptions jsonb not null default '[]'::jsonb,
  recommended_enrichment jsonb not null default '[]'::jsonb,
  suggested_teacher_intervention text not null,
  learner_feedback text not null,
  prompt_version text not null default 'buluhaton-tutor-v3.0-feedback',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(attempt_id)
);

create index if not exists privacy_consents_profile_idx
  on public.privacy_consents(profile_id, consent_version);
create index if not exists student_performance_feedback_class_profile_idx
  on public.student_performance_feedback(class_id, profile_id, created_at desc);
create index if not exists student_performance_feedback_attempt_idx
  on public.student_performance_feedback(attempt_id);

alter table public.privacy_consents disable row level security;
alter table public.student_performance_feedback disable row level security;
grant all on table public.privacy_consents to anon, authenticated;
grant all on table public.student_performance_feedback to anon, authenticated;

notify pgrst, 'reload schema';

-- Run once on an existing Buluhaton schema. Safe to run again.
begin;
create schema if not exists buluhaton_private;
revoke all on schema buluhaton_private from public,anon,authenticated;
create table if not exists buluhaton_private.drafts (
 sid uuid references public.student_tutor_sessions on delete cascade,
 n int, lesson uuid not null, revision text, lease uuid, expires timestamptz,
 items jsonb, signature text, primary key(sid,n), unique(lesson,signature)
);
-- Keep the key reservation even after the draft becomes an attempt.
alter table buluhaton_private.drafts add column if not exists key_order text;
create unique index if not exists distinct_quiz_keys on buluhaton_private.drafts(lesson,key_order) where key_order is not null;
create index if not exists drafts_expiry on buluhaton_private.drafts(expires) where items is null;
create index if not exists conversation_lesson_time on public.ai_conversation_messages(profile_id,class_id,intervention_id,created_at);
create index if not exists attempt_open on public.assessment_attempts(tutor_session_id,attempt_number desc) where status='in_progress';
-- Only Edge code with the server credential can store the answer key.
create or replace function public.class_plan(sid_in uuid, num int)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare s student_tutor_sessions; d buluhaton_private.drafts; i interventions; rev text; token uuid; past jsonb;
begin
 select t.* into strict s from student_tutor_sessions t join profiles p on p.id=t.profile_id
 where t.id=sid_in and p.auth_user_id=auth.uid() for update of t;
 if s.completed or s.stage='assessment' or s.language_preference is null or num<>s.assessment_attempt_count+1
 or not exists(select from student_intervention_progress where profile_id=s.profile_id and class_id=s.class_id and intervention_id=s.intervention_id and video_completed)
 then raise exception 'Refresh your lesson before preparing the quiz'; end if;
 select * into strict i from interventions where id=s.intervention_id;
 rev:=md5(concat_ws('|','quality-v5',i.topic,i.competency,i.description,s.language_preference));
 select * into d from buluhaton_private.drafts where sid=s.id and n=num;
 if d.revision=rev then
  if d.items is not null then return '{"ready":true}'; end if;
  if d.expires>now() then return '{"waiting":true}'; end if;
 end if;
 -- Shared, short lock only while reserving capacity. No database connection held during generation.
 perform pg_advisory_xact_lock(9102721);
 if (select count(*) from buluhaton_private.drafts where items is null and expires>now())>=24 then return '{"waiting":true}'; end if;
 token:=gen_random_uuid();
 insert into buluhaton_private.drafts(sid,n,lesson,revision,lease,expires)
 values(s.id,num,i.id,rev,token,now()+interval '155 seconds')
 on conflict(sid,n) do update set revision=excluded.revision,lease=excluded.lease,expires=excluded.expires,items=null,signature=null,key_order=null;
 select jsonb_agg(q.question) into past from (select b.question from assessment_items b join assessment_attempts a on a.id=b.attempt_id
 where a.tutor_session_id=s.id order by a.attempt_number desc,b.item_number limit 60) q;
 return jsonb_build_object('token',token,'topic',i.topic,'competency',i.competency,'description',i.description,
 'language',s.language_preference,'previousQuestions',past,'attemptNumber',num,'gaps',s.skill_gaps);
end $$;

create or replace function public.class_store(token_in uuid, questions jsonb)
returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
declare ordering text; sig text; distinct_count int;
begin
 if questions is null or questions='null'::jsonb then
  update buluhaton_private.drafts set expires=now(),lease=null where lease=token_in and items is null;
  return false;
 end if;
 if jsonb_array_length(questions)<>15 then return false; end if;
 select count(distinct q),md5(string_agg(q,'|' order by q)) into distinct_count,sig from
 (select nullif(regexp_replace(lower(value->>'question'),'[[:space:][:punct:]]','','g'),'') q from jsonb_array_elements(questions)) v;
 if distinct_count<>15 then return false; end if;
 select string_agg(j->>'correctAnswer','' order by ord) into ordering from jsonb_array_elements(questions) with ordinality as x(j,ord);
 if ordering is null or ordering !~ '^[ABCD]{15}$' then return false; end if;
 update buluhaton_private.drafts set items=questions,key_order=ordering,signature=sig,expires=null,lease=null where lease=token_in and items is null;
 return found;
exception when unique_violation then return false;
end $$;

create or replace function public.class_start(sid_in uuid,num int)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare s student_tutor_sessions; a assessment_attempts; draft jsonb; rows_out jsonb;
begin
 select t.* into strict s from student_tutor_sessions t join profiles p on p.id=t.profile_id
 where t.id=sid_in and p.auth_user_id=auth.uid() for update of t;
 select * into a from assessment_attempts where tutor_session_id=s.id and attempt_number=num;
 if not found then
  if s.completed or s.stage='assessment' or num<>s.assessment_attempt_count+1 then raise exception 'Refresh the lesson'; end if;
  select d.items into draft from buluhaton_private.drafts d join interventions i on i.id=d.lesson
   where d.sid=s.id and d.n=num and d.revision=md5(concat_ws('|','quality-v5',i.topic,i.competency,i.description,s.language_preference));
  if draft is null then return null; end if;
  insert into assessment_attempts(tutor_session_id,profile_id,class_id,intervention_id,attempt_number,prompt_version)
   values(s.id,s.profile_id,s.class_id,s.intervention_id,num,'buluhaton-individual-v5') returning * into a;
  insert into assessment_items(attempt_id,item_number,question,choices,correct_answer,explanation,skill)
   select a.id,ord,j->>'question',j->'choices',j->>'correctAnswer',j->>'explanation',j->>'skill'
    from jsonb_array_elements(draft) with ordinality as x(j,ord);
  update student_tutor_sessions set stage='assessment',assessment_attempt_count=num,updated_at=now() where id=s.id returning * into s;
  update buluhaton_private.drafts set items=null where sid=s.id and n=num;
 elsif a.status<>'in_progress' then raise exception 'Assessment already graded'; end if;
 select jsonb_agg(jsonb_build_object('id',id,'item_number',item_number,'question',question,'choices',choices,'skill',skill,'student_answer',student_answer) order by item_number)
 into rows_out from assessment_items where attempt_id=a.id;
 return jsonb_build_object('session',s,'id',a.id,'items',rows_out);
end $$;

-- Incremental synchronization and final grading share the same ownership/row lock.
create or replace function public.class_answers(aid uuid, answers jsonb, finish boolean)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare a assessment_attempts; s student_tutor_sessions; points int; gaps jsonb; misses jsonb; ok boolean; pct int; msg ai_conversation_messages;
begin
 select t.* into strict a from assessment_attempts t join profiles p on p.id=t.profile_id
 where t.id=aid and p.auth_user_id=auth.uid() for update of t;
 if a.status='in_progress' then
  update assessment_items set student_answer=answers->>id::text, updated_at=now()
   where attempt_id=aid and answers ? id::text and student_answer is distinct from answers->>id::text;
  if not finish then return '{"saved":true}'; end if;
  if (select count(*) from assessment_items where attempt_id=aid and student_answer is not null)<>15 then raise exception 'All 15 answers are required'; end if;
  update assessment_items set is_correct=student_answer=correct_answer,updated_at=now() where attempt_id=aid;
  select count(*) filter(where is_correct),coalesce(jsonb_agg(distinct skill) filter(where not is_correct),'[]') into points,gaps from assessment_items where attempt_id=aid;
  ok:=points>=13; pct:=round(points*100.0/15);
  update assessment_attempts set status=case when ok then 'passed' else 'completed' end,score=points,percentage=pct,skill_gaps=gaps,completed_at=now(),updated_at=now() where id=aid returning * into a;
  update student_tutor_sessions set stage=case when ok then 'completed' else 'remediation' end, completed=ok,completed_at=case when ok then now() end,
   mastery_score=points,mastery_summary=concat(case when ok then 'Mastery achieved: ' else 'Guided review: ' end,points,'/15'),skill_gaps=gaps,updated_at=now() where id=a.tutor_session_id;
  update student_intervention_progress set mastery_completed=ok,mastery_completed_at=case when ok then now() end,
   latest_score=points,assessment_attempt_count=a.attempt_number,updated_at=now()
   where profile_id=a.profile_id and class_id=a.class_id and intervention_id=a.intervention_id;
  insert into ai_conversation_messages(profile_id,class_id,intervention_id,role,content,message_type,metadata)
   values(a.profile_id,a.class_id,a.intervention_id,'assistant',concat('Score: ',points,'/15. ',case when ok then 'Mastery achieved.' else 'Review the missed skills below.' end),
   'assessment',jsonb_build_object('attempt_id',aid,'score',points,'percentage',pct,'passed',ok,'skill_gaps',gaps,'pending',true));
 elsif not finish then return '{"closed":true}'; end if;
 select * into s from student_tutor_sessions where id=a.tutor_session_id;
 select * into msg from ai_conversation_messages where profile_id=a.profile_id and class_id=a.class_id and intervention_id=a.intervention_id and message_type='assessment' and metadata->>'attempt_id'=aid::text limit 1;
 select coalesce(jsonb_agg(jsonb_build_object('itemNumber',item_number,'question',question,'selectedAnswer',student_answer,
 'correctAnswer',correct_answer,'correctAnswerText',choices->>correct_answer,'explanation',explanation,'skill',skill) order by item_number),'[]')
 into misses from assessment_items where attempt_id=aid and not is_correct;
 return jsonb_build_object('attemptId',aid,'attemptNumber',a.attempt_number,'score',a.score,'percentage',a.percentage,'passed',a.status='passed',
 'totalItems',15,'incorrectItems',misses,'skillGaps',a.skill_gaps,'session',s,'message',msg);
end $$;
-- Prevent delayed periodic writes from clearing a completed video.
create or replace function buluhaton_private.keep_video() returns trigger language plpgsql as $$
begin
 new.highest_watched_seconds:=greatest(old.highest_watched_seconds,new.highest_watched_seconds);
 new.progress_percent:=greatest(old.progress_percent,new.progress_percent);
 if old.video_completed then new.video_completed:=true; new.video_completed_at:=old.video_completed_at; end if;
 return new;
end $$;
drop trigger if exists classroom_progress on public.student_intervention_progress;
create trigger classroom_progress before update on public.student_intervention_progress for each row execute function buluhaton_private.keep_video();
revoke execute on function public.class_store(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.class_store(uuid,jsonb) to service_role;
revoke execute on function public.class_plan(uuid,int),public.class_start(uuid,int),public.class_answers(uuid,jsonb,boolean) from public,anon;
grant execute on function public.class_plan(uuid,int),public.class_start(uuid,int),public.class_answers(uuid,jsonb,boolean) to authenticated;
notify pgrst,'reload schema';
commit;

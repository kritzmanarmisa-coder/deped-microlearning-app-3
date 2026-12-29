-- Run after the existing classroom.sql. This patch changes only unfinished quiz drafts.
begin;
alter table buluhaton_private.drafts add column if not exists verified_items jsonb;
create or replace function buluhaton_private.clear_quiz_partial() returns trigger
language plpgsql set search_path=pg_catalog as $$
begin
 if new.revision is distinct from old.revision or new.items is not null then
   new.verified_items:=null;
 end if;
 return new;
end $$;
drop trigger if exists clear_quiz_partial on buluhaton_private.drafts;
create trigger clear_quiz_partial before update of revision,items on buluhaton_private.drafts
 for each row execute function buluhaton_private.clear_quiz_partial();

-- The browser must never receive questions with correct answers during preparation.
create or replace function public.class_partial(token_in uuid,part jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare saved jsonb;
begin
 if part is null or part='null'::jsonb then
  select coalesce(verified_items,'[]'::jsonb) into saved from buluhaton_private.drafts
   where lease=token_in and expires>now() and items is null;
  return saved;
 end if;
 if jsonb_typeof(part)<>'array' or jsonb_array_length(part) not between 1 and 14 then
   raise exception 'Invalid assessment checkpoint';
 end if;
 update buluhaton_private.drafts set verified_items=part
 where lease=token_in and expires>now() and items is null
 and coalesce(jsonb_array_length(verified_items),0)<=jsonb_array_length(part);
 return to_jsonb(found);
end $$;
revoke execute on function public.class_partial(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.class_partial(uuid,jsonb) to service_role;
-- Release reservations for both SQL NULL and JSON null from RPC clients.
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

revoke execute on function public.class_store(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.class_store(uuid,jsonb) to service_role;
notify pgrst,'reload schema';
commit;

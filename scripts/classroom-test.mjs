// Local only. Real PostgreSQL routines, synthetic learners, no network or billable API calls.
// PGlite uses one backend. Timings include queueing on this computer, not live service latency.
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const db=new PGlite();
const sql=f=>readFileSync('supabase/'+f,'utf8');
const one=async(q,args=[])=>Object.values((await db.query(q,args)).rows[0])[0];
const uuid=()=>crypto.randomUUID();
async function run(){
 await db.exec("create role anon; create role authenticated; create role service_role; create schema auth; create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql as 'select current_setting(''test.uid'')::uuid';");
 const base=sql('schema.sql');
 await db.exec(base.slice(base.indexOf('create table'),base.indexOf('-- Storage buckets'))+
 base.slice(base.indexOf('-- Buluhaton AI tutor mastery'),base.indexOf("insert into storage.buckets",base.indexOf('-- Buluhaton AI tutor mastery')))+
 base.slice(base.indexOf('create table if not exists public.privacy_consents')));
 await db.exec(sql('classroom.sql'));
 await db.exec(sql('classroom.sql'));
 await db.exec(sql('assessment_recovery.sql'));
 await db.exec(sql('assessment_recovery.sql'));
 assert.equal(await one("select has_function_privilege('authenticated','public.class_partial(uuid,jsonb)','EXECUTE')"),false);
 assert.equal(await one("select has_function_privilege('anon','public.class_partial(uuid,jsonb)','EXECUTE')"),false);
 const teacher=uuid();
 await db.query("insert into profiles(id,display_name) values ($1,'Teacher')",[teacher]);
 const lesson=await one("insert into interventions(owner_profile_id,subject_name,topic,competency,description,video_source_type,video_uri) values($1,'Math','Ellipse','Write an equation','Lesson','link','local') returning id",[teacher]);
 const group=await one("insert into class_records(owner_profile_id,school_year_key,section,intervention_topic,intervention_id) values($1,'2026-2027','GAS','Ellipse',$2) returning id",[teacher,lesson]);
 async function call(u,q,args=[]){
   return db.transaction(async tx=>{
     await tx.query("select set_config('test.uid',$1,true)",[u.id]);
     return (await tx.query('select '+q+' as result',args)).rows[0].result;
   });
 }
 const keys=new Map();
 const mock=(id)=>Array.from({length:15},(_,i)=>({question:'Exercise '+id+' number '+i,choices:{A:'1',B:'2',C:'3',D:'4'},correctAnswer:keys.get(id)[i],skill:'Signs',explanation:'Example'}));
 for(const n of [10,20,40,80,100]){
  const users=Array.from({length:n},(_,i)=>({id:uuid(),index:i}));
  for(const u of users){
    await db.query('insert into auth.users values ($1)',[u.id]);
    await db.query("insert into profiles(id,auth_user_id,display_name) values($1,$1,'Test')",[u.id]);
    await db.query('insert into student_intervention_progress(profile_id,class_id,intervention_id,video_completed,progress_percent) values($1,$2,$3,true,96)',[u.id,group,lesson]);
    u.sid=await one("insert into student_tutor_sessions(profile_id,class_id,intervention_id,language_preference,stage) values($1,$2,$3,'english','questions') returning id",[u.id,group,lesson]);
  }
  await assert.rejects(call(users[1],'class_plan($1,1)',[users[0].sid]));
  const plan=u=>call(u,'class_plan($1,1)',[u.sid]);
  const store=(u,items)=>one('select class_store($1,$2)',[u.token,JSON.stringify(items)]);
  const wave=await Promise.all(users.map(plan));
  assert.equal(wave.filter(r=>r.token).length,Math.min(n,24));
  assert.ok((await plan(users[0])).waiting);
  for(const u of users){
    keys.set(u.id,(keys.size.toString(4).padStart(15,'0')).replace(/[0123]/g,v=>'ABCD'[Number(v)]));
    u.token=wave[u.index].token || (await plan(u)).token;
    if(u.index===0){
      const partial=mock(u.id).slice(0,12);
      const previous=u.token;
      assert.equal(await one('select class_partial($1,$2)',[u.token,JSON.stringify(partial)]),true);
      await store(u,null);
      u.token=(await plan(u)).token;
      assert.notEqual(previous,u.token);
      assert.equal(await one('select class_partial($1,null)',[previous]),null);
      assert.deepEqual(await one('select class_partial($1,null)',[u.token]),partial);
    }
    if(u.index===1)assert.equal(await store(u,mock(users[0].id).reverse()),false);
    if(u.index===1)assert.equal(await store(u,mock(u.id).map((q,i)=>({...q,correctAnswer:keys.get(users[0].id)[i]}))),false);
    assert.equal(await store(u,mock(u.id)),true);
    assert.equal((await plan(u)).ready,true);
    if(!u.index)assert.equal(await one('select verified_items from buluhaton_private.drafts where sid=$1',[u.sid]),null);
  }
  const start=u=>call(u,'class_start($1,1)',[u.sid]);
  const save=(u,finish)=>call(u,'class_answers($1,$2,$3)',[u.attempt.id,JSON.stringify(u.answers),finish]);
  const timed=async fn=>{
    const t=performance.now();
    const times=await Promise.all(users.map(async u=>{await fn(u);return performance.now()-t;}));
    return Math.ceil(times.sort((a,b)=>a-b)[Math.ceil(n*.95)-1]);
  };
  const open=await timed(async u=>{
    u.attempt=await start(u);
    assert.equal(u.attempt.items.length,15);
    assert.ok(!('correct_answer' in u.attempt.items[0]));
    u.answers={};
  });
  assert.equal((await start(users[0])).id,users[0].attempt.id);
  await assert.rejects(save(users[0],true));
  for(let i=0;i<15;i++){
    await Promise.all(users.map(async u=>{
      u.answers[u.attempt.items[i].id]=i<12+u.index%4?keys.get(u.id)[i]:(keys.get(u.id)[i]==='A'?'B':'A');
      // Withhold several updates, then catch up with a cumulative snapshot.
      if(i<14 && (i<4 || i>8))await save(u,false);
    }));
  }
  const grade=await timed(async u=>{
    const r=await save(u,true);
    assert.equal(r.score,12+u.index%4);
    assert.equal(r.passed,r.score>=13);
    assert.equal(r.incorrectItems.length,15-r.score);
    assert.equal(r.session.completed,r.passed);
    u.message=r.message.id;
  });
  for(const u of users)assert.equal((await save(u,true)).message.id,u.message);
  assert.equal(Number(await one('select count(*) from ai_conversation_messages where profile_id=any($1::uuid[])',[users.map(u=>u.id)])),n);
  console.log(n+' learners | prepared open p95 '+open+' ms | final grade p95 '+grade+' ms | '+n*15+' answers checked | no duplicate scores');
 }
}
try {await run();}catch(e){console.error(e.message,e.where,e.stack?.slice(0,500));process.exitCode=1;}finally{await db.close();}

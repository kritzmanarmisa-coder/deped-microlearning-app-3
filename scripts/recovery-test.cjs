// Exercise the source service with a disposable stand-in for phone storage and a flaky connection.
const ts=require('typescript'), vm=require('node:vm'), assert=require('node:assert/strict');
const storage=new Map();
const device={getItem:async k=>storage.get(k),getAllKeys:async()=>[...storage.keys()],
  setItem:async(k,v)=>{storage.set(k,v);},removeItem:async k=>{storage.delete(k);}};
const files=require('node:fs');
const source=files.readFileSync('src/services/studentChatService.ts','utf8')+'\nexport {restoreQueued};';
const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
let online=false,hold,waiting;
const saved=[];
const mock={
  rpc:(name,data)=>({abortSignal:async()=>{
    assert.equal(name,'class_answers');
    if(!online)throw Error('offline');
    if(hold){const barrier=hold;hold=null;await barrier;}
    saved.push(data);
    return {data:data.finish?{attemptId:data.aid,session:{id:'test'},message:{id:'feedback'}}:{saved:true}};
  }})
};
function open(){
  const exports={};
  vm.runInNewContext(js,{exports,setTimeout,clearTimeout,AbortController,require:id=>
    id.includes('async-storage')?{default:device}:id.includes('lib/supabase')?{requireSupabase:()=>mock}:{}});
  return exports;
}
(async()=>{
  let app=open();
  const student={profileId:'test1'},attempt={id:'quiz',items:[{id:'a',studentAnswer:'B'}]};
  await app.queueAnswers(student,attempt,false);
  await assert.rejects(app.syncAnswers(student,attempt.id));
  assert.equal(storage.size,1);
  app=open();
  const restored={id:'quiz',items:[{id:'a'}]};
  await app.restoreQueued({profileId:'test2'},restored);
  assert.equal(restored.items[0].studentAnswer,undefined);
  await app.restoreQueued(student,restored);
  assert.equal(restored.items[0].studentAnswer,'B');
  online=true;
  hold=new Promise(r=>{waiting=r;});
  const first=app.syncAnswers(student,'quiz');
  await new Promise(r=>setTimeout(r,15));
  for(let i=1;i<15;i++)attempt.items.push({id:'a'+i,studentAnswer:'D'});
  await app.queueAnswers(student,attempt,true);
  const last=app.syncAnswers(student,'quiz');
  waiting();
  assert.equal((await first).result.attemptId,'quiz');
  assert.equal((await last).result.attemptId,'quiz');
  assert.equal(saved.length,2);
  assert.equal(Object.keys(saved[1].answers).length,15);
  assert.equal(storage.size,0);
  console.log('Passed offline restore, account isolation, in-flight update and retry checks.');
})().catch(e=>{console.error(e);process.exitCode=1;});

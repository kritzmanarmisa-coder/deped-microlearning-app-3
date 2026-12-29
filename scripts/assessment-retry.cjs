// Drive the actual assessment screen handlers with a small local hook harness.
const fs=require('node:fs'), ts=require('typescript'), vm=require('node:vm'), assert=require('node:assert/strict');
const source=fs.readFileSync('src/screens/StudentHomeScreen.tsx','utf8');
const part=source.slice(source.indexOf('const initialTutorSession:'),source.indexOf('type StudentAvatarProps'));
const js=ts.transpileModule(part,{fileName:'screen.tsx',compilerOptions:{jsx:ts.JsxEmit.React,target:ts.ScriptTarget.ES2022}}).outputText;
const slots=[];
let cursor=0;
const ctx={
  React:{createElement:(type,props,...children)=>({type,props,children})},
  styles:{}, colors:{},useEffect:()=>{},useCallback:fn=>fn,
  useRef(value){const i=cursor++;return slots[i]??={current:value};},
  useState(value){
    const i=cursor++;
    if(!(i in slots))slots[i]=value;
    return [slots[i],v=>{slots[i]=typeof v==='function'?v(slots[i]):v;}];
  },
};
for(const k of ['View','Text','TextInput','ScrollView','Pressable','AppButton','TrackedVideoPlayer','MathMessage','ActivityIndicator'])ctx[k]=k;
vm.runInNewContext(js,ctx);
function render(){
  cursor=0;
  const nodes=[];
  function visit(el){
    if(Array.isArray(el)) return el.forEach(visit);
    if(!el)return;
    nodes.push(el);
    if(el.children) el.children.forEach(visit);
  }
  visit(ctx.StudentInterventionScreen({session:{profileId:'mock'},assignment:{topic:'Circle',assignmentId:'demo'}}));
  return nodes;
}
const click=title=>{
  const button=render().find(n=>n.props?.title===title);
  assert.ok(button && !button.props.disabled,title);
  button.props.onPress();
};
(async()=>{
  render();
  const set=(name,value)=>{
    const before=part.slice(0,part.indexOf('const ['+name+','));
    const index=(before.match(/\buse(?:State|Ref)\b/g)||[]).length;
    assert.ok(index<slots.length);
    slots[index]=value;
  };
  set('progress',{videoCompleted:true,progressPercent:100});
  set('tutorSession',{id:'t',languagePreference:'english',completed:false});
  set('messages',[{id:'m',content:'Previous conversation',createdAt:0}]);
  set('isLoadingChat',false);
  let fail;
  ctx.startAssessment=()=>new Promise((_,reject)=>{fail=reject;});
  click('Start 15-Item Assessment');
  assert.ok(render().includes('Buluhaton AI is preparing your personalized assessment. Please wait...'));
  fail(new SyntaxError("Expected ',' or ']' after array element in JSON at position 6566"));
  await new Promise(setImmediate);
  assert.ok(render().includes('Your assessment is taking longer than expected. Please try again. Your learning progress has been saved.'));
  assert.ok(!JSON.stringify(render()).includes('6566'));
  ctx.startAssessment=async()=>({assessment:{items:Array.from({length:15},()=>({})),attemptNumber:1},tutorSession:{languagePreference:'english'}});
  click('Try Again');
  await new Promise(setImmediate);
  assert.ok(render().some(n=>n.props?.title==='Begin Assessment'));
  assert.ok(render().some(n=>n.props?.content==='Previous conversation'));
  assert.ok(render().some(n=>n.props?.alreadyCompleted===true));
  console.log('Loading, failed parse, retry, restored quiz, conversation and video state passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});

// Smoke test the actual Edge Function with local, deterministic API responses.
const ts = require('typescript');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('supabase/functions/ai-tutor/index.ts', 'utf8');
const js = ts.transpileModule(source, {compilerOptions: {module:ts.ModuleKind.CommonJS,target: ts.ScriptTarget.ES2022}}).outputText;
let serve, failPrimary = false;
const calls = [];
const env = {OPENAI_API_KEY:'mock'};
const context = {
  exports:{},require: name=>{assert.equal(name,'npm:katex@0.19.4');return {default:require('katex')};},
  Request, Response, AbortSignal, setTimeout: fn => fn(),
  Deno: {serve(fn){serve = fn;}, env:{get:key=>env[key]}},
  fetch: async (_, opts) => {
    const data = JSON.parse(opts.body);
    calls.push(data);
    if (failPrimary && data.model === 'gpt-5.4-mini') return Response.json({}, {status:503});
    return Response.json({output_text:'Sakto! \\[x^2=4py\\]'});
  }
};
vm.runInNewContext(js, context);
const frequencies={A:0,B:0,C:0,D:0};
for(let n=0;n<5000;n++){
  const key=context.answerOrder().join('');
  const counts=[...'ABCD'].map(x=>key.split(x).length-1);
  assert.deepEqual([...counts].sort(),[3,4,4,4]);
  frequencies['ABCD'[counts.indexOf(3)]]++;
  for(let run=2;run<=7;run++)for(let j=0;j<=15-2*run;j++)
    assert.notEqual(key.slice(j,j+run),key.slice(j+run,j+2*run));
  assert.doesNotMatch(key,/AAA|BBB|CCC|DDD|ABCD|BCDA|CDAB|DABC|DCBA|CBAD|BADC|ADCB/);
}
assert.ok(Object.values(frequencies).every(v=>v>0));
console.log('5000 balanced keys passed. Letter with three answers:',frequencies);
const fixture={question:'Which equation describes a circle centered at the origin with radius \\(3\\)?',
 choices:{A:'\\(x^2+y^2=9\\)',B:'\\(x^2+y^2=3\\)',C:'\\(x^2-y^2=9\\)',D:'\\(x^2-y^2=3\\)'},
 correctAnswer:'A',skill:'Circle',explanation:'The radius squared is \\(3^2=9\\).'};
context.checkItem(fixture);
const tex=String.raw`{"question":"Simplify \(\frac{3}{4} + \sqrt{9}\)."}`;
assert.equal(context.assessmentJSON(tex).question,String.raw`Simplify \(\frac{3}{4} + \sqrt{9}\).`);
const escaped=JSON.stringify({question:'Use \\(\\frac{3}{4}\\).\nThen solve.'});
assert.equal(context.assessmentJSON(escaped).question,JSON.parse(escaped).question);
const object=JSON.stringify(fixture);
const head='{"items":['+object;
const broken=head.padEnd(6566,' ')+object+']}';
assert.throws(()=>JSON.parse(broken),/6566/);
assert.equal(context.readItems(broken,5).length,2);
assert.equal(context.readItems(head+','+object.slice(0,-8),5).length,1);
assert.equal(context.readItems('{"items":[',5).length,0);
console.log('Passed position 6566, truncated items and escaped and unescaped TeX checks.');

for(const invalid of [
  {correctAnswer:'E'},{explanation:''},{question:'What is \\(\\frac{1}{\\)?'},
  {question:'Which value of x^2 is correct?'},{explanation:'Choice A is correct.'},
  {choices:{...fixture.choices,A:'\\(\\frac{1}{2}\\)',B:'\\(0.5\\)'}},
  {choices:{...fixture.choices,A:'\\[x^2+y^2=3\\]'}},
  {choices:{...fixture.choices,A:'The very long answer with an obvious and unnecessary explanation attached to it.'}}
])assert.throws(()=>context.checkItem({...fixture,...invalid}));
const client=fs.readFileSync('src/utils/quizMath.ts','utf8');
const exportsForTest={};
vm.runInNewContext(ts.transpileModule(client,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports:exportsForTest});
const convert=exportsForTest.quizMath;
assert.equal(convert('x²+y²=9'),'\\(x^{2}+y^{2}=9\\)');
assert.equal(convert('The radius is $\\sqrt{9}$.'),'The radius is \\(\\sqrt{9}\\).');
assert.equal(convert(fixture.question),fixture.question);
assert.equal(convert('1/2'),'\\(\\frac{1}{2}\\)');
console.log('Passed invalid options, math parsing, key and explanation checks.');
const limit = context.limitWords;
assert.equal(limit('a\n\\[x + y\\] next', 3), 'a…');
assert.equal(limit('a\n\\[x + y\\] next', 4), 'a\n\\[x + y\\]…');
assert.equal(limit('a \\(x'), 'a…');
assert.equal(limit('$$x$$ and $$y$$'), '$$x$$ and $$y$$');
assert.equal(limit('a '.repeat(201)).split(' ').length, 200);
async function chat() {
  const response = await serve(new Request('https://example.invalid', {method:'POST',
    body:JSON.stringify({topic:'Parabola',language:'hiligaynon',messages:[{role:'student',content:'Ano ang vertex?'}]})}));
  assert.equal(response.status,200);
  const data = await response.json();
  assert.equal(data.answer,'Sakto! \\[x^2=4py\\]');
  const request = calls.at(-1);
  assert.equal(data.model,request.model);
  assert.ok(request.instructions.includes('\\frac{a}{b}'));
  assert.ok(request.instructions.includes('Hiligaynon'));
  return request;
}
(async()=>{
  const first = await chat();
  assert.equal(first.model,'gpt-5.4-mini');
  assert.equal(first.max_output_tokens,1200);
  failPrimary = true;
  const backup = await chat();
  assert.equal(backup.model,'gpt-4.1-mini');
  assert.equal(backup.max_output_tokens,800);
  env.OPENAI_MODEL = 'test-override';
  assert.equal((await chat()).model,'test-override');
  assert.equal(context.requestsPicture('Do not draw a circle'),false);
  assert.equal(context.requestsPicture('What is a diagram?'),false);
  assert.equal(context.requestsPicture('Ipakita ang diagram sang ellipse'),true);
  assert.equal(context.requestsPicture('Draw a parabola'),true);
  Object.assign(env,{SUPABASE_URL:'https://mock.invalid',SUPABASE_ANON_KEY:'public-test',SUPABASE_SERVICE_ROLE_KEY:'server-test'});
  context.crypto=require('node:crypto').webcrypto;
  let stored,round=0,review=0,partial=[],inFlight=0,peak=0;
  const sizes=[];
  context.fetch=async (url,options)=>{
    const input=JSON.parse(options.body);
    if(url.endsWith('/class_plan')){
      assert.equal(options.headers.Authorization,'Bearer student-test');
      return Response.json({token:'lease',topic:'Circle',language:'english',attemptNumber:1});
    }
    if(url.endsWith('/class_partial')){
      assert.equal(options.headers.Authorization,'Bearer server-test');
      if(input.part)partial=input.part;
      return Response.json(partial);
    }
    if(url.endsWith('/class_store')){
      assert.equal(options.headers.Authorization,'Bearer server-test');
      stored=input.questions;
      return Response.json(true);
    }
    if(input.max_output_tokens===32)return Response.json({output_text:'NO'});
    if(input.text.format.name==='independent_check'){
      review++;
      if(review===1)return Response.json({output_text:'{"keys":["A" "B"]}'});
      const batch=JSON.parse(input.input);
      const keys=batch.map((item,i)=>{
        assert.equal(item.correctAnswer,undefined);
        if(review===2 && i===0)return 'X';
        return Object.keys(item.choices).find(k=>item.choices[k]===fixture.choices.A);
      });
      return Response.json({output_text:JSON.stringify({keys})});
    }
    assert.ok(input.input.includes('Variation:'));
    assert.equal(input.stream,undefined);
    const n=++round;
    const count=input.text.format.schema.properties.items.minItems;
    sizes.push(count);
    peak=Math.max(peak,++inFlight);
    await new Promise(resolve=>setTimeout(resolve,5));
    inFlight--;
    const items=Array.from({length:count},(_,i)=>({
      ...fixture,question:'Case '+n+'-'+i+' '+fixture.question,explanation:n===1 && i===1?'':fixture.explanation
    }));
    let output=JSON.stringify({items});
    if(n===1) output=output.replace('},{','}{'); // missing comma at an array boundary
    if(n===2) output=output.slice(0,-25); // truncated last question
    return Response.json({status:n===2?'incomplete':'completed',output_text:output});
  };
  const result=await serve(new Request('https://example.invalid',{method:'POST',headers:{Authorization:'Bearer student-test'},
    body:JSON.stringify({action:'prepare_quiz',topic:'Circle',sessionId:'mock',attemptNumber:1})}));
  assert.deepEqual(await result.json(),{ready:true});
  assert.equal(stored.length,15);
  assert.equal(round,4); assert.equal(review,3); assert.equal(peak,2);
  assert.deepEqual(sizes,[5,5,5,3]);
  assert.equal(partial.length,12);
  assert.ok(partial.every(original=>stored.some(q=>q.question===original.question)));
  console.log('Recovered missing comma, truncation and malformed review. Preserved 12 accepted items. Batches:',sizes);
  assert.ok(stored.every(i=>i.choices[i.correctAnswer]===fixture.choices.A));
  const resumed=await context.generateAssessment('mock','model',{},partial);
  assert.equal(resumed.length,15);
  assert.deepEqual(sizes,[5,5,5,3,3]);
  const working=context.fetch;
  let malformedCalls=0;
  context.fetch=async()=>{malformedCalls++;return Response.json({output_text:'{"items":['});};
  await assert.rejects(context.generateAssessment('mock','model',{},partial),/still in preparation/);
  assert.equal(malformedCalls,3);
  context.fetch=working;
  console.log('Verified bounded failed retries and resuming a 12-item checkpoint with only three replacements.');
  assert.equal(await context.relevantPicture('mock','test','Circle','Equation','Draw a cat'),false);
  console.log('Passed individual quiz handoff, answer mapping, no key in draft response, and image request checks.');
  // Exercise the real five-item batch scheduler with a synthetic class and fake OpenAI replies.
  let generated=0, reviewed=0;
  context.fetch=async (_,opts)=>{
    const request=JSON.parse(opts.body);
    if(request.text.format.name==='independent_check'){
      reviewed++;
      return Response.json({output_text:JSON.stringify({keys:JSON.parse(request.input).map(item=>
        Object.keys(item.choices).find(k=>item.choices[k]===fixture.choices.A))})});
    }
    const batchId=++generated;
    const count=request.text.format.schema.properties.items.maxItems;
    assert.equal(count,5);
    await new Promise(resolve=>setTimeout(resolve,1));
    return Response.json({output_text:JSON.stringify({items:Array.from({length:count},(_,i)=>({
      ...fixture,question:'Example '+batchId+'-'+i+' '+fixture.question
    }))})});
  };
  const quizzes=await Promise.all(Array.from({length:80},()=>context.generateAssessment('mock','model',{topic:'Circle'})));
  assert.equal(generated,240);
  assert.equal(reviewed,80);
  assert.ok(quizzes.every(q=>q.length===15 && q.every(item=>item.choices[item.correctAnswer]===fixture.choices.A)));
  console.log('80 simulated assessment preparations passed, 240 five-question batches, 1200 answer mappings checked.');
  let active=0, maxActive=0, count=0;
  context.fetch=async (_,opts)=>{
    count++; active++; maxActive=Math.max(maxActive,active);
    await new Promise(resolve=>setTimeout(resolve,5));
    active--;
    const prompt=JSON.parse(opts.body);
    return Response.json({output_text:prompt.input.at(-1).content});
  };
  for (const n of [10,20,40,80,100]) {
    count=0;
    const ask=i=>serve(new Request('https://example.invalid',{method:'POST',headers:{Authorization:'Bearer test-'+i},
      body:JSON.stringify({topic:'Ellipse',messages:[{role:'student',content:'Question '+i}]})}));
    const results=await Promise.all([...Array.from({length:n},(_,i)=>ask(i)),ask(0)]);
    assert.equal(count,n);
    for(const [i,res] of results.entries())assert.equal((await res.json()).answer,'Question '+(i%n));
    assert.ok(maxActive<=16);
    console.log(n+' concurrent simulated chats, all received their own reply. Repeated in-flight request reused.');
  }
  console.log('Passed math truncation, model, prompt, override and fallback checks.');
})().catch(e=>{console.error(e);process.exitCode=1;});

// Smoke test the actual Edge Function with local, deterministic API responses.
const ts = require('typescript');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('supabase/functions/ai-tutor/index.ts', 'utf8');
const js = ts.transpileModule(source, {compilerOptions: {target: ts.ScriptTarget.ES2022}}).outputText;
let serve, failPrimary = false;
const calls = [];
const env = {OPENAI_API_KEY:'mock'};
const context = {
  Request, Response, setTimeout: fn => fn(),
  Deno: {serve(fn){serve = fn;}, env:{get:key=>env[key]}},
  fetch: async (_, opts) => {
    const data = JSON.parse(opts.body);
    calls.push(data);
    if (failPrimary && data.model === 'gpt-5.4-mini') return Response.json({}, {status:503});
    return Response.json({output_text:'Sakto! \\[x^2=4py\\]'});
  }
};
vm.runInNewContext(js, context);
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
  let stored;
  context.fetch=async (url,options)=>{
    const input=JSON.parse(options.body);
    if(url.endsWith('/class_plan')){
      assert.equal(options.headers.Authorization,'Bearer student-test');
      return Response.json({token:'lease',topic:'Circle',language:'english',attemptNumber:1});
    }
    if(url.endsWith('/class_store')){
      assert.equal(options.headers.Authorization,'Bearer server-test');
      stored=input.questions;
      return Response.json(true);
    }
    if(input.max_output_tokens===32)return Response.json({output_text:'NO'});
    assert.ok(input.input.includes('Variation:'));
    assert.equal(input.stream,undefined);
    return Response.json({output_text:JSON.stringify({items:Array.from({length:15},(_,i)=>({
      question:'Q'+i,choices:{A:'answer',B:'b',C:'c',D:'d'},correctAnswer:'A',skill:'test',explanation:'test'
    }))})});
  };
  const result=await serve(new Request('https://example.invalid',{method:'POST',headers:{Authorization:'Bearer student-test'},
    body:JSON.stringify({action:'prepare_quiz',topic:'Circle',sessionId:'mock',attemptNumber:1})}));
  assert.deepEqual(await result.json(),{ready:true});
  assert.equal(stored.length,15);
  assert.ok(stored.every(i=>i.choices[i.correctAnswer]==='answer'));
  assert.equal(await context.relevantPicture('mock','test','Circle','Equation','Draw a cat'),false);
  console.log('Passed individual quiz handoff, answer mapping, no key in draft response, and image request checks.');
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

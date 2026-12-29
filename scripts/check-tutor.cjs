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
  console.log('Passed math truncation, model, prompt, override and fallback checks.');
})().catch(e=>{console.error(e);process.exitCode=1;});

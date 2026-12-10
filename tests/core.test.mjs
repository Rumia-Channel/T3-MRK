import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {makePlan,classify,validAdvice,validLeadPlan,canDirectDigest,buildBrief,buildLeadPlanBrief,buildLeadOptimizeBrief,buildDigestBrief,compactResult,sliceResult,safeJsonArg} from "../src/core.mjs";
const c=JSON.parse(readFileSync(new URL("../config.example.json",import.meta.url),"utf8"));
for(const [id,m] of Object.entries(c.models)){m.instanceId=id==="flash"?"dsh":id==="carbon"||id==="neon"||id==="hydrogen"?"ag":"omp";m.model=id;}
const req={mode:"execute",route:"routine",project:"p",task:"fix",acceptance:"test",authorized:true,sharedCheckout:true};
const plan=(r={},cfg=c)=>makePlan(cfg,{...req,...r});
test("ordered routine",()=>assert.deepEqual(plan().stages.map(s=>s.id),["flash","swe","sol","astra"]));
test("optimize mode resolves neon optimizer and defaults subordinate route to routine",()=>{
  const p=plan({mode:"optimize",route:undefined});
  assert.equal(p.optimizer.id,"neon");
  assert.deepEqual(p.stages.map(s=>s.id),["flash","swe","sol","astra"]);
  assert.equal(plan({mode:"optimize",route:"complex"}).stages[0].id,"swe");
});
test("optimize mode works with legacy config omitting optimizer field",()=>{
  const legacy={...c};
  delete legacy.optimizer;
  delete legacy.architect;
  assert.equal(plan({mode:"optimize",route:undefined},legacy).optimizer.id,"neon");
});
test("optimize mode records disabled optimizer and rejects unknown optimizer",()=>{
  const disabledPlan=plan({mode:"optimize"},{...c,disabled:["neon"]});
  assert.equal(disabledPlan.optimizer,null);
  assert.ok(disabledPlan.skipped.some(s=>s.id==="neon"&&s.reason==="disabled optimizer"));
  assert.throws(()=>plan({}, {...c,optimizer:"missing"}));
});
test("consult architect resolves carbon",()=>assert.deepEqual(plan({mode:"consult",profile:"architect"}).stages.map(s=>s.id),["carbon"]));
test("validLeadPlan checks status and subtasks",()=>{
  assert.equal(validLeadPlan({status:"delegate",localPlan:"split a/b",subordinateReadOnly:false,subtasks:["a","b"]}),true);
  assert.equal(validLeadPlan({status:"delegate",localPlan:"split",subordinateReadOnly:false,subtasks:[]}),false);
  assert.equal(validLeadPlan({status:"direct",localPlan:"tight loop",subordinateReadOnly:true,subtasks:[]}),true);
  assert.equal(validLeadPlan({status:"direct",localPlan:" ",subordinateReadOnly:true,subtasks:[]}),false);
  assert.equal(validLeadPlan({status:"delegate",localPlan:"ok",subordinateReadOnly:false,subtasks:[" "]}),false);
});
test("compactResult strips attempts but keeps digest and chains",()=>{
  const show={run:{runId:"r-1",status:"completed",version:13,idempotencyKey:"k",result:{status:"candidate",reason:"r",attempts:[{tier:"flash",result:{summary:"x".repeat(5000)}}],chains:[{chain:0,outcome:"candidate"}],digest:{summary:"d",evidence:["e"],remaining:[],changedFiles:[]},skipped:[]}}};
  const out=compactResult(show);
  assert.equal(out.runId,"r-1");
  assert.equal(out.status,"completed");
  assert.equal(out.attemptCount,1);
  assert.equal(out.result.attempts,undefined);
  assert.equal(out.attemptBriefs,undefined);
  assert.equal(out.result.digest.summary,"d");
  assert.deepEqual(out.result.chains,[{chain:0,outcome:"candidate"}]);
  assert.ok(JSON.stringify(out).length<2000);
});
test("compactResult provides bounded attemptBriefs when digest is absent or null",()=>{
  const show={run:{status:"completed",version:13,idempotencyKey:"k",result:{status:"candidate",reason:"r",digest:null,attempts:[{chain:0,tier:"flash",result:{status:"complete",summary:"s".repeat(900),evidence:["e1","e2"],remaining:[],changedFiles:["src/a.mjs"]}}],skipped:[]}}};
  const out=compactResult(show);
  assert.equal(out.attemptCount,1);
  assert.equal(out.attemptBriefs.length,1);
  assert.equal(out.attemptBriefs[0].tier,"flash");
  assert.equal(out.attemptBriefs[0].evidenceCount,2);
  assert.deepEqual(out.attemptBriefs[0].changedFiles,["src/a.mjs"]);
  assert.equal(out.attemptBriefs[0].summary.length,601);
});
test("compactResult tolerates string results and missing result",()=>{
  assert.equal(compactResult({run:{status:"waiting",result:null}}).result,null);
  const embedded=compactResult({run:{status:"completed",result:JSON.stringify({status:"candidate",attempts:[1,2]})}});
  assert.equal(embedded.attemptCount,2);
  assert.equal(compactResult({status:"running"}).status,"running");
});
test("sliceResult extracts single attempt and parallel chain",()=>{
  const show={run:{runId:"r-2",status:"completed",result:{status:"candidate",chains:[{chain:0,outcome:"candidate"},{chain:1,outcome:"candidate"}],attempts:[{chain:0,tier:"flash",result:{summary:"first"}},{chain:1,tier:"swe",result:{summary:"second"}}]}}};
  assert.equal(sliceResult(show,{attempt:0}).attempt.tier,"flash");
  assert.equal(sliceResult(show,{attempt:-1}).attempt.tier,"swe");
  const ch=sliceResult(show,{chain:1});
  assert.equal(ch.chainSummary.outcome,"candidate");
  assert.equal(ch.attempts.length,1);
  assert.equal(ch.attempts[0].tier,"swe");
  assert.throws(()=>sliceResult(show,{attempt:5}));
  assert.throws(()=>sliceResult(show,{chain:9}));
});
test("canDirectDigest accepts compact single attempt or compact final optimizer pass",()=>{
  const base={status:"complete",summary:"done",evidence:["ok"],remaining:[],changedFiles:["a.js"]};
  assert.equal(canDirectDigest([{tier:"flash",result:base}]),true);
  assert.equal(canDirectDigest([{tier:"flash",result:base},{tier:"swe",result:base}]),false);
  assert.equal(canDirectDigest([{chain:0,tier:"flash",result:base},{tier:"neon",role:"optimizer",result:base}]),true);
  assert.equal(canDirectDigest([{tier:"flash",result:{...base,summary:"x".repeat(4000)}}]),false);
  assert.equal(canDirectDigest([{tier:"flash",result:{...base,evidence:Array.from({length:13},(_,i)=>"e"+i)}}]),false);
  assert.equal(canDirectDigest([{tier:"flash",result:{...base,summary:" "}}]),false);
});
test("safeJsonArg escapes batch metacharacters losslessly",()=>{
  const payload={task:'fix %TEMP% & echo "hi" | findstr ^foo! <in >out\n日本語',ok:true};
  const encoded=safeJsonArg(payload);
  assert.doesNotMatch(encoded,/[%&|<>^!]/);
  assert.deepEqual(JSON.parse(encoded),payload);
});
test("complex starts SWE",()=>assert.equal(plan({route:"complex"}).stages[0].id,"swe"));
test("hard starts Sol",()=>assert.equal(plan({route:"hard"}).stages[0].id,"sol"));
test("max attempts",()=>assert.equal(plan({}, {...c,maxAttempts:1}).stages.length,1));
test("maxParallel validated and defaulted",()=>{
  assert.equal(plan().maxParallel,8);
  assert.equal(plan({}, {...c,maxParallel:4}).maxParallel,4);
  assert.throws(()=>plan({}, {...c,maxParallel:0}));
  assert.throws(()=>plan({}, {...c,maxParallel:1.5}));
});
test("disabled skips stage",()=>assert.equal(plan({}, {...c,disabled:["flash"]}).stages[0].id,"swe"));
test("blank disabled model rejected",()=>assert.throws(()=>plan({}, {...c,disabled:[" "]})));
test("requires authorization",()=>assert.throws(()=>plan({authorized:false})));
test("requires checkout approval",()=>assert.throws(()=>plan({sharedCheckout:false})));
test("unconfigured target stops",()=>assert.throws(()=>plan({}, {...c,models:{...c.models,flash:{...c.models.flash,model:"REPLACE_FLASH"}}})));
test("unknown route rejected",()=>assert.throws(()=>plan({route:"toString"})));
test("consult single SWE",()=>assert.deepEqual(plan({mode:"consult",profile:"standard"}).stages.map(s=>s.id),["swe"]));
test("no advisor fallback",()=>assert.equal(plan({mode:"consult",profile:"standard"},{...c,disabled:["swe"]}).stages.length,0));
test("docs starts Hydrogen",()=>assert.deepEqual(plan({mode:"docs",route:"docs"}).stages.map(s=>s.id),["hydrogen","neon"]));
test("advanced docs uses Neon",()=>assert.deepEqual(plan({mode:"docs",route:"docs-advanced"}).stages.map(s=>s.id),["neon"]));
test("reporter resolves swe",()=>assert.equal(plan().reporter.id,"swe"));
test("unknown reporter rejected",()=>{
  assert.throws(()=>plan({}, {...c,reporter:"missing"}));
  assert.throws(()=>plan({}, {...c,reporter:""}));
  assert.throws(()=>plan({}, {...c,reporter:false}));
});
test("disabled reporter skipped",()=>assert.equal(plan({}, {...c,disabled:["swe"]}).reporter,null));
test("absent or null reporter stays null",()=>{
  const cfg={...c};
  delete cfg.reporter;
  assert.equal(plan({},cfg).reporter,null);
  assert.equal(plan({}, {...c,reporter:null}).reporter,null);
});
test("docs requires acceptance",()=>assert.throws(()=>plan({mode:"docs",route:"docs",acceptance:undefined})));
test("docs requires checkout approval",()=>assert.throws(()=>plan({mode:"docs",route:"docs",sharedCheckout:false})));
test("review different lineage",()=>assert.equal(plan({mode:"review",implementerFamily:"openai"}).stages[0].id,"swe"));
test("review requires lineage",()=>assert.throws(()=>plan({mode:"review"})));
test("consult requires checkout approval",()=>assert.throws(()=>plan({mode:"consult",profile:"standard",sharedCheckout:false})));
test("review requires checkout approval",()=>assert.throws(()=>plan({mode:"review",implementerFamily:"openai",sharedCheckout:false})));
test("invalid readOnly rejected",()=>assert.throws(()=>plan({readOnly:"yes"})));
test("invalid digest flag rejected",()=>assert.throws(()=>plan({digest:"no"})));
test("digest false accepted",()=>assert.doesNotThrow(()=>plan({digest:false})));
test("invalid subtasks rejected",()=>{
  assert.throws(()=>plan({subtasks:"nope"}));
  assert.throws(()=>plan({subtasks:[]}));
  assert.throws(()=>plan({subtasks:["ok"," "]}));
  assert.throws(()=>plan({mode:"docs",route:"docs",subtasks:["a"]}));
});
test("execute and optimize subtasks accepted",()=>{
  assert.doesNotThrow(()=>plan({subtasks:["a","b"]}));
  assert.doesNotThrow(()=>plan({mode:"optimize",subtasks:["a","b"],readOnly:true}));
});
test("readOnly outside execute/optimize rejected",()=>assert.throws(()=>plan({mode:"docs",route:"docs",readOnly:true})));
test("readOnly routine still starts flash",()=>assert.equal(plan({readOnly:true}).stages[0].id,"flash"));
test("numeric model option rejected",()=>assert.throws(()=>plan({}, {...c,models:{...c.models,flash:{...c.models.flash,options:[{id:"depth",value:1}]}}})));
test("boolean model option accepted",()=>{
  const cfg={...c,models:{...c.models,flash:{...c.models.flash,options:[{id:"enabled",value:true}]}}};
  assert.equal(plan({},cfg).stages[0].model.options[0].value,true);
});
test("blank string model option rejected",()=>assert.throws(()=>plan({}, {...c,models:{...c.models,flash:{...c.models.flash,options:[{id:"depth",value:" "}]}}})));
test("duplicate target ignores option order",()=>{
  const first=[{id:"x",value:"1"},{id:"y",value:true}];
  const second=[first[1],first[0]];
  const cfg={...c,models:{
    ...c.models,
    swe:{...c.models.swe,options:first},
    sol:{...c.models.sol,model:"swe",options:second}
  }};
  const p=plan({},cfg);
  assert.deepEqual(p.stages.map(s=>s.id),["flash","swe","astra"]);
  assert.deepEqual(p.skipped.find(s=>s.id==="sol"),{id:"sol",reason:"duplicate target"});
});
test("duplicate target skipped",()=>{
  const cfg={...c,models:{...c.models,sol:{...c.models.sol,model:"swe"}}};
  const p=plan({},cfg);
  assert.deepEqual(p.stages.map(s=>s.id),["flash","swe","astra"]);
  assert.deepEqual(p.skipped.find(s=>s.id==="sol"),{id:"sol",reason:"duplicate target"});
});
test("attempt limit recorded",()=>{
  const p=plan({}, {...c,maxAttempts:2});
  assert.deepEqual(p.stages.map(s=>s.id),["flash","swe"]);
  assert.deepEqual(p.skipped,[{id:"sol",reason:"attempt limit"},{id:"astra",reason:"attempt limit"}]);
});
test("review single-stage omission recorded",()=>{
  const p=plan({mode:"review",implementerFamily:"openai"});
  assert.deepEqual(p.stages.map(s=>s.id),["swe"]);
  assert.deepEqual(p.skipped,[
    {id:"sol",reason:"same lineage"},
    {id:"astra",reason:"same lineage"},
    {id:"flash",reason:"single stage mode"}
  ]);
});
test("invalid context rejected",()=>assert.throws(()=>plan({context:1})));
const advice={recommendation:"use x",rationale:"fits",risks:["risk"],nextSteps:["step"],uncertainties:[]};
test("valid advice accepted",()=>assert.equal(validAdvice(advice),true));
test("blank advice field rejected",()=>assert.equal(validAdvice({...advice,risks:[" "]}),false));
test("missing advice array rejected",()=>assert.equal(validAdvice({...advice,uncertainties:null}),false));
const ok={status:"complete",summary:"fixed",evidence:["test passed"],remaining:[],changedFiles:["a"]};
test("candidate only",()=>assert.equal(classify(ok),"candidate"));
test("remaining escalates",()=>assert.equal(classify({...ok,remaining:["fix"]}),"escalate"));
test("empty evidence escalates",()=>assert.equal(classify({...ok,evidence:[]}),"escalate"));
test("blank evidence stops",()=>assert.equal(classify({...ok,evidence:[" "]}),"stop"));
test("blocked stops",()=>assert.equal(classify({...ok,status:"blocked"}),"stop"));
test("invalid stops",()=>assert.equal(classify(null),"stop"));
test("read-only changed files stop",()=>assert.equal(classify(ok,{...req,readOnly:true}),"stop"));
test("long detailed report stays candidate",()=>assert.equal(classify({...ok,summary:"x".repeat(20000),evidence:["y".repeat(4000)]}),"candidate"));
test("parallel brief includes scope confinement and overall task",()=>{
  const b=buildBrief(req,plan().stages[0],null,{index:2,total:3,overallTask:"big task"});
  assert.match(b,/parallel worker 2 of 3/);
  assert.match(b,/big task/);
});
test("serial brief has no parallel note",()=>assert.doesNotMatch(buildBrief(req,plan().stages[0],null),/parallel worker/));
test("huge report still accepted",()=>assert.equal(classify({...ok,summary:"x".repeat(200000),evidence:["y".repeat(50000)]}),"candidate"));
test("advisor and reviewer omit shell command rules",()=>{
  const adv=buildBrief({...req,mode:"consult"},plan().stages[0],null);
  assert.match(adv,/STRATEGIC ADVISOR/);
  assert.doesNotMatch(adv,/powershell -NoProfile/i);
  const rev=buildBrief({...req,mode:"review",implementerFamily:"openai"},plan({mode:"review",implementerFamily:"openai"}).stages[0],null);
  assert.match(rev,/INDEPENDENT REVIEWER/);
  assert.doesNotMatch(rev,/powershell -NoProfile/i);
  assert.match(buildBrief(req,plan().stages[0],null),/powershell -NoProfile/i);
});
test("lead plan and optimize briefs inject local optimizer roles, align with configured tiers, and strip internal ids",()=>{
  const optPlan=plan({mode:"optimize"});
  const opt=optPlan.optimizer;
  const pbDefault=buildLeadPlanBrief({...req,mode:"optimize"},opt,4);
  assert.match(pbDefault,/LOCAL OPTIMIZATION LEAD \(PLANNING PHASE\)/);
  assert.match(pbDefault,/"maxSubtasks":4/);
  assert.doesNotMatch(pbDefault,/Gemini 4 Carbon|DeepSeek Flash|Sol\/Astra/);
  const pbConfigured=buildLeadPlanBrief({...req,mode:"optimize"},opt,4,{architect:optPlan.architect,stages:optPlan.stages});
  assert.match(pbConfigured,/Global Architect \(carbon\)/);
  assert.match(pbConfigured,/subordinate workers \(flash -> swe -> sol -> astra\)/);
  const ob=buildLeadOptimizeBrief({...req,mode:"optimize"},opt,"split module",[{chain:0,tier:"flash",family:"deepseek",model:{instanceId:"secret-dsh"},thread:"th-hidden",result:{summary:"sub done"}}]);
  assert.match(ob,/LOCAL OPTIMIZATION LEAD \(OPTIMIZATION & INTEGRATION PHASE\)/);
  assert.match(ob,/split module/);
  assert.match(ob,/"summary":"sub done"/);
  assert.doesNotMatch(ob,/secret-dsh/);
  assert.doesNotMatch(ob,/th-hidden/);
});
test("documentation role injection",()=>assert.match(buildBrief({...req,mode:"docs",route:"docs"},plan({mode:"docs",route:"docs"}).stages[0],null),/DOCUMENTATION WORKER/));
test("digest brief embeds reports and strips internal model/thread metadata",()=>{
  const b=buildDigestBrief("candidate","verify",[{chain:0,tier:"flash",family:"deepseek",model:{instanceId:"secret-inst",model:"m"},thread:"t-uuid",result:{summary:"s"}}]);
  assert.match(b,/DIGEST REPORTER/);
  assert.match(b,/"summary":"s"/);
  assert.match(b,/candidate/);
  assert.doesNotMatch(b,/secret-inst/);
  assert.doesNotMatch(b,/t-uuid/);
});
test("read-only investigation role injection",()=>assert.match(buildBrief({...req,readOnly:true},plan({readOnly:true}).stages[0],null),/READ-ONLY INVESTIGATOR/));
test("implementation role remains default",()=>assert.match(buildBrief(req,plan().stages[0],null),/IMPLEMENTATION WORKER/));
test("handoff",()=>assert.match(buildBrief(req,plan().stages[0],{summary:"previous"}),/previous/));

const cheap=JSON.parse(readFileSync(new URL("../config.cheap.example.json",import.meta.url),"utf8"));
const cheapPlan=(r={},cfg=cheap)=>makePlan(cfg,{...req,...r});
test("cheap profile disables reporter, fixes Max options, runs SWE2+DeepSeek with single-stage flash routine and flash->flash optimize, restricts GLM to consult advisor, and avoids Google/OpenAI on normal paths",()=>{
  assert.equal(Object.hasOwn(cheap.models,"glm_omp"),false);
  for(const [routeName,ids] of Object.entries(cheap.routes)){
    assert.equal(ids.includes("glm"),false,"glm must not appear in routes."+routeName);
  }

  const routinePlan=cheapPlan({route:"routine",subtasks:["part a","part b"]});
  assert.equal(routinePlan.reporter,null);
  assert.deepEqual(routinePlan.stages.map(s=>s.id),["flash"]);
  assert.deepEqual(routinePlan.stages[0].model.options,[{id:"reasoning_effort",value:"max"}]);

  const swePlan=cheapPlan({route:"swe"});
  assert.deepEqual(swePlan.stages.map(s=>s.id),["swe"]);
  assert.deepEqual(swePlan.stages[0].model.options,[{id:"thinking",value:"max"}]);
  assert.deepEqual(cheapPlan({route:"complex"}).stages.map(s=>s.id),["swe"]);

  assert.throws(()=>cheapPlan({route:"glm"}));
  assert.throws(()=>cheapPlan({route:"glm-omp"}));

  const optPlan=cheapPlan({mode:"optimize",route:undefined});
  assert.equal(optPlan.optimizer.id,"flash");
  assert.equal(optPlan.architect,"swe/flash");
  assert.deepEqual(optPlan.optimizer.model.options,[{id:"reasoning_effort",value:"max"}]);
  assert.deepEqual(optPlan.stages.map(s=>s.id),["flash"]);
  const cheapLeadBrief=buildLeadPlanBrief({...req,mode:"optimize"},optPlan.optimizer,optPlan.maxParallel,{architect:optPlan.architect,stages:optPlan.stages});
  assert.match(cheapLeadBrief,/Global Architect \(swe\/flash\)/);
  assert.match(cheapLeadBrief,/subordinate workers \(flash\)/);
  assert.doesNotMatch(cheapLeadBrief,/\b(carbon|neon|sol|astra|glm)\b/i);

  assert.deepEqual(cheapPlan({mode:"consult",profile:"standard"}).stages.map(s=>s.id),["glm"]);
  assert.deepEqual(cheapPlan({mode:"consult",profile:"glm"}).stages.map(s=>s.id),["glm"]);
  assert.deepEqual(cheapPlan({mode:"consult",profile:"swe"}).stages.map(s=>s.id),["swe"]);
  assert.deepEqual(cheapPlan({mode:"consult",profile:"flash"}).stages.map(s=>s.id),["flash"]);

  const noGates={...cheap,disabled:["neon","carbon","sol","astra"]};
  for(const normalReq of [
    {mode:"execute",route:"routine"},
    {mode:"execute",route:"flash"},
    {mode:"execute",route:"swe"},
    {mode:"execute",route:"complex"},
    {mode:"optimize",route:undefined},
    {mode:"docs",route:"docs"},
    {mode:"docs",route:"docs-advanced"},
    {mode:"consult",profile:"standard"},
    {mode:"consult",profile:"glm"},
    {mode:"consult",profile:"swe"},
    {mode:"consult",profile:"flash"},
    {mode:"review",implementerFamily:"deepseek"},
    {mode:"review",implementerFamily:"devin"}
  ]){
    const p=cheapPlan(normalReq,noGates);
    assert.ok(p.stages.length>=1,"expected stages for "+JSON.stringify(normalReq));
    for(const st of p.stages){
      assert.ok(!["gemini","openai"].includes(st.family),"unexpected gate family "+st.family);
      if(normalReq.mode!=="consult")assert.notEqual(st.family,"glm","glm must be advisor-only, got in "+JSON.stringify(normalReq));
    }
    if(normalReq.mode==="optimize")assert.equal(p.optimizer.family,"deepseek");
  }
  assert.equal(cheapPlan({mode:"docs",route:"docs"}).stages[0].id,"flash");
  assert.equal(cheapPlan({mode:"docs",route:"docs-advanced"}).stages[0].id,"swe");
  assert.equal(cheapPlan({mode:"review",implementerFamily:"devin"}).stages[0].id,"flash");
  assert.equal(cheapPlan({mode:"review",implementerFamily:"deepseek"}).stages[0].id,"swe");
});
test("cheap non-permanent gates preserve consult vs review semantics and lineage checks",()=>{
  assert.deepEqual(cheapPlan({mode:"consult",profile:"gate-planning"}).stages.map(s=>s.id),["neon"]);
  assert.deepEqual(cheapPlan({mode:"execute",route:"gate-planning",readOnly:true}).stages.map(s=>s.id),["neon"]);
  assert.deepEqual(cheapPlan({mode:"execute",route:"gate-rescue"}).stages.map(s=>s.id),["sol"]);
  assert.deepEqual(cheapPlan({mode:"execute",route:"gate-research",readOnly:true}).stages.map(s=>s.id),["sol"]);
  assert.deepEqual(cheapPlan({mode:"consult",profile:"architect"}).stages.map(s=>s.id),["carbon"]);
  assert.deepEqual(cheapPlan({mode:"consult",profile:"extreme"}).stages.map(s=>s.id),["astra"]);
  assert.deepEqual(cheapPlan({mode:"execute",route:"gate-extreme"}).stages.map(s=>s.id),["astra"]);

  const gateRev=cheapPlan({mode:"review",profile:"gate-review",implementerFamily:"deepseek"});
  assert.deepEqual(gateRev.stages.map(s=>s.id),["neon"]);
  assert.deepEqual(gateRev.skipped,[{id:"sol",reason:"single stage mode"}]);
  const gateRevSkipGemini=cheapPlan({mode:"review",profile:"gate-review",implementerFamily:"gemini"});
  assert.deepEqual(gateRevSkipGemini.stages.map(s=>s.id),["sol"]);
  assert.throws(()=>cheapPlan({mode:"review",profile:"missing-gate",implementerFamily:"deepseek"}));
});

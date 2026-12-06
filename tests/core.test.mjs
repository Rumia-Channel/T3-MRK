import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {makePlan,classify,validAdvice,buildBrief,buildDigestBrief,compactResult} from "../src/core.mjs";
const c=JSON.parse(readFileSync(new URL("../config.example.json",import.meta.url),"utf8"));
for(const [id,m] of Object.entries(c.models)){m.instanceId=id==="flash"?"dsh":id==="neon"||id==="hydrogen"?"ag":"omp";m.model=id;}
const req={mode:"execute",route:"routine",project:"p",task:"fix",acceptance:"test",authorized:true,sharedCheckout:true};
const plan=(r={},cfg=c)=>makePlan(cfg,{...req,...r});
test("ordered routine",()=>assert.deepEqual(plan().stages.map(s=>s.id),["flash","swe","sol","astra"]));
test("compactResult strips attempts but keeps digest and chains",()=>{
  const show={run:{status:"completed",version:11,idempotencyKey:"k",result:{status:"candidate",reason:"r",attempts:[{tier:"flash",result:{summary:"x".repeat(5000)}}],chains:[{chain:0,outcome:"candidate"}],digest:{summary:"d",evidence:["e"],remaining:[],changedFiles:[]},skipped:[]}}};
  const out=compactResult(show);
  assert.equal(out.status,"completed");
  assert.equal(out.attemptCount,1);
  assert.equal(out.result.attempts,undefined);
  assert.equal(out.result.digest.summary,"d");
  assert.deepEqual(out.result.chains,[{chain:0,outcome:"candidate"}]);
  assert.ok(JSON.stringify(out).length<2000);
});
test("compactResult tolerates string results and missing result",()=>{
  assert.equal(compactResult({run:{status:"waiting",result:null}}).result,null);
  const embedded=compactResult({run:{status:"completed",result:JSON.stringify({status:"candidate",attempts:[1,2]})}});
  assert.equal(embedded.attemptCount,2);
  assert.equal(compactResult({status:"running"}).status,"running");
});
test("complex starts SWE",()=>assert.equal(plan({route:"complex"}).stages[0].id,"swe"));
test("hard starts Sol",()=>assert.equal(plan({route:"hard"}).stages[0].id,"sol"));
test("max attempts",()=>assert.equal(plan({}, {...c,maxAttempts:1}).stages.length,1));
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
test("unknown reporter rejected",()=>assert.throws(()=>plan({}, {...c,reporter:"missing"})));
test("disabled reporter skipped",()=>assert.equal(plan({}, {...c,disabled:["swe"]}).reporter,null));
test("absent reporter stays null",()=>{const cfg={...c};delete cfg.reporter;assert.equal(plan({},cfg).reporter,null);});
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
test("execute subtasks accepted",()=>assert.doesNotThrow(()=>plan({subtasks:["a","b"]})));
test("readOnly outside execute rejected",()=>assert.throws(()=>plan({mode:"docs",route:"docs",readOnly:true})));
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
test("missing advice array rejected",()=>assert.equal(validAdvice({recommendation:"x",rationale:"y"}),false));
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
test("advisor role injection",()=>assert.match(buildBrief({...req,mode:"consult"},plan().stages[0],null),/STRATEGIC ADVISOR/));
test("documentation role injection",()=>assert.match(buildBrief({...req,mode:"docs",route:"docs"},plan({mode:"docs",route:"docs"}).stages[0],null),/DOCUMENTATION WORKER/));
test("digest brief embeds reports and role",()=>{
  const b=buildDigestBrief("candidate","verify",[{tier:"flash",result:{summary:"s"}}]);
  assert.match(b,/DIGEST REPORTER/);
  assert.match(b,/"summary":"s"/);
  assert.match(b,/candidate/);
});
test("read-only investigation role injection",()=>assert.match(buildBrief({...req,readOnly:true},plan({readOnly:true}).stages[0],null),/READ-ONLY INVESTIGATOR/));
test("implementation role remains default",()=>assert.match(buildBrief(req,plan().stages[0],null),/IMPLEMENTATION WORKER/));
test("handoff",()=>assert.match(buildBrief(req,plan().stages[0],{summary:"previous"}),/previous/));

import {test} from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {cpSync,existsSync,linkSync,mkdirSync,mkdtempSync,readdirSync,readFileSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {dirname,join} from "node:path";
import {fileURLToPath,pathToFileURL} from "node:url";

const root=dirname(dirname(fileURLToPath(import.meta.url)));
const node=process.execPath;

function copyProject(dest){
  mkdirSync(dest,{recursive:true});
  for(const p of ["src","bin","skills","config.example.json","config.cheap.example.json","install.mjs"])cpSync(join(root,p),join(dest,p),{recursive:true});
}

function makeTestConfig(){
  const config=JSON.parse(readFileSync(join(root,"config.example.json"),"utf8"));
  for(const [id,m] of Object.entries(config.models)){
    m.instanceId=id==="flash"?"dsh":id==="carbon"||id==="neon"||id==="hydrogen"?"ag":"omp";
    m.model=id;
  }
  return config;
}

function driveGen(gen){
  let next=gen.next();
  while(!next.done)next=gen.next(next.value);
  return next.value;
}

test("installer installs both t3-mrk and t3-mrk-ex skills and executes 2-tier and 3-tier workflow paths",async()=>{
  const tmp=mkdtempSync(join(tmpdir(),"mrk-install-"));
  try{
    const project=join(tmp,"project");
    copyProject(project);
    const workflowDir=join(tmp,"workflows");
    const skillDir=join(tmp,"agent-skills");
    const secondSkillDir=join(tmp,"gemini-skills");
    const installed=spawnSync(node,[join(project,"install.mjs"),"--workflow-dir",workflowDir,"--skill-dir",skillDir,"--skill-dir",secondSkillDir,"--apply"],{encoding:"utf8"});
    assert.equal(installed.status,0,installed.stderr);

    const workflowPath=join(workflowDir,"t3-mrk.ts");
    assert.equal(existsSync(workflowPath),true);
    assert.equal(existsSync(join(project,"config.json")),true);
    assert.equal(existsSync(join(project,"config.cheap.json")),true);

    const marker="MRK checkout (absolute path): ";
    for(const skillName of ["t3-mrk","t3-mrk-ex","t3-mrk-cheap","t3-mrk-cheap-ex"]){
      const skill=readFileSync(join(skillDir,skillName,"SKILL.md"),"utf8");
      const line=skill.split("\n").find(x=>x.startsWith(marker));
      assert.equal(line!==undefined,true);
      const actual=line.slice(marker.length).replace(/\r$/,"");
      assert.equal(process.platform==="win32"?actual.toLowerCase():actual,process.platform==="win32"?project.toLowerCase():project);
      assert.doesNotMatch(skill,/MRK checkout \(absolute path\): "/);
      assert.equal(readFileSync(join(secondSkillDir,skillName,"SKILL.md"),"utf8"),skill);
    }

    const checkPath=join(tmp,"workflow-check.mjs");
    writeFileSync(checkPath,readFileSync(workflowPath,"utf8"));
    const checked=spawnSync(node,["--check",checkPath],{encoding:"utf8"});
    assert.equal(checked.status,0,checked.stderr);

    const keys=["T3","Effect","Schema"];
    const previous=Object.fromEntries(keys.map(k=>[k,globalThis[k]]));
    const calls=[];
    let handler=()=>{};
    let lastConcurrency=null;
    try{
      globalThis.Schema={Struct:x=>x,Literals:x=>x,String:"string",Boolean:"boolean",Array:x=>x,Json:"json"};
      globalThis.Effect={
        fn:f=>f,
        all:function*(items,opts){
          lastConcurrency=opts?.concurrency??null;
          const out=[];
          for(const it of items)out.push(yield* it);
          return out;
        }
      };
      globalThis.T3={
        workflow:(name,options,body)=>({name,options,body}),
        agent:{try:function*(stepId,spec){calls.push({stepId,spec});return handler(stepId,spec);}},
        title:function*(){return undefined;}
      };
      const loaded=await import(pathToFileURL(checkPath).href);
      assert.equal(loaded.default.name,"t3-mrk");
      assert.equal(loaded.default.options.version,14);
      assert.equal(loaded.default.options.concurrency,8);

      const config={...makeTestConfig(),maxParallel:2};
      const baseReq={mode:"execute",route:"routine",project:"p",task:"fix bug",acceptance:"tests pass",authorized:true,sharedCheckout:true};

      // 1) Compact single-attempt run skips reporter LLM call (direct digest)
      calls.length=0;
      handler=stepId=>({outcome:"done",thread:"th-"+stepId,value:{status:"complete",summary:"fixed cleanly",evidence:["npm test ok"],remaining:[],changedFiles:["src/x.js"]}});
      const singleRes=driveGen(loaded.default.body({config,request:baseReq}));
      assert.equal(singleRes.status,"candidate");
      assert.equal(singleRes.digestMode,"direct");
      assert.equal(singleRes.digest.summary,"fixed cleanly");
      assert.deepEqual(calls.map(c=>c.stepId),["c0-worker-0"]);

      // 2) Multi-attempt escalation calls reporter LLM (reporter digest)
      calls.length=0;
      handler=stepId=>{
        if(stepId==="c0-worker-0")return {outcome:"done",thread:"th-0",value:{status:"retry",summary:"partial",evidence:["failing"],remaining:["edge case"],changedFiles:["src/x.js"]}};
        if(stepId==="c0-worker-1")return {outcome:"done",thread:"th-1",value:{status:"complete",summary:"resolved",evidence:["all green"],remaining:[],changedFiles:["src/x.js"]}};
        return {outcome:"done",thread:"th-digest",value:{status:"complete",summary:"escalated flash->swe and fixed",evidence:["all green"],remaining:[],changedFiles:["src/x.js"]}};
      };
      const escRes=driveGen(loaded.default.body({config,request:baseReq}));
      assert.equal(escRes.status,"candidate");
      assert.equal(escRes.digestMode,"reporter");
      assert.equal(escRes.digestThread,"th-digest");
      assert.deepEqual(calls.map(c=>c.stepId),["c0-worker-0","c0-worker-1","digest"]);

      // 3) Parallel execute chains cap concurrency by maxParallel and invoke reporter
      calls.length=0;
      handler=stepId=>({outcome:"done",thread:"th-"+stepId,value:{status:"complete",summary:"ok "+stepId,evidence:["ev"],remaining:[],changedFiles:[]}});
      const parRes=driveGen(loaded.default.body({config,request:{...baseReq,readOnly:true,subtasks:["a","b","c"]}}));
      assert.equal(parRes.status,"candidate");
      assert.equal(lastConcurrency,2);
      assert.equal(parRes.digestMode,"reporter");
      assert.deepEqual(calls.map(c=>c.stepId),["c0-worker-0","c1-worker-0","c2-worker-0","digest"]);

      // 4) T3-MRK-EX 3-tier optimize mode: Neon plans -> parallel Flash subordinates -> Neon optimizes (lead digest)
      calls.length=0;
      handler=(stepId,spec)=>{
        if(stepId==="lead-plan"){
          assert.equal(spec.model.model,"neon");
          return {outcome:"done",thread:"th-plan",value:{status:"delegate",localPlan:"split lexer and parser cleanly",subordinateReadOnly:false,subtasks:["lexer task","parser task"]}};
        }
        if(stepId==="c0-worker-0"){
          assert.equal(spec.model.model,"flash");
          assert.match(spec.brief,/split lexer and parser cleanly/);
          return {outcome:"done",thread:"th-sub0",value:{status:"complete",summary:"lexer done",evidence:["lexer test ok"],remaining:[],changedFiles:["src/lexer.js"]}};
        }
        if(stepId==="c1-worker-0"){
          assert.equal(spec.model.model,"flash");
          return {outcome:"done",thread:"th-sub1",value:{status:"complete",summary:"parser done",evidence:["parser test ok"],remaining:[],changedFiles:["src/parser.js"]}};
        }
        if(stepId==="lead-optimize"){
          assert.equal(spec.model.model,"neon");
          assert.match(spec.brief,/lexer done/);
          assert.match(spec.brief,/parser done/);
          return {outcome:"done",thread:"th-opt",value:{status:"complete",summary:"harmonized and locally optimized module",evidence:["npm test: all 24 pass"],remaining:[],changedFiles:["src/parser.js","src/index.js"]}};
        }
        throw Error("unexpected step "+stepId);
      };
      const optRes=driveGen(loaded.default.body({config,request:{...baseReq,mode:"optimize",route:undefined}}));
      assert.equal(optRes.status,"candidate");
      assert.equal(optRes.digestMode,"lead");
      assert.equal(optRes.digestThread,"th-opt");
      assert.equal(optRes.leadPlan.tier,"neon");
      assert.deepEqual(optRes.digest.changedFiles,["src/lexer.js","src/parser.js","src/index.js"]);
      assert.deepEqual(calls.map(c=>c.stepId),["lead-plan","c0-worker-0","c1-worker-0","lead-optimize"]);

      // 5) optimize mode with pre-supplied subtasks skips lead-plan; direct status skips subordinates
      calls.length=0;
      handler=stepId=>({outcome:"done",thread:"th-"+stepId,value:{status:"complete",summary:"ok "+stepId,evidence:["ok"],remaining:[],changedFiles:["src/a.js"]}});
      const preSplitRes=driveGen(loaded.default.body({config,request:{...baseReq,mode:"optimize",subtasks:["s1","s2"]}}));
      assert.equal(preSplitRes.status,"candidate");
      assert.deepEqual(calls.map(c=>c.stepId),["c0-worker-0","c1-worker-0","lead-optimize"]);

      calls.length=0;
      handler=stepId=>stepId==="lead-plan"
        ?{outcome:"done",thread:"th-plan",value:{status:"direct",localPlan:"single hot loop",subordinateReadOnly:false,subtasks:[]}}
        :{outcome:"done",thread:"th-opt",value:{status:"complete",summary:"optimized hot loop",evidence:["bench +40%"],remaining:[],changedFiles:["src/hot.js"]}};
      const directOptRes=driveGen(loaded.default.body({config,request:{...baseReq,mode:"optimize"}}));
      assert.equal(directOptRes.status,"candidate");
      assert.deepEqual(calls.map(c=>c.stepId),["lead-plan","lead-optimize"]);

      // 6) CHEAP & CHEAP-EX workflow execution: SWE2 + DeepSeek base (single-stage flash routine, flash->flash optimize, advisor-only glm, isolated swe, no reporter)
      const cheapConfig=JSON.parse(readFileSync(join(project,"config.cheap.json"),"utf8"));
      calls.length=0;
      handler=(stepId,spec)=>{
        if(stepId==="c0-worker-0"){
          assert.equal(spec.model.instanceId,"acpRegistry_deepseek_harness");
          assert.equal(spec.model.model,"[\"mistral-vibe\",\"deepseek-v4-1-flash-1017\"]");
          assert.deepEqual(spec.model.options,[{id:"reasoning_effort",value:"max"}]);
          return {outcome:"done",thread:"th-c0-0",value:{status:"retry",summary:"needs dedicated SWE rescue",evidence:["partial"],remaining:["hard bug"],changedFiles:["src/a.js"]}};
        }
        throw Error("unexpected step "+stepId+" (routine must be single-stage flash: must neither escalate to GLM/SWE nor call reporter)");
      };
      const cheapEscRes=driveGen(loaded.default.body({config:cheapConfig,request:baseReq}));
      assert.equal(cheapEscRes.status,"exhausted");
      assert.equal(cheapEscRes.digest,undefined);
      assert.deepEqual(calls.map(c=>c.stepId),["c0-worker-0"]);

      calls.length=0;
      handler=(stepId,spec)=>{
        assert.equal(spec.model.instanceId,"acpRegistry_oh_my_pi");
        assert.equal(spec.model.model,"devin/swe-2-1");
        assert.deepEqual(spec.model.options,[{id:"thinking",value:"max"}]);
        return {outcome:"done",thread:"th-swe",value:{status:"complete",summary:"fixed race condition",evidence:["src/race.js:18","npm test pass"],remaining:[],changedFiles:["src/race.js"]}};
      };
      const cheapSweRes=driveGen(loaded.default.body({config:cheapConfig,request:{...baseReq,route:"swe"}}));
      assert.equal(cheapSweRes.status,"candidate");
      assert.equal(cheapSweRes.digest,undefined);
      assert.deepEqual(calls.map(c=>c.stepId),["c0-worker-0"]);

      calls.length=0;
      handler=(stepId,spec)=>{
        assert.equal(stepId,"advisor-0");
        assert.equal(spec.model.instanceId,"acpRegistry_deepseek_harness");
        assert.equal(spec.model.model,"[\"mistral-vibe\",\"zai-glm-5-3\"]");
        assert.deepEqual(spec.model.options,[{id:"reasoning_effort",value:"max"}]);
        return {outcome:"done",thread:"th-glm-adv",value:{recommendation:"split parser state",rationale:"avoids lock contention",risks:["api shift"],nextSteps:["extract module"],uncertainties:[]}};
      };
      const cheapConsultRes=driveGen(loaded.default.body({config:cheapConfig,request:{mode:"consult",profile:"standard",project:"p",task:"review architecture",authorized:true,sharedCheckout:true}}));
      assert.equal(cheapConsultRes.status,"advice");
      assert.equal(cheapConsultRes.advice.recommendation,"split parser state");
      assert.deepEqual(calls.map(c=>c.stepId),["advisor-0"]);

      calls.length=0;
      handler=(stepId,spec)=>{
        if(stepId==="lead-plan"){
          assert.equal(spec.model.model,"[\"mistral-vibe\",\"deepseek-v4-1-flash-1017\"]");
          assert.deepEqual(spec.model.options,[{id:"reasoning_effort",value:"max"}]);
          assert.match(spec.brief,/Global Architect \(swe\/flash\)/);
          assert.match(spec.brief,/subordinate workers \(flash\)/);
          assert.doesNotMatch(spec.brief,/Gemini 4 Carbon|Sol\/Astra|\bglm\b/i);
          return {outcome:"done",thread:"th-cplan",value:{status:"delegate",localPlan:"split a and b",subordinateReadOnly:false,subtasks:["part a","part b"]}};
        }
        if(stepId==="c0-worker-0"||stepId==="c1-worker-0"){
          assert.equal(spec.model.model,"[\"mistral-vibe\",\"deepseek-v4-1-flash-1017\"]");
          assert.deepEqual(spec.model.options,[{id:"reasoning_effort",value:"max"}]);
          return {outcome:"done",thread:"th-"+stepId,value:{status:"complete",summary:"done "+stepId,evidence:["src/mod.js:10"],remaining:[],changedFiles:["src/"+stepId+".js"]}};
        }
        if(stepId==="lead-optimize"){
          assert.equal(spec.model.model,"[\"mistral-vibe\",\"deepseek-v4-1-flash-1017\"]");
          assert.deepEqual(spec.model.options,[{id:"reasoning_effort",value:"max"}]);
          return {outcome:"done",thread:"th-copt",value:{status:"complete",summary:"integrated cleanly",evidence:["npm test ok"],remaining:[],changedFiles:["src/c0-worker-0.js","src/c1-worker-0.js"]}};
        }
        throw Error("unexpected step "+stepId);
      };
      const cheapOptRes=driveGen(loaded.default.body({config:cheapConfig,request:{...baseReq,mode:"optimize",route:undefined}}));
      assert.equal(cheapOptRes.status,"candidate");
      assert.equal(cheapOptRes.digest,undefined);
      assert.equal(cheapOptRes.leadPlan.tier,"flash");
      assert.deepEqual(calls.map(c=>c.stepId),["lead-plan","c0-worker-0","c1-worker-0","lead-optimize"]);
    }finally{
      for(const k of keys){
        if(previous[k]===undefined)delete globalThis[k];
        else globalThis[k]=previous[k];
      }
    }
  }finally{
    rmSync(tmp,{recursive:true,force:true});
  }
});

test("installer updates skills, preserves old workflow versions, and prunes on request",()=>{
  const tmp=mkdtempSync(join(tmpdir(),"mrk-upgrade-"));
  try{
    const project=join(tmp,"project");
    copyProject(project);
    const workflowDir=join(tmp,"workflows");
    const skillDir=join(tmp,"agent-skills");
    const run=(extra=[])=>spawnSync(node,[join(project,"install.mjs"),"--workflow-dir",workflowDir,"--skill-dir",skillDir,"--apply",...extra],{encoding:"utf8"});

    const first=run();
    assert.equal(first.status,0,first.stderr);
    const workflowPath=join(workflowDir,"t3-mrk.ts");
    const skillPath=join(skillDir,"t3-mrk","SKILL.md");
    const exSkillPath=join(skillDir,"t3-mrk-ex","SKILL.md");
    const genuineSkill=readFileSync(skillPath,"utf8");
    const genuineExSkill=readFileSync(exSkillPath,"utf8");
    const genuineWorkflow=readFileSync(workflowPath,"utf8");

    writeFileSync(skillPath,genuineSkill+"\nlocal edit\n");
    writeFileSync(exSkillPath,genuineExSkill+"\nlocal ex edit\n");
    const second=run();
    assert.equal(second.status,0,second.stderr);
    assert.match(second.stdout,/UPDATE/);
    assert.equal(readFileSync(skillPath,"utf8"),genuineSkill);
    assert.equal(readFileSync(exSkillPath,"utf8"),genuineExSkill);
    const backups=readdirSync(dirname(skillPath)).filter(x=>x.startsWith("SKILL.md.bak-"));
    assert.equal(backups.length,1);

    writeFileSync(workflowPath,"// old body\n// version: 5\n");
    const third=run();
    assert.equal(third.status,0,third.stderr);
    assert.match(third.stdout,/PRESERVE/);
    assert.equal(readFileSync(join(workflowDir,"t3-mrk-v5.ts"),"utf8"),"// old body\n// version: 5\n");
    assert.equal(readFileSync(workflowPath,"utf8"),genuineWorkflow);

    const pruned=run(["--prune-old"]);
    assert.equal(pruned.status,0,pruned.stderr);
    assert.match(pruned.stdout,/PRUNE/);
    assert.equal(existsSync(join(workflowDir,"t3-mrk-v5.ts")),false);

    const currentVersion=/version:\s*(\d+)/.exec(readFileSync(join(project,"src","workflow.ts"),"utf8"))[1];
    writeFileSync(workflowPath,"// tampered\n// version: "+currentVersion+"\n");
    const fourth=run();
    assert.notEqual(fourth.status,0);
    assert.match(fourth.stderr,/REFUSE/);
    assert.match(fourth.stderr,/Nothing written/);
    assert.equal(readFileSync(workflowPath,"utf8"),"// tampered\n// version: "+currentVersion+"\n");
  }finally{
    rmSync(tmp,{recursive:true,force:true});
  }
});

test("CLI plan (including optimize), run --wait, slice flags, timeout, and Windows .cmd shim handling",()=>{
  const tmp=mkdtempSync(join(tmpdir(),"mrk-cli-"));
  try{
    const config=makeTestConfig();
    const configPath=join(tmp,"config.json");
    writeFileSync(configPath,JSON.stringify(config));

    const request={
      mode:"execute",route:"routine",project:"p",
      task:'fix %TEMP% & check "quotes" | 日本語',
      acceptance:"test",authorized:true,sharedCheckout:true
    };
    const requestPath=join(tmp,"request.json");
    writeFileSync(requestPath,JSON.stringify(request));

    const stateFile=join(tmp,"t3-state.json");
    writeFileSync(stateFile,JSON.stringify({polls:0}));
    const mockMjs=join(tmp,"mock-t3.mjs");
    writeFileSync(mockMjs,`
      import {readFileSync,writeFileSync} from "node:fs";
      const args=process.argv.slice(2);
      const stateFile=${JSON.stringify(stateFile)};
      if(args[0]==="workflow"&&args[1]==="start"){
        const payload=JSON.parse(args[args.indexOf("--input")+1]);
        const key=args[args.indexOf("--key")+1];
        writeFileSync(stateFile,JSON.stringify({polls:0,task:payload.request.task,key}));
        console.log(JSON.stringify({run:{runId:"run-abc",status:"running",version:13,idempotencyKey:key,result:null}}));
      }else if(args[0]==="workflow"&&args[1]==="show"){
        const runId=args[2];
        const st=JSON.parse(readFileSync(stateFile,"utf8"));
        st.polls++;
        writeFileSync(stateFile,JSON.stringify(st));
        if(runId==="run-slow"){
          console.log(JSON.stringify({run:{runId,status:"running",version:13,result:null}}));
        }else if(st.polls<2){
          console.log(JSON.stringify({run:{runId,status:"running",version:13,result:null}}));
        }else{
          console.log(JSON.stringify({run:{runId,status:"completed",version:13,idempotencyKey:st.key,result:{
            status:"candidate",reason:"verify",
            chains:[{chain:0,outcome:"candidate"}],
            digest:{status:"complete",summary:"verified: "+st.task,evidence:["ok"],remaining:[],changedFiles:["a.js"]},
            attempts:[{chain:0,tier:"flash",result:{status:"complete",summary:"raw attempt",evidence:["ok"],remaining:[],changedFiles:["a.js"]}}],
            skipped:[]
          }}}));
        }
      }
    `);

    let t3Bin=mockMjs;
    if(process.platform==="win32"){
      const shimCmd=join(tmp,"mock t3.cmd");
      writeFileSync(shimCmd,`@echo off\r\n"${node}" "${mockMjs}" %*\r\n`);
      t3Bin=shimCmd;
    }

    const baseEnv={...process.env,MRK_CONFIG:configPath,T3_BIN:t3Bin,MRK_POLL_MS:"20"};

    const planned=spawnSync(node,[join(root,"bin","mrk.mjs"),"plan",requestPath],{encoding:"utf8",env:baseEnv});
    assert.equal(planned.status,0,planned.stderr);
    const plan=JSON.parse(planned.stdout);
    assert.deepEqual(plan.stages.map(s=>s.id),["flash","swe","sol","astra"]);
    assert.deepEqual(plan.skipped,[]);

    // CLI plan for optimize mode outputs optimizer + subordinate stages, and fails if optimizer disabled
    const optRequestPath=join(tmp,"opt-request.json");
    writeFileSync(optRequestPath,JSON.stringify({...request,mode:"optimize",route:undefined}));
    const optPlanned=spawnSync(node,[join(root,"bin","mrk.mjs"),"plan",optRequestPath],{encoding:"utf8",env:baseEnv});
    assert.equal(optPlanned.status,0,optPlanned.stderr);
    const optPlan=JSON.parse(optPlanned.stdout);
    assert.equal(optPlan.optimizer.id,"neon");
    assert.deepEqual(optPlan.stages.map(s=>s.id),["flash","swe","sol","astra"]);

    const disabledOptConfigPath=join(tmp,"config-no-opt.json");
    writeFileSync(disabledOptConfigPath,JSON.stringify({...config,disabled:["neon"]}));
    const optDisabled=spawnSync(node,[join(root,"bin","mrk.mjs"),"plan",optRequestPath],{encoding:"utf8",env:{...baseEnv,MRK_CONFIG:disabledOptConfigPath}});
    assert.notEqual(optDisabled.status,0);
    assert.match(optDisabled.stderr,/No eligible target/);

    // run --wait starts via .cmd/mjs shim, preserves special chars, polls and outputs compact JSON
    const ranWait=spawnSync(node,[join(root,"bin","mrk.mjs"),"run",requestPath,"key-1","--wait"],{encoding:"utf8",env:baseEnv});
    assert.equal(ranWait.status,0,ranWait.stderr);
    const waitOut=JSON.parse(ranWait.stdout);
    assert.equal(waitOut.runId,"run-abc");
    assert.equal(waitOut.status,"completed");
    assert.equal(waitOut.attemptCount,1);
    assert.equal(waitOut.result.attempts,undefined);
    assert.equal(waitOut.result.digest.summary,"verified: "+request.task);

    // result --attempt -1 and --chain 0 slice without --full or jq
    const slicedAttempt=spawnSync(node,[join(root,"bin","mrk.mjs"),"result","run-abc","--attempt","-1"],{encoding:"utf8",env:baseEnv});
    assert.equal(slicedAttempt.status,0,slicedAttempt.stderr);
    assert.equal(JSON.parse(slicedAttempt.stdout).attempt.result.summary,"raw attempt");

    const slicedChain=spawnSync(node,[join(root,"bin","mrk.mjs"),"result","run-abc","--chain","0"],{encoding:"utf8",env:baseEnv});
    assert.equal(slicedChain.status,0,slicedChain.stderr);
    assert.equal(JSON.parse(slicedChain.stdout).attempts.length,1);

    // wait positional [minutes] timeout exits with code 3
    const timedOut=spawnSync(node,[join(root,"bin","mrk.mjs"),"wait","run-slow","0.0005"],{encoding:"utf8",env:baseEnv});
    assert.equal(timedOut.status,3,timedOut.stderr);
    assert.equal(JSON.parse(timedOut.stdout).status,"timeout-waiting");

    if(process.platform==="win32"){
      // T3 Desktop launcher .cmd unwrap + Scoop stale version -> current fallback
      const scoopCur=join(tmp,"scoop","t3code","current");
      mkdirSync(join(scoopCur,"resources"),{recursive:true});
      const fakeExe=join(scoopCur,"T3 Code (Beta).exe");
      try{linkSync(node,fakeExe);}catch{cpSync(node,fakeExe);}
      const fakeBin=join(scoopCur,"resources","bin.mjs");
      cpSync(mockMjs,fakeBin);
      const staleLauncher=join(tmp,"stale-t3.cmd");
      writeFileSync(staleLauncher,[
        "@echo off",
        'set "T3CODE_HOME='+join(tmp,"t3home")+'"',
        'set "ELECTRON_RUN_AS_NODE=1"',
        '"'+join(tmp,"scoop","t3code","0.1.13","T3 Code (Beta).exe")+'" "'+join(tmp,"scoop","t3code","0.1.13","resources","bin.mjs")+'" %*',
        ""
      ].join("\r\n"));
      const unwrapped=spawnSync(node,[join(root,"bin","mrk.mjs"),"run",requestPath,"key-scoop","--wait"],{
        encoding:"utf8",
        env:{...baseEnv,T3_BIN:staleLauncher}
      });
      assert.equal(unwrapped.status,0,unwrapped.stderr);
      assert.equal(JSON.parse(unwrapped.stdout).result.digest.summary,"verified: "+request.task);
    }

    const docsRequestPath=join(tmp,"docs-request.json");
    writeFileSync(docsRequestPath,JSON.stringify({...request,mode:"docs",route:"docs",task:"document"}));
    const docsPlanned=spawnSync(node,[join(root,"bin","mrk.mjs"),"plan",docsRequestPath],{encoding:"utf8",env:baseEnv});
    assert.equal(docsPlanned.status,0,docsPlanned.stderr);
    assert.deepEqual(JSON.parse(docsPlanned.stdout).stages.map(s=>s.id),["hydrogen","neon"]);

    const inspectRequestPath=join(tmp,"inspect-request.json");
    writeFileSync(inspectRequestPath,JSON.stringify({...request,task:"investigate",readOnly:true}));
    const inspectPlanned=spawnSync(node,[join(root,"bin","mrk.mjs"),"plan",inspectRequestPath],{encoding:"utf8",env:baseEnv});
    assert.equal(inspectPlanned.status,0,inspectPlanned.stderr);
    assert.equal(JSON.parse(inspectPlanned.stdout).stages[0].id,"flash");

    // --config flag overrides MRK_CONFIG (works in both leading and trailing positions) to select config.cheap.example.json
    const cheapCfgPath=join(root,"config.cheap.example.json");
    const cheapTrailing=spawnSync(node,[join(root,"bin","mrk.mjs"),"plan",requestPath,"--config",cheapCfgPath],{encoding:"utf8",env:baseEnv});
    assert.equal(cheapTrailing.status,0,cheapTrailing.stderr);
    const cheapTrailingPlan=JSON.parse(cheapTrailing.stdout);
    assert.deepEqual(cheapTrailingPlan.stages.map(s=>s.id),["flash"]);
    assert.equal(cheapTrailingPlan.reporter,null);
    assert.deepEqual(cheapTrailingPlan.stages[0].model.options,[{id:"reasoning_effort",value:"max"}]);

    const cheapLeading=spawnSync(node,[join(root,"bin","mrk.mjs"),"--config",cheapCfgPath,"plan",optRequestPath],{encoding:"utf8",env:baseEnv});
    assert.equal(cheapLeading.status,0,cheapLeading.stderr);
    const cheapLeadingPlan=JSON.parse(cheapLeading.stdout);
    assert.equal(cheapLeadingPlan.optimizer.id,"flash");
    assert.deepEqual(cheapLeadingPlan.stages.map(s=>s.id),["flash"]);
  }finally{
    rmSync(tmp,{recursive:true,force:true});
  }
});

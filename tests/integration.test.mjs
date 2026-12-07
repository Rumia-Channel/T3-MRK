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
  for(const p of ["src","bin","skills","config.example.json","install.mjs"])cpSync(join(root,p),join(dest,p),{recursive:true});
}

function makeTestConfig(){
  const config=JSON.parse(readFileSync(join(root,"config.example.json"),"utf8"));
  for(const [id,m] of Object.entries(config.models)){
    m.instanceId=id==="flash"?"dsh":id==="neon"||id==="hydrogen"?"ag":"omp";
    m.model=id;
  }
  return config;
}

function driveGen(gen){
  let next=gen.next();
  while(!next.done)next=gen.next(next.value);
  return next.value;
}

test("installer writes parseable workflow, executes smart digest paths, and installs raw skill path",async()=>{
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

    const skill=readFileSync(join(skillDir,"t3-mrk","SKILL.md"),"utf8");
    const marker="MRK checkout (absolute path): ";
    const line=skill.split("\n").find(x=>x.startsWith(marker));
    assert.equal(line!==undefined,true);
    const actual=line.slice(marker.length).replace(/\r$/,"");
    assert.equal(process.platform==="win32"?actual.toLowerCase():actual,process.platform==="win32"?project.toLowerCase():project);
    assert.doesNotMatch(skill,/MRK checkout \(absolute path\): "/);
    assert.equal(readFileSync(join(secondSkillDir,"t3-mrk","SKILL.md"),"utf8"),skill);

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
      globalThis.Schema={Struct:x=>x,Literals:x=>x,String:"string",Array:x=>x,Json:"json"};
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
      assert.equal(loaded.default.options.version,12);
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

      // 3) Parallel chains cap concurrency by maxParallel and invoke reporter
      calls.length=0;
      handler=stepId=>({outcome:"done",thread:"th-"+stepId,value:{status:"complete",summary:"ok "+stepId,evidence:["ev"],remaining:[],changedFiles:[]}});
      const parRes=driveGen(loaded.default.body({config,request:{...baseReq,readOnly:true,subtasks:["a","b","c"]}}));
      assert.equal(parRes.status,"candidate");
      assert.equal(lastConcurrency,2);
      assert.equal(parRes.digestMode,"reporter");
      assert.deepEqual(calls.map(c=>c.stepId),["c0-worker-0","c1-worker-0","c2-worker-0","digest"]);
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
    const genuineSkill=readFileSync(skillPath,"utf8");
    const genuineWorkflow=readFileSync(workflowPath,"utf8");

    writeFileSync(skillPath,genuineSkill+"\nlocal edit\n");
    const second=run();
    assert.equal(second.status,0,second.stderr);
    assert.match(second.stdout,/UPDATE/);
    assert.equal(readFileSync(skillPath,"utf8"),genuineSkill);
    const backups=readdirSync(dirname(skillPath)).filter(x=>x.startsWith("SKILL.md.bak-"));
    assert.equal(backups.length,1);
    assert.match(readFileSync(join(dirname(skillPath),backups[0]),"utf8"),/local edit/);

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

test("CLI plan, run --wait, slice flags, timeout, and Windows .cmd shim handling",()=>{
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
        console.log(JSON.stringify({run:{runId:"run-abc",status:"running",version:12,idempotencyKey:key,result:null}}));
      }else if(args[0]==="workflow"&&args[1]==="show"){
        const runId=args[2];
        const st=JSON.parse(readFileSync(stateFile,"utf8"));
        st.polls++;
        writeFileSync(stateFile,JSON.stringify(st));
        if(runId==="run-slow"){
          console.log(JSON.stringify({run:{runId,status:"running",version:12,result:null}}));
        }else if(st.polls<2){
          console.log(JSON.stringify({run:{runId,status:"running",version:12,result:null}}));
        }else{
          console.log(JSON.stringify({run:{runId,status:"completed",version:12,idempotencyKey:st.key,result:{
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
  }finally{
    rmSync(tmp,{recursive:true,force:true});
  }
});

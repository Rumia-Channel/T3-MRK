import {test} from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {cpSync,existsSync,mkdirSync,mkdtempSync,readdirSync,readFileSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {dirname,join} from "node:path";
import {fileURLToPath,pathToFileURL} from "node:url";

const root=dirname(dirname(fileURLToPath(import.meta.url)));
const node=process.execPath;

function copyProject(dest){
  mkdirSync(dest,{recursive:true});
  for(const p of ["src","bin","skills","config.example.json","install.mjs"])cpSync(join(root,p),join(dest,p),{recursive:true});
}

test("installer writes parseable workflow, config, and raw skill path",async()=>{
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
    try{
      globalThis.Schema={Struct:x=>x,Literals:x=>x,String:"string",Array:x=>x,Json:"json"};
      globalThis.Effect={fn:f=>f};
      globalThis.T3={workflow:(name,options,body)=>({name,options,body}),agent:{try:()=>undefined},title:()=>undefined};
      const loaded=await import(pathToFileURL(checkPath).href);
      assert.equal(loaded.default.name,"t3-mrk");
      assert.equal(loaded.default.options.version,11);
      assert.equal(loaded.default.options.concurrency,8);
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

test("installer updates skills and preserves old workflow versions",()=>{
  const tmp=mkdtempSync(join(tmpdir(),"mrk-upgrade-"));
  try{
    const project=join(tmp,"project");
    copyProject(project);
    const workflowDir=join(tmp,"workflows");
    const skillDir=join(tmp,"agent-skills");
    const run=()=>spawnSync(node,[join(project,"install.mjs"),"--workflow-dir",workflowDir,"--skill-dir",skillDir,"--apply"],{encoding:"utf8"});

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

test("CLI plan validates config and emits selected stages",()=>{
  const tmp=mkdtempSync(join(tmpdir(),"mrk-cli-"));
  try{
    const config=JSON.parse(readFileSync(join(root,"config.example.json"),"utf8"));
    for(const [id,m] of Object.entries(config.models)){
      m.instanceId=id==="flash"?"dsh":id==="neon"||id==="hydrogen"?"ag":"omp";
      m.model=id;
    }
    const configPath=join(tmp,"config.json");
    writeFileSync(configPath,JSON.stringify(config));

    const request={
      mode:"execute",route:"routine",project:"p",task:"fix",acceptance:"test",
      authorized:true,sharedCheckout:true
    };
    const requestPath=join(tmp,"request.json");
    writeFileSync(requestPath,JSON.stringify(request));

    const planned=spawnSync(node,[join(root,"bin","mrk.mjs"),"plan",requestPath],{
      encoding:"utf8",
      env:{...process.env,MRK_CONFIG:configPath}
    });
    assert.equal(planned.status,0,planned.stderr);
    const plan=JSON.parse(planned.stdout);
    assert.deepEqual(plan.stages.map(s=>s.id),["flash","swe","sol","astra"]);
    assert.deepEqual(plan.skipped,[]);

    const docsRequestPath=join(tmp,"docs-request.json");
    writeFileSync(docsRequestPath,JSON.stringify({...request,mode:"docs",route:"docs",task:"document"}));
    const docsPlanned=spawnSync(node,[join(root,"bin","mrk.mjs"),"plan",docsRequestPath],{
      encoding:"utf8",
      env:{...process.env,MRK_CONFIG:configPath}
    });
    assert.equal(docsPlanned.status,0,docsPlanned.stderr);
    assert.deepEqual(JSON.parse(docsPlanned.stdout).stages.map(s=>s.id),["hydrogen","neon"]);

    const inspectRequestPath=join(tmp,"inspect-request.json");
    writeFileSync(inspectRequestPath,JSON.stringify({...request,task:"investigate",readOnly:true}));
    const inspectPlanned=spawnSync(node,[join(root,"bin","mrk.mjs"),"plan",inspectRequestPath],{
      encoding:"utf8",
      env:{...process.env,MRK_CONFIG:configPath}
    });
    assert.equal(inspectPlanned.status,0,inspectPlanned.stderr);
    assert.equal(JSON.parse(inspectPlanned.stdout).stages[0].id,"flash");
  }finally{
    rmSync(tmp,{recursive:true,force:true});
  }
});

import {test} from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {cpSync,existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {dirname,join} from "node:path";
import {fileURLToPath} from "node:url";

const root=dirname(dirname(fileURLToPath(import.meta.url)));
const node=process.execPath;

function copyProject(dest){
  mkdirSync(dest,{recursive:true});
  for(const p of ["src","bin","skills","config.example.json","install.mjs"])cpSync(join(root,p),join(dest,p),{recursive:true});
}

test("installer writes parseable workflow, config, and raw skill path",()=>{
  const tmp=mkdtempSync(join(tmpdir(),"mrk-install-"));
  try{
    const project=join(tmp,"project");
    copyProject(project);
    const workflowDir=join(tmp,"workflows");
    const skillDir=join(tmp,"agent-skills");
    const installed=spawnSync(node,[join(project,"install.mjs"),"--workflow-dir",workflowDir,"--skill-dir",skillDir,"--apply"],{encoding:"utf8"});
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

    const checkPath=join(tmp,"workflow-check.mjs");
    writeFileSync(checkPath,readFileSync(workflowPath,"utf8"));
    const checked=spawnSync(node,["--check",checkPath],{encoding:"utf8"});
    assert.equal(checked.status,0,checked.stderr);
  }finally{
    rmSync(tmp,{recursive:true,force:true});
  }
});

test("CLI plan validates config and emits selected stages",()=>{
  const tmp=mkdtempSync(join(tmpdir(),"mrk-cli-"));
  try{
    const config=JSON.parse(readFileSync(join(root,"config.example.json"),"utf8"));
    for(const [id,m] of Object.entries(config.models)){
      m.instanceId=id==="flash"?"dsh":id==="neon"?"ag":"omp";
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
  }finally{
    rmSync(tmp,{recursive:true,force:true});
  }
});

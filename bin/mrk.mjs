import {readFileSync} from "node:fs";
import {dirname,join} from "node:path";
import {fileURLToPath} from "node:url";
import {spawnSync} from "node:child_process";
import {makePlan} from "../src/core.mjs";
const root=dirname(dirname(fileURLToPath(import.meta.url)));
try{
  const [command,file,key]=process.argv.slice(2);
  if(!["plan","input","run"].includes(command)||!file||(command==="run"&&!key))throw Error("Usage: node bin/mrk.mjs plan|input|run request.json [unique-key for run]");
  const read=p=>JSON.parse(readFileSync(p,"utf8"));
  const config=read(process.env.MRK_CONFIG??join(root,"config.json")),request=read(file);
  const plan=makePlan(config,request);
  if(!plan.stages.length)throw Error("No eligible target");
  if(command==="plan")console.log(JSON.stringify(plan,null,2));
  else if(command==="input")console.log(JSON.stringify({config,request}));
  else {
    const r=spawnSync(process.env.T3_BIN??"t3",["workflow","start","t3-mrk","--input",JSON.stringify({config,request}),"--key",key,"--json"],{stdio:"inherit",shell:false});
    if(r.error)throw r.error;
    process.exitCode=r.status??1;
  }
}catch(e){console.error("MRK:",e.message);process.exitCode=1;}

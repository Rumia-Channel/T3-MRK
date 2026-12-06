import {readFileSync} from "node:fs";
import {dirname,join} from "node:path";
import {fileURLToPath} from "node:url";
import {spawnSync} from "node:child_process";
import {makePlan,compactResult} from "../src/core.mjs";
const root=dirname(dirname(fileURLToPath(import.meta.url)));
const T3=process.env.T3_BIN??"t3";
// Windows cannot spawn .cmd shims without a shell; the arguments here are
// controlled tokens (run ids are hex), never user text.
const shell=process.platform==="win32";
function t3(args){
  const r=spawnSync(T3,args,{shell,encoding:"utf8",maxBuffer:64*1024*1024});
  if(r.error)throw r.error;
  if(r.status!==0)throw Error("t3 "+args[0]+" "+(args[1]??"")+" failed: "+(r.stderr||"").slice(0,300));
  return r.stdout;
}
function show(runId){
  if(!/^[A-Za-z0-9-]+$/.test(runId??""))throw Error("invalid run id");
  return JSON.parse(t3(["workflow","show",runId,"--json"]));
}
try{
  const [command,file,key]=process.argv.slice(2);
  if(command==="result"||command==="wait"){
    if(!file)throw Error("Usage: node bin/mrk.mjs result <run-id> [--full] | wait <run-id> [minutes] [--full]");
    const full=process.argv.includes("--full");
    if(command==="result"){
      const raw=show(file);
      console.log(JSON.stringify(full?raw:compactResult(raw)));
    }else{
      const minutes=Number(process.argv.find((x,i)=>i>2&&process.argv[i-1]==="--timeout"))||20;
      const deadline=Date.now()+minutes*60000;
      for(;;){
        const raw=show(file);
        const status=raw?.run?.status??raw?.status;
        if(status!=="running"&&status!=="waiting"){
          console.log(JSON.stringify(full?raw:compactResult(raw)));
          process.exitCode=status==="completed"?0:2;
          break;
        }
        if(Date.now()>deadline){
          console.log(JSON.stringify({status:"timeout-waiting",runId:file,note:"still running; call wait again"}));
          process.exitCode=3;
          break;
        }
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,15000);
      }
    }
    process.exit();
  }
  if(!["plan","input","run"].includes(command)||!file||(command==="run"&&!key))throw Error("Usage: node bin/mrk.mjs plan|input|run request.json [unique-key for run] | result|wait <run-id>");
  const read=p=>JSON.parse(readFileSync(p,"utf8"));
  const config=read(process.env.MRK_CONFIG??join(root,"config.json")),request=read(file);
  const plan=makePlan(config,request);
  if(!plan.stages.length)throw Error("No eligible target");
  if(command==="plan")console.log(JSON.stringify(plan,null,2));
  else if(command==="input")console.log(JSON.stringify({config,request}));
  else {
    const r=spawnSync(T3,["workflow","start","t3-mrk","--input",JSON.stringify({config,request}),"--key",key,"--json"],{stdio:"inherit",shell:false});
    if(r.error)throw r.error;
    process.exitCode=r.status??1;
  }
}catch(e){console.error("MRK:",e.message);process.exitCode=1;}

import {existsSync,readFileSync} from "node:fs";
import {dirname,join} from "node:path";
import {fileURLToPath} from "node:url";
import {spawnSync} from "node:child_process";
import {makePlan,compactResult,sliceResult,safeJsonArg} from "../src/core.mjs";

const root=dirname(dirname(fileURLToPath(import.meta.url)));
const T3=process.env.T3_BIN??"t3";
const isWin=process.platform==="win32";

let cachedLauncher=null;
function resolveLauncher(){
  if(cachedLauncher)return cachedLauncher;
  let bin=T3;
  if(/\.(mjs|cjs|js)$/i.test(bin)){
    return cachedLauncher={kind:"node",cmd:process.execPath,prefix:[bin],env:null};
  }
  if(isWin&&!existsSync(bin)){
    const w=spawnSync("where.exe",[bin],{encoding:"utf8",shell:false});
    if(w.status===0&&w.stdout){
      const hits=w.stdout.split(/\r?\n/).map(x=>x.trim()).filter(x=>x&&existsSync(x));
      bin=hits.find(x=>/\.(exe|com)$/i.test(x))??hits[0]??bin;
    }
  }
  if(isWin&&/\.(cmd|bat)$/i.test(bin)&&existsSync(bin)){
    const body=readFileSync(bin,"utf8");
    const m=/^"([^"]+\.exe)"\s+"([^"]+\.mjs)"\s+%\*\s*$/im.exec(body);
    if(m&&/ELECTRON_RUN_AS_NODE=1/i.test(body)){
      let [,exe,mjs]=m;
      if(!existsSync(exe)||!existsSync(mjs)){
        const swap=p=>p.replace(/([\\/])[^\\/]+([\\/](?:T3 Code[^\\/]*\.exe|resources[\\/]))/i,"$1current$2");
        const altExe=swap(exe),altMjs=swap(mjs);
        if(existsSync(altExe)&&existsSync(altMjs)){exe=altExe;mjs=altMjs;}
      }
      if(existsSync(exe)&&existsSync(mjs)){
        const home=/set\s+"T3CODE_HOME=([^"]+)"/i.exec(body)?.[1];
        const env={
          ...process.env,
          ELECTRON_RUN_AS_NODE:"1",
          T3CODE_DESKTOP_CLI_LAUNCHER:"1",
          ...(home&&!process.env.T3CODE_HOME?{T3CODE_HOME:home}:{})
        };
        return cachedLauncher={kind:"direct",cmd:exe,prefix:[mjs],env};
      }
    }
    return cachedLauncher={kind:"cmd",cmd:bin,prefix:[],env:null};
  }
  return cachedLauncher={kind:"direct",cmd:bin,prefix:[],env:null};
}

const quoteCmd=a=>{
  const s=String(a);
  if(!s.length)return '""';
  if(!/[\s"]/u.test(s))return s;
  return '"'+s.replace(/(\\*)"/g,'$1$1\\"').replace(/(\\+)$/,"$1$1")+'"';
};

function spawnT3(args,{inherit=false}={}){
  const l=resolveLauncher();
  const fullArgs=[...l.prefix,...args];
  const baseOpts=inherit
    ?{stdio:"inherit",env:l.env??process.env}
    :{encoding:"utf8",maxBuffer:64*1024*1024,env:l.env??process.env};
  if(l.kind==="cmd"){
    const cmdLine='"'+quoteCmd(l.cmd)+(fullArgs.length?" "+fullArgs.map(quoteCmd).join(" "):"")+'"';
    return spawnSync(process.env.ComSpec||"cmd.exe",["/d","/s","/c",cmdLine],{...baseOpts,shell:false,windowsVerbatimArguments:true});
  }
  return spawnSync(l.cmd,fullArgs,{...baseOpts,shell:false});
}

function t3(args){
  const r=spawnT3(args);
  if(r.error)throw r.error;
  if(r.status!==0)throw Error("t3 "+args[0]+" "+(args[1]??"")+" failed: "+(r.stderr||r.stdout||"").slice(0,300));
  return r.stdout;
}

function show(runId){
  if(!/^[A-Za-z0-9_-]+$/.test(runId??""))throw Error("invalid run id");
  return JSON.parse(t3(["workflow","show",runId,"--json"]));
}

function flagValue(argv,name){
  const i=argv.indexOf(name);
  if(i<0)return undefined;
  if(i+1>=argv.length)throw Error(name+" requires a value");
  return argv[i+1];
}

function parseIntFlag(argv,name){
  const raw=flagValue(argv,name);
  if(raw===undefined)return undefined;
  const n=Number(raw);
  if(!Number.isInteger(n))throw Error(name+" requires an integer");
  return n;
}

function parseTimeoutMinutes(argv,positionalValue){
  const explicit=flagValue(argv,"--timeout");
  if(explicit!==undefined){
    const n=Number(explicit);
    if(!Number.isFinite(n)||n<=0)throw Error("--timeout requires a positive number of minutes");
    return n;
  }
  if(positionalValue!==undefined){
    const n=Number(positionalValue);
    if(!Number.isFinite(n)||n<=0)throw Error("wait minutes must be a positive number");
    return n;
  }
  return 20;
}

function formatRunOutput(raw,{full,attempt,chain}){
  if(full)return raw;
  if(attempt!==undefined||chain!==undefined)return sliceResult(raw,{attempt,chain});
  return compactResult(raw);
}

const POLL_STEPS=[2000,3000,5000,8000,12000,15000];
const sleepBuf=new Int32Array(new SharedArrayBuffer(4));

function waitLoop(runId,{initial=null,minutes=20,full=false,attempt,chain}={}){
  const deadline=Date.now()+minutes*60000;
  const envPoll=process.env.MRK_POLL_MS?Number(process.env.MRK_POLL_MS):null;
  for(let step=0;;step++){
    const raw=step===0&&initial?initial:show(runId);
    const status=raw?.run?.status??raw?.status;
    if(status!=="running"&&status!=="waiting"){
      console.log(JSON.stringify(formatRunOutput(raw,{full,attempt,chain})));
      process.exitCode=status==="completed"?0:2;
      return;
    }
    const remainingMs=deadline-Date.now();
    if(remainingMs<=0){
      console.log(JSON.stringify({status:"timeout-waiting",runId,note:"still running; call wait again"}));
      process.exitCode=3;
      return;
    }
    const delay=envPoll&&envPoll>0?envPoll:POLL_STEPS[Math.min(step,POLL_STEPS.length-1)];
    Atomics.wait(sleepBuf,0,0,Math.min(delay,remainingMs));
  }
}

const USAGE="Usage: node bin/mrk.mjs [--config <config.json>] plan|input <request.json> | run <request.json> <unique-key> [--wait] [--timeout <min>] [--full] | result <run-id> [--full|--attempt <n>|--chain <n>] | wait <run-id> [minutes] [--timeout <min>] [--full|--attempt <n>|--chain <n>]";

const VALUE_FLAGS=new Set(["--config","--timeout","--attempt","--chain"]);
const BOOL_FLAGS=new Set(["--wait","--full"]);

try{
  const argv=process.argv.slice(2);
  const full=argv.includes("--full");
  const attempt=parseIntFlag(argv,"--attempt");
  const chain=parseIntFlag(argv,"--chain");
  const cfgPath=flagValue(argv,"--config");
  const positionals=[];
  for(let i=0;i<argv.length;i++){
    if(VALUE_FLAGS.has(argv[i])){
      if(i+1>=argv.length)throw Error(argv[i]+" requires a value");
      i++;
      continue;
    }
    if(BOOL_FLAGS.has(argv[i]))continue;
    if(argv[i].startsWith("--"))throw Error(USAGE);
    positionals.push(argv[i]);
  }
  const [command,file,key]=positionals;

  if(command==="result"||command==="wait"){
    if(!file)throw Error(USAGE);
    if(command==="result"){
      console.log(JSON.stringify(formatRunOutput(show(file),{full,attempt,chain})));
    }else{
      const minutes=parseTimeoutMinutes(argv,positionals[2]);
      waitLoop(file,{minutes,full,attempt,chain});
    }
  }else if(command==="plan"||command==="input"||command==="run"){
    if(!file||(command==="run"&&!key))throw Error(USAGE);
    const read=p=>JSON.parse(readFileSync(p,"utf8"));
    const config=read(cfgPath??process.env.MRK_CONFIG??join(root,"config.json")),request=read(file);
    const plan=makePlan(config,request);
    if(!plan.stages.length||(request.mode==="optimize"&&!plan.optimizer))throw Error("No eligible target");
    if(command==="plan")console.log(JSON.stringify(plan,null,2));
    else if(command==="input")console.log(JSON.stringify({config,request}));
    else if(argv.includes("--wait")){
      const minutes=parseTimeoutMinutes(argv,undefined);
      const started=JSON.parse(t3(["workflow","start","t3-mrk","--input",safeJsonArg({config,request}),"--key",key,"--json"]));
      const runId=started?.run?.runId??started?.runId??started?.id;
      if(!runId)throw Error("workflow start did not return a runId");
      waitLoop(runId,{initial:started,minutes,full,attempt,chain});
    }else{
      const r=spawnT3(["workflow","start","t3-mrk","--input",safeJsonArg({config,request}),"--key",key,"--json"],{inherit:true});
      if(r.error)throw r.error;
      process.exitCode=r.status??1;
    }
  }else{
    throw Error(USAGE);
  }
}catch(e){console.error("MRK:",e.message);process.exitCode=1;}

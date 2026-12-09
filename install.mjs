import {readFileSync,writeFileSync,copyFileSync,mkdirSync,readdirSync,rmSync,existsSync} from "node:fs";
import {resolve,dirname,join} from "node:path";
import {homedir} from "node:os";
import {fileURLToPath} from "node:url";
const root=dirname(fileURLToPath(import.meta.url));
const args=process.argv.slice(2);
const option=k=>{const i=args.indexOf(k);if(i<0)return undefined;if(!args[i+1]||args[i+1].startsWith("--"))throw Error(k+" needs a path");return args[i+1];};
const options=k=>args.flatMap((x,i)=>{
  if(x!==k)return [];
  if(!args[i+1]||args[i+1].startsWith("--"))throw Error(k+" needs a path");
  return [args[i+1]];
});
const configuredDir=process.env.T3CODE_WORKFLOWS;
const dir=resolve(option("--workflow-dir")??(configuredDir?.trim()?configuredDir:undefined)??join(homedir(),".t3","workflows"));
const skillDirs=new Set(options("--skill-dir").map(x=>resolve(x)));
if(args.includes("--provider-skills"))for(const x of [join(homedir(),".agents","skills"),join(homedir(),".gemini","config","skills")])skillDirs.add(x);
const apply=args.includes("--apply");
const pruneOld=args.includes("--prune-old");
const read=p=>readFileSync(join(root,p),"utf8");

const targets=[{path:join(dir,"t3-mrk.ts"),data:read("src/core.mjs")+"\n"+read("src/workflow.ts"),kind:"workflow"}];
for(const skill of skillDirs){
  for(const name of ["t3-mrk","t3-mrk-ex","t3-mrk-cheap","t3-mrk-cheap-ex"]){
    targets.push({path:join(skill,name,"SKILL.md"),data:read("skills/"+name+"/SKILL.md").replaceAll("MRK_ROOT_PLACEHOLDER",()=>root),kind:"skill"});
  }
}
for(const [cfg,example] of [["config.json","config.example.json"],["config.cheap.json","config.cheap.example.json"]]){
  const p=join(root,cfg);
  if(!existsSync(p))targets.push({path:p,data:read(example),kind:"config"});
}

const stamp=new Date().toISOString().replace(/[-:]/g,"").replace(/\.\d+Z$/,"Z");
const versionOf=data=>{const m=/version:\s*(\d+)/.exec(data);return m?Number(m[1]):null;};

// Plan everything before writing anything: a REFUSE anywhere aborts the whole
// install, so a partial update never leaves the workflow and skills inconsistent.
const plans=[];
const problems=[];
for(const t of targets){
  if(!existsSync(t.path)){plans.push({...t,action:"create"});continue;}
  const current=readFileSync(t.path,"utf8");
  if(current===t.data){plans.push({...t,action:"keep"});continue;}
  if(t.kind==="skill"){
    // Skill files are deterministic regenerations from this checkout; overwriting
    // loses nothing, but keep a timestamped backup in case of local edits.
    plans.push({...t,action:"update",backup:t.path+".bak-"+stamp});
    continue;
  }
  if(t.kind==="workflow"){
    const oldV=versionOf(current),newV=versionOf(t.data);
    if(oldV===null||newV===null){
      problems.push(t.path+": existing file differs and a workflow version cannot be parsed; resolve manually, keeping the old body available for unfinished runs");
      continue;
    }
    if(oldV===newV){
      problems.push(t.path+": existing file differs but both declare version "+oldV+"; bump the workflow version in src/workflow.ts or resolve manually (unfinished runs need the exact old body)");
      continue;
    }
    // Unfinished runs of the old version need its exact body under some file in
    // the workflows directory, so preserve it as a versioned sibling first.
    const preserve=join(dir,"t3-mrk-v"+oldV+".ts");
    if(existsSync(preserve)&&readFileSync(preserve,"utf8")!==current){
      problems.push(t.path+": cannot preserve the old body, "+preserve+" already exists with different content; resolve manually");
      continue;
    }
    plans.push({...t,action:"replace",preserve});
    continue;
  }
  problems.push(t.path+": existing file differs; refusing to overwrite");
}

const preservedExisting=existsSync(dir)?readdirSync(dir).filter(x=>/^t3-mrk-v\d+\.ts$/.test(x)).map(x=>join(dir,x)):[];
const newlyPreserved=new Set(plans.filter(p=>p.preserve).map(p=>p.preserve));
const prunable=pruneOld?preservedExisting.filter(p=>!newlyPreserved.has(p)):[];

for(const p of plans){
  if(p.action==="create")console.log("CREATE",p.path);
  else if(p.action==="keep")console.log("KEEP",p.path);
  else if(p.action==="update")console.log("UPDATE",p.path,"(backup:",p.backup+")");
  else if(p.action==="replace")console.log("PRESERVE",p.path,"->",p.preserve,"then REPLACE");
}
for(const p of prunable)console.log("PRUNE",p);
if(problems.length){
  for(const x of problems)console.error("REFUSE",x);
  console.error("Nothing written.");
  process.exit(1);
}
if(apply){
  for(const p of plans){
    if(p.action==="keep")continue;
    mkdirSync(dirname(p.path),{recursive:true});
    if(p.action==="update")copyFileSync(p.path,p.backup);
    if(p.action==="replace"&&!existsSync(p.preserve))copyFileSync(p.path,p.preserve);
    writeFileSync(p.path,p.data);
  }
  for(const p of prunable)rmSync(p,{force:true});
}
if(!pruneOld&&preservedExisting.length)console.log("NOTE",preservedExisting.length,"preserved t3-mrk-v*.ts file(s) present; pass --prune-old once all older runs have finished.");
console.log(apply?"Installed. Enable T3 Workflows in Settings > Labs.":"Preview only; add --apply.");

import {readFileSync,writeFileSync,mkdirSync,existsSync} from "node:fs";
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
const read=p=>readFileSync(join(root,p),"utf8");
const files=new Map([[join(dir,"t3-mrk.ts"),read("src/core.mjs")+"\n"+read("src/workflow.ts")]]);
for(const skill of skillDirs)files.set(join(skill,"t3-mrk","SKILL.md"),read("skills/t3-mrk/SKILL.md").replaceAll("MRK_ROOT_PLACEHOLDER",()=>root));
const config=join(root,"config.json");
if(!existsSync(config))files.set(config,read("config.example.json"));
for(const [path,data] of files){
  if(existsSync(path)&&readFileSync(path,"utf8")!==data)throw Error("Refusing to overwrite "+path+"; back up and move it first. Keep active workflow versions available.");
  console.log(existsSync(path)?"KEEP":"CREATE",path);
}
if(apply)for(const [path,data] of files){if(existsSync(path))continue;mkdirSync(dirname(path),{recursive:true});writeFileSync(path,data,{flag:"wx"});}
console.log(apply?"Installed. Enable T3 Workflows in Settings > Labs.":"Preview only; add --apply.");

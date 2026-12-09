// Built by install.mjs: pure core is prepended. No T3/Effect imports.
const { workflow, agent, title } = T3;
const Outcome = Schema.Struct({
  status: Schema.Literals(["complete","retry","blocked"]),
  summary: Schema.String,
  evidence: Schema.Array(Schema.String),
  remaining: Schema.Array(Schema.String),
  changedFiles: Schema.Array(Schema.String)
});
const Advice = Schema.Struct({
  recommendation: Schema.String, rationale: Schema.String,
  risks: Schema.Array(Schema.String), nextSteps: Schema.Array(Schema.String),
  uncertainties: Schema.Array(Schema.String)
});
const LeadPlan = Schema.Struct({
  status: Schema.Literals(["delegate","direct","blocked"]),
  localPlan: Schema.String,
  subordinateReadOnly: Schema.Boolean,
  subtasks: Schema.Array(Schema.String)
});
export default workflow("t3-mrk", {
  version: 14, concurrency: 8, resumeAfter: [],
  payload: Schema.Struct({config:Schema.Json,request:Schema.Json})
}, Effect.fn(function* (payload) {
  const req = payload.request;
  let plan;
  try { plan = makePlan(payload.config, req); }
  catch(e) { return {status:"blocked",reason:String(e),thread:null,attempts:[],skipped:[]}; }
  yield* title("MRK: "+req.mode+" "+req.task.slice(0,120));
  const finish=function*(result){
    if(plan.reporter&&req.digest!==false&&result.attempts.length){
      if(canDirectDigest(result.attempts)){
        const last=result.attempts[result.attempts.length-1];
        const v=last.result;
        const files=last.role==="optimizer"&&req.readOnly!==true
          ?Array.from(new Set(result.attempts.flatMap(x=>Array.isArray(x?.result?.changedFiles)?x.result.changedFiles:[])))
          :v.changedFiles;
        return {...result,digest:{status:v.status,summary:v.summary,evidence:v.evidence,remaining:v.remaining,changedFiles:files},digestThread:last.role==="optimizer"?last.thread??null:null,digestMode:last.role==="optimizer"?"lead":"direct"};
      }
      const a=yield* agent.try("digest",{project:req.project,model:plan.reporter.model,workspace:{type:"root"},brief:buildDigestBrief(result.status,result.reason,result.attempts),timeout:"15 minutes",title:"MRK digest / "+plan.reporter.id,returns:Outcome});
      const v=a.outcome==="done"?a.value:null;
      if(v&&nonblank(v.summary)&&validLists(v,["evidence","remaining","changedFiles"]))return {...result,digest:v,digestThread:a.thread??null,digestMode:"reporter"};
      return {...result,digest:null};
    }
    return result;
  };

  if(req.mode==="consult"){
    if(!plan.stages.length)return yield* finish({status:"blocked",reason:"No eligible target",thread:null,attempts:[],skipped:plan.skipped});
    const stage=plan.stages[0];
    const a=yield* agent.try("advisor-0",{
      project:req.project, model:stage.model, workspace:{type:"root"},
      brief:buildBrief(req,stage,null), timeout:"30 minutes",
      title:"MRK consult / "+stage.id, returns:Advice
    });
    if(a.outcome!=="done")return yield* finish({status:"blocked",reason:a.reason,thread:a.thread??null,attempts:[],skipped:plan.skipped});
    if(!validAdvice(a.value))return yield* finish({status:"blocked",reason:"Invalid advice",thread:a.thread??null,attempts:[],skipped:plan.skipped});
    return yield* finish({status:"advice",model:stage.model,thread:a.thread,advice:a.value,attempts:[],skipped:plan.skipped});
  }

  const runChain=Effect.fn(function*(ci,subtask,baseReq,totalParts){
    const isPar=totalParts>1;
    const chainReq=subtask===null?baseReq:{...baseReq,task:subtask};
    const chainAttempts=[];
    let handoff=null;
    for(const [i,stage] of plan.stages.entries()){
      const a=yield* agent.try("c"+ci+"-worker-"+i,{
        project:baseReq.project, model:stage.model, workspace:{type:"root"},
        brief:buildBrief(chainReq,stage,handoff,isPar?{index:ci+1,total:totalParts,overallTask:req.task}:null),
        timeout:"30 minutes",
        title:"MRK "+req.mode+" / "+stage.id+(isPar?" #"+(ci+1):""),
        returns:Outcome
      });
      if(a.outcome!=="done")return {outcome:"blocked",reason:a.reason,thread:a.thread??null,attempts:chainAttempts};
      const action=classify(a.value,baseReq);
      handoff={tier:stage.id,family:stage.family,result:a.value};
      chainAttempts.push({...handoff,model:stage.model,thread:a.thread,chain:ci});
      if(action==="stop")return {outcome:"blocked",reason:"Blocked or invalid result; inspect before retry",thread:a.thread??null,attempts:chainAttempts};
      if(baseReq.mode==="review"&&action==="candidate")return {outcome:"review_candidate",reason:"Parent must evaluate findings",thread:a.thread,attempts:chainAttempts};
      if(baseReq.mode==="review")return {outcome:"review_incomplete",reason:"Reviewer reported incomplete work or insufficient evidence",thread:a.thread,attempts:chainAttempts};
      if(action==="candidate")return {outcome:"candidate",reason:"Parent must verify actual diff and tests",thread:a.thread,attempts:chainAttempts};
    }
    return {outcome:plan.stages.length?"exhausted":"blocked",reason:plan.stages.length?"Configured stages exhausted":"No eligible target",thread:chainAttempts.length?chainAttempts[chainAttempts.length-1].thread:null,attempts:chainAttempts};
  });

  if(req.mode==="optimize"){
    if(!plan.optimizer)return yield* finish({status:"blocked",reason:"No eligible optimizer",thread:null,attempts:[],skipped:plan.skipped});
    let subtasks=Array.isArray(req.subtasks)&&req.subtasks.length?req.subtasks:null;
    let subReadOnly=req.readOnly===true;
    let localPlan="";
    let leadPlanMeta=null;
    if(!subtasks){
      const lp=yield* agent.try("lead-plan",{
        project:req.project, model:plan.optimizer.model, workspace:{type:"root"},
        brief:buildLeadPlanBrief(req,plan.optimizer,plan.maxParallel,{architect:plan.architect,stages:plan.stages}),
        timeout:"20 minutes",
        title:"MRK-EX plan / "+plan.optimizer.id,
        returns:LeadPlan
      });
      if(lp.outcome!=="done")return yield* finish({status:"blocked",reason:lp.reason,thread:lp.thread??null,attempts:[],skipped:plan.skipped});
      if(!validLeadPlan(lp.value))return yield* finish({status:"blocked",reason:"Invalid optimizer lead plan",thread:lp.thread??null,attempts:[],skipped:plan.skipped});
      localPlan=lp.value.localPlan;
      leadPlanMeta={tier:plan.optimizer.id,status:lp.value.status,localPlan,subtaskCount:lp.value.subtasks.length,thread:lp.thread??null};
      if(lp.value.status==="blocked")return yield* finish({status:"blocked",reason:"Optimizer lead blocked",thread:lp.thread??null,leadPlan:leadPlanMeta,attempts:[],skipped:plan.skipped});
      if(lp.value.status==="delegate"){
        subtasks=lp.value.subtasks;
        subReadOnly=req.readOnly===true?true:lp.value.subordinateReadOnly===true;
      }
    }
    let chains=null;
    const attempts=[];
    if(subtasks&&subtasks.length){
      if(!plan.stages.length)return yield* finish({status:"blocked",reason:"No eligible subordinate target",thread:null,...(leadPlanMeta?{leadPlan:leadPlanMeta}:{}),attempts:[],skipped:plan.skipped});
      const subContext=[req.context,nonblank(localPlan)?"Local Optimization Lead ("+plan.optimizer.id+") plan:\n"+localPlan:""].filter(nonblank).join("\n\n");
      const subReq={...req,mode:"execute",readOnly:subReadOnly,context:subContext};
      const ran=subtasks.length>1
        ?yield* Effect.all(subtasks.map((t,ci)=>runChain(ci,t,subReq,subtasks.length)),{concurrency:Math.min(subtasks.length,plan.maxParallel)})
        :[yield* runChain(0,subtasks[0],subReq,1)];
      attempts.push(...ran.flatMap(c=>c.attempts));
      chains=ran.map((c,ci)=>({chain:ci,outcome:c.outcome,reason:c.reason,thread:c.thread}));
      if(ran.some(c=>c.outcome==="blocked")){
        return yield* finish({status:"blocked",reason:"One or more subordinate chains blocked; inspect before retry",thread:null,...(leadPlanMeta?{leadPlan:leadPlanMeta}:{}),chains,attempts,skipped:plan.skipped});
      }
    }
    const opt=yield* agent.try("lead-optimize",{
      project:req.project, model:plan.optimizer.model, workspace:{type:"root"},
      brief:buildLeadOptimizeBrief(req,plan.optimizer,localPlan,attempts),
      timeout:"30 minutes",
      title:"MRK-EX optimize / "+plan.optimizer.id,
      returns:Outcome
    });
    const baseExtra={...(leadPlanMeta?{leadPlan:leadPlanMeta}:{}),...(chains?{chains}:{}),skipped:plan.skipped};
    if(opt.outcome!=="done")return yield* finish({status:"blocked",reason:opt.reason,thread:opt.thread??null,attempts,...baseExtra});
    const action=classify(opt.value,req);
    attempts.push({tier:plan.optimizer.id,family:plan.optimizer.family,role:"optimizer",model:plan.optimizer.model,thread:opt.thread,result:opt.value});
    if(action==="stop")return yield* finish({status:"blocked",reason:"Optimizer blocked or invalid result; inspect before retry",thread:opt.thread??null,attempts,...baseExtra});
    if(action==="candidate")return yield* finish({status:"candidate",reason:"Global architect must verify integration diff and tests",thread:opt.thread,attempts,...baseExtra});
    return yield* finish({status:"incomplete",reason:"Local optimizer reported remaining work or insufficient evidence",thread:opt.thread,attempts,...baseExtra});
  }

  const parts=Array.isArray(req.subtasks)&&req.subtasks.length?req.subtasks:[null];
  const parallel=parts.length>1;
  const chains=parallel
    ? yield* Effect.all(parts.map((t,ci)=>runChain(ci,t,req,parts.length)),{concurrency:Math.min(parts.length,plan.maxParallel)})
    : [yield* runChain(0,null,req,1)];

  const attempts=chains.flatMap(c=>c.attempts);
  if(!parallel){
    const c=chains[0];
    return yield* finish({status:c.outcome==="candidate"?"candidate":c.outcome,reason:c.reason,thread:c.thread,attempts:c.attempts,skipped:plan.skipped});
  }
  const allCandidate=chains.every(c=>c.outcome==="candidate");
  const anyBlocked=chains.some(c=>c.outcome==="blocked");
  const status=allCandidate?"candidate":anyBlocked?"blocked":"exhausted";
  const reason=allCandidate?"Parent must verify actual diff and tests":anyBlocked?"One or more parallel chains blocked; inspect before retry":"One or more parallel chains exhausted their stages";
  return yield* finish({status,reason,thread:null,attempts,chains:chains.map((c,ci)=>({chain:ci,outcome:c.outcome,reason:c.reason,thread:c.thread})),skipped:plan.skipped});
}));

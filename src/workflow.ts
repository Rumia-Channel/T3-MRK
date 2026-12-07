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
export default workflow("t3-mrk", {
  version: 12, concurrency: 8, resumeAfter: [],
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
        const v=result.attempts[0].result;
        return {...result,digest:{status:v.status,summary:v.summary,evidence:v.evidence,remaining:v.remaining,changedFiles:v.changedFiles},digestThread:null,digestMode:"direct"};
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

  const parts=Array.isArray(req.subtasks)&&req.subtasks.length?req.subtasks:[null];
  const parallel=parts.length>1;
  const runChain=Effect.fn(function*(ci,subtask){
    const chainReq=subtask===null?req:{...req,task:subtask};
    const chainAttempts=[];
    let handoff=null;
    for(const [i,stage] of plan.stages.entries()){
      const a=yield* agent.try("c"+ci+"-worker-"+i,{
        project:req.project, model:stage.model, workspace:{type:"root"},
        brief:buildBrief(chainReq,stage,handoff,parallel?{index:ci+1,total:parts.length,overallTask:req.task}:null),
        timeout:"30 minutes",
        title:"MRK "+req.mode+" / "+stage.id+(parallel?" #"+(ci+1):""),
        returns:Outcome
      });
      if(a.outcome!=="done")return {outcome:"blocked",reason:a.reason,thread:a.thread??null,attempts:chainAttempts};
      const action=classify(a.value,req);
      handoff={tier:stage.id,family:stage.family,result:a.value};
      chainAttempts.push({...handoff,model:stage.model,thread:a.thread,chain:ci});
      if(action==="stop")return {outcome:"blocked",reason:"Blocked or invalid result; inspect before retry",thread:a.thread??null,attempts:chainAttempts};
      if(req.mode==="review"&&action==="candidate")return {outcome:"review_candidate",reason:"Parent must evaluate findings",thread:a.thread,attempts:chainAttempts};
      if(req.mode==="review")return {outcome:"review_incomplete",reason:"Reviewer reported incomplete work or insufficient evidence",thread:a.thread,attempts:chainAttempts};
      if(action==="candidate")return {outcome:"candidate",reason:"Parent must verify actual diff and tests",thread:a.thread,attempts:chainAttempts};
    }
    return {outcome:plan.stages.length?"exhausted":"blocked",reason:plan.stages.length?"Configured stages exhausted":"No eligible target",thread:chainAttempts.length?chainAttempts[chainAttempts.length-1].thread:null,attempts:chainAttempts};
  });

  const chains=parallel
    ? yield* Effect.all(parts.map((t,ci)=>runChain(ci,t)),{concurrency:Math.min(parts.length,plan.maxParallel)})
    : [yield* runChain(0,null)];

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

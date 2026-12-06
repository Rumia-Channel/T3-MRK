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
  version: 8, concurrency: 1, resumeAfter: [],
  payload: Schema.Struct({config:Schema.Json,request:Schema.Json})
}, Effect.fn(function* (payload) {
  const req = payload.request;
  let plan;
  try { plan = makePlan(payload.config, req); }
  catch(e) { return {status:"blocked",reason:String(e),thread:null,attempts:[],skipped:[]}; }
  yield* title("MRK: "+req.mode+" "+req.task.slice(0,120));
  const attempts = [];
  let handoff = null;
  const finish=function*(result){
    if(plan.reporter&&req.digest!==false&&result.attempts.length){
      const a=yield* agent.try("digest",{project:req.project,model:plan.reporter.model,workspace:{type:"root"},brief:buildDigestBrief(result.status,result.reason,result.attempts),timeout:"30 minutes",title:"MRK digest / "+plan.reporter.id});
      const v=a.outcome==="done"?a.value:null;
      if(v&&nonblank(v.summary)&&validLists(v,["evidence","remaining","changedFiles"]))return {...result,digest:v,digestThread:a.thread??null};
      return {...result,digest:null};
    }
    return result;
  };
  for (const [i,stage] of plan.stages.entries()) {
    const common = {
      project:req.project, model:stage.model, workspace:{type:"root"},
      brief:buildBrief(req,stage,handoff), timeout:"30 minutes",
      title:"MRK "+req.mode+" / "+stage.id
    };
    if(req.mode==="consult"){
      const a=yield* agent.try("advisor-"+i,{...common,returns:Advice});
      if(a.outcome!=="done")return yield* finish({status:"blocked",reason:a.reason,thread:a.thread??null,attempts,skipped:plan.skipped});
      if(!validAdvice(a.value))return yield* finish({status:"blocked",reason:"Invalid advice",thread:a.thread??null,attempts,skipped:plan.skipped});
      return yield* finish({status:"advice",model:stage.model,thread:a.thread,advice:a.value,attempts,skipped:plan.skipped});
    }
    const a=yield* agent.try("worker-"+i,{...common,returns:Outcome});
    if(a.outcome!=="done")return yield* finish({status:"blocked",reason:a.reason,thread:a.thread??null,attempts,skipped:plan.skipped});
    const action=classify(a.value,req);
    handoff={tier:stage.id,family:stage.family,result:a.value};
    attempts.push({...handoff,model:stage.model,thread:a.thread});
    if(action==="stop")return yield* finish({status:"blocked",reason:"Blocked or invalid result; inspect before retry",thread:a.thread??null,attempts,skipped:plan.skipped});
    if(req.mode==="review"&&action==="candidate")return yield* finish({status:"review_candidate",reason:"Parent must evaluate findings",thread:a.thread,attempts,skipped:plan.skipped});
    if(req.mode==="review")return yield* finish({status:"review_incomplete",reason:"Reviewer reported incomplete work or insufficient evidence",thread:a.thread,attempts,skipped:plan.skipped});
    if(action==="candidate")return yield* finish({status:"candidate",reason:"Parent must verify actual diff and tests",thread:a.thread,attempts,skipped:plan.skipped});
  }
  return yield* finish({status:plan.stages.length?"exhausted":"blocked",reason:plan.stages.length?"Configured stages exhausted":"No eligible target",thread:attempts.length?attempts[attempts.length-1].thread:null,attempts,skipped:plan.skipped});
}));

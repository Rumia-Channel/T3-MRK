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
  version: 1, concurrency: 1, resumeAfter: [],
  payload: Schema.Struct({config:Schema.Json,request:Schema.Json})
}, Effect.fn(function* (payload) {
  const req = payload.request;
  let plan;
  try { plan = makePlan(payload.config, req); }
  catch(e) { return {status:"blocked",reason:String(e),attempts:[]}; }
  yield* title("MRK: "+req.mode+" "+req.task.slice(0,120));
  const attempts = [];
  let handoff = null;
  for (const [i,stage] of plan.stages.entries()) {
    const common = {
      project:req.project, model:stage.model, workspace:{type:"root"},
      brief:buildBrief(req,stage,handoff), timeout:"30 minutes",
      title:"MRK "+req.mode+" / "+stage.id
    };
    if(req.mode==="consult"){
      const a=yield* agent.try("advisor-"+i,{...common,returns:Advice});
      if(a.outcome!=="done")return {status:"blocked",reason:a.reason,attempts,skipped:plan.skipped};
      if(!nonblank(a.value.recommendation,5000)||!nonblank(a.value.rationale,5000))return {status:"blocked",reason:"Invalid advice",attempts,skipped:plan.skipped};
      return {status:"advice",model:stage.model,thread:a.thread,advice:a.value,skipped:plan.skipped};
    }
    const a=yield* agent.try("worker-"+i,{...common,returns:Outcome});
    if(a.outcome!=="done")return {status:"blocked",reason:a.reason,thread:a.thread??null,attempts,skipped:plan.skipped};
    const action=classify(a.value);
    handoff={tier:stage.id,family:stage.family,model:stage.model,thread:a.thread,result:a.value};
    attempts.push(handoff);
    if(action==="stop")return {status:"blocked",reason:"Blocked or invalid result; inspect before retry",attempts,skipped:plan.skipped};
    if(req.mode==="review")return {status:"review_candidate",reason:"Parent must evaluate findings",attempts,skipped:plan.skipped};
    if(action==="candidate")return {status:"candidate",reason:"Parent must verify actual diff and tests",attempts,skipped:plan.skipped};
  }
  return {status:plan.stages.length?"exhausted":"blocked",reason:plan.stages.length?"Configured stages exhausted":"No eligible target",attempts,skipped:plan.skipped};
}));

---
name: t3-mrk
description: Coordinate the operator's configured T3 Code multi-harness workers, strategic advisors and independent reviews. Use for substantial bounded coding work, difficult strategy decisions and cross-model verification.
---

# T3-MRK coordinator

MRK checkout (absolute path): MRK_ROOT_PLACEHOLDER

You are the decision maker when explicitly acting as coordinator (normally Antigravity/Neon). A delegated child or workflow worker is NOT a coordinator; if your assignment identifies you as a child, obey that role and never launch MRK. Handle simple questions directly. Use exact configured provider/model IDs from config.json in the checkout. Do not guess or switch the parent model. The operator must set these IDs using the actual T3 catalog (orchestrator_capabilities); do not change them silently.

For important strategy, consult standard (SWE); reserve extreme (Astra) for exceptional uncertainty. Advice is not implementation; no automatic escalation. For implementation choose routine, complex, hard, extreme. For documentation use mode docs with route docs (general documentation, Hydrogen first) or docs-advanced (advanced or creative writing, Neon first); these are configurable logical routes, not hard requirements. For review use review and pass the actual implementer's configured family. Do not assume same-provider and same-model-family are equivalent. Do not delegate confidential data without explicit authorization.

Ask for explicit authorization for the provider set and shared project checkout before executing any mode; never set the authorization flags by yourself. Every mode attaches the agent to the project root checkout, and prompt-only restrictions are not enforcement. Verify that the project root in T3 is the intended checkout, not a different parent worktree; use a dedicated project/branch if necessary. Do not run overlapping writers. Construct a request JSON file using the examples; use an operator-approved location outside version control. Run node <MRK checkout>/bin/mrk.mjs plan <request-file> first and inspect the exact targets. Then run node <MRK checkout>/bin/mrk.mjs run <request-file> <unique-task-key>. Reuse the same key only for retrying the same start, not for new work. The CLI starts a durable run; it does not mean work completed. Inspect via t3 workflow show <run-id> --json or the T3 Workflows page. If still running, tell the operator where to view it; do not start another chain. Never automatically resume a blocked, paused, cancelled or exhausted run. Respect permissions and do not bypass pending approvals. Use the advice or candidate result only as unverified input; inspect the actual diff and test evidence before claiming completion.

Consultation and reviewer constraints are prompt policies, not a security boundary. Do not send sensitive context. Remove temporary request files when appropriate, but do not claim workflow records are erased.

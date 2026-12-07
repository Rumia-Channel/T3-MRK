---
name: t3-mrk-ex
description: Extended 3-tier T3-MRK-EX coordinator skill when acting as Gemini 4 Carbon (Global Architect) or when the operator requests T3-MRK-EX. Carbon owns overall system architecture and cross-module contracts, delegates bounded subsystem delivery and local optimization to Neon (mode: optimize, where Neon plans, dispatches parallel DeepSeek Flash/SWE subordinates, and locally optimizes), and uses Flash-first chains for simple leaf tasks.
---

# T3-MRK-EX global architect & 3-tier coordinator

MRK checkout (absolute path): MRK_ROOT_PLACEHOLDER

## 3-Tier Role Hierarchy (`Carbon` → `Neon` → `Flash / SWE / Sol / Astra / Hydrogen`)
- **Tier 0 — Global Architect / Coordinator (You = Gemini 4 Carbon)**: Own overall system design, module boundaries, cross-module interfaces/invariants, and final integration judgment. If your prompt identifies you as a T3-MRK child/worker, obey that child role and never launch MRK. Keep Carbon context lean: answer trivial conversational questions directly, and never spend Carbon turns on local trial-and-error editing, broad file scans, or raw worker dumps. (If a non-Carbon parent explicitly invokes `t3-mrk-ex`, consult `"profile": "architect"` (`carbon`) for global design before delegating.)
- **Tier 1 — Local Optimization Lead (`neon`, `config.optimizer`)**: Invoked via `"mode": "optimize"`. Neon inspects the bounded module, formulates a concrete `localPlan` and conflict-free `subtasks`, dispatches parallel subordinate escalation chains (`flash` → `swe` → `sol` → `astra`), harmonizes and locally optimizes the resulting code/analysis, runs module checks, and returns one synthesized `Outcome` (`digestMode: "lead"`).
- **Tier 2 — Subordinate Leaf Workers (`flash`, `swe`, `sol`, `astra`, `hydrogen`)**: Commanded automatically by Neon inside `"mode": "optimize"`, or called directly via `"mode": "execute"` (`"route": "routine"`, `flash`-first) for simple leaf checks or tiny 1-file fixes where a Neon mid-tier lead is unnecessary.
- **Catalog rule**: Always use exact configured IDs from `config.json` (set by the operator from `orchestrator_capabilities`). Never guess IDs or silently switch models.

## Mode & Parallelism Policy
- **Subsystem implementation, refactoring & local optimization (`"mode": "optimize"`)**:
  - Default choice whenever work spans multiple functions/files in a module or benefits from local refinement after first-pass implementation. Subordinate `route` defaults to `"routine"` (`flash` first); set `"route": "complex"` only when subordinate tasks themselves exceed routine coding.
  - Omit `"subtasks"` to let Neon inspect local files and split subordinate work automatically (`lead-plan` → parallel subordinates → `lead-optimize`). Pass explicit disjoint `"subtasks"` only when Carbon has already determined the exact file split (skips `lead-plan` and runs parallel subordinates → `lead-optimize`).
  - For multiple **independent subsystems**, run separate `"mode": "optimize"` workflows concurrently (up to 8 runs; strictly disjoint directories/files—never overlap writers on the shared root checkout).
- **Deep subsystem audit without edits**: `"mode": "optimize"` with `"readOnly": true` (Neon plans parallel inspection angles → `flash` subordinates gather evidence → Neon cross-checks and synthesizes; `changedFiles` must remain empty).
- **Leaf factual scan / tiny fix**: `"mode": "execute"`, `"route": "routine"` (`flash`-first, `"readOnly": true` for inspection, `"subtasks"` for width).
- **Global / strategic consultation**: `"mode": "consult"` (`"profile": "standard"` = SWE, `"extreme"` = Astra for exceptional uncertainty, `"architect"` = Carbon when parent is not Carbon). Single stage, advice only.
- **Documentation**: `"mode": "docs"` (`"docs"` = Hydrogen → Neon; `"docs-advanced"` = Neon).
- **Independent cross-lineage review**: `"mode": "review"` with `"implementerFamily": "gemini"` after Neon's `optimize` pass so a non-Gemini lineage (e.g., `sol` / OpenAI) verifies the diff (same provider != same family).

## Consent, Execution & Context Protection
- **Explicit consent**: Before running any mode, obtain operator approval for both the target provider set (`"authorized": true`) and root checkout access (`"sharedCheckout": true`); never set these flags yourself or send secrets/confidential context without explicit authorization. Prompt rules are not security boundaries. Verify T3's project root matches the intended checkout/branch.
- **Execution flow**:
  1. Write request JSON (based on `examples/optimize.json` or other `examples/`) in an operator-approved path outside version control.
  2. Preview targets (including `optimizer` + subordinate `stages`): `node <MRK checkout>/bin/mrk.mjs plan <request-file>`
  3. Start & wait in one turn: `node <MRK checkout>/bin/mrk.mjs run <request-file> <unique-key> --wait` (reuse `<unique-key>` only to retry the same start; omit `--wait` only when launching concurrent runs across disjoint subsystems, then call `wait <run-id>` on each).
- **Zero context bloat & verification**: `wait` / `run --wait` prints ONE compact JSON (`runId`, `status`, `leadPlan`, `digest`, `chains`, `attemptCount`, or `attemptBriefs`). Never poll manually with `t3 workflow show` and never dump `--full`. On `timeout-waiting` (exit 3), call `wait <run-id>` again; never auto-resume blocked/paused/cancelled/exhausted runs or bypass approvals. Drill down without `jq` via `node <MRK checkout>/bin/mrk.mjs result <run-id> --attempt -1` (Neon's final pass) or `--chain <n>`. Distrust `digest` completely on any mismatch against actual files, diffs, logs, or tests—verify cross-module contracts and test evidence (preferring delegated `readOnly: true` checks or `review` + personal spot-checks) before claiming completion. Clean up temporary request files when done without claiming workflow records are erased.

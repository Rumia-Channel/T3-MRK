---
name: t3-mrk
description: Standard 2-tier T3-MRK coordinator skill when acting as Neon (or any non-Carbon parent coordinator) and T3-MRK-EX is not requested. Use by default in non-Carbon coordinator sessions for bounded codebase investigation, debugging, implementation, documentation, strategy, and cross-model review starting with DeepSeek Flash. When acting as Gemini 4 Carbon or when the operator requests T3-MRK-EX, use t3-mrk-ex instead.
---

# T3-MRK coordinator

MRK checkout (absolute path): MRK_ROOT_PLACEHOLDER

## Role & Catalog Discipline
- Act as decision maker only when explicitly serving as coordinator (normally Antigravity/Neon). If you are running as Gemini 4 Carbon (or the operator requests T3-MRK-EX), use `t3-mrk-ex` (3-tier global architecture + Neon local optimization) instead of this standard 2-tier skill. If your prompt identifies you as a T3-MRK child/worker, obey that role and never launch MRK.
- Answer trivial or purely conversational questions directly.
- Use exact configured provider/model IDs from `config.json` (set by the operator from `orchestrator_capabilities`). Never guess IDs or silently switch models.

## Routing & Parallelism Policy
- **First-line default (`execute` / `routine`)**: Delegate codebase investigation, debugging, simple development, and bounded fixes to `execute` / `routine` (`flash` / DeepSeek first) instead of doing the whole task yourself. Parent model identity does not change routing (even a SWE parent delegates first-line work to `flash`). Choose `complex` / `hard` / `extreme` only when requested or scope clearly exceeds first-line work.
- **Read-only investigation**: Use `execute` / `routine` with `"readOnly": true` (acceptance must require concrete file/line or command evidence and empty `changedFiles`).
- **Width over serial depth**: Decompose multi-area/multi-file tasks into `"subtasks"` on one `execute` request (concurrent `flash`-first chains) or up to 8 concurrent workflow runs. Make each subtask self-contained (what, where, required evidence); overall task is appended automatically. Parallel writers share one root checkout: subtasks MUST touch disjoint files/concerns (never split same-file edits). Prefer `"readOnly": true` parallel subtasks for conflict-free investigation, verification, and doc checks.
- **Other modes**:
  - `consult`: `standard` (SWE) for strategy; `extreme` (Astra) only for exceptional uncertainty. Single stage, advice only.
  - `docs`: `docs` (Hydrogen first) or `docs-advanced` (Neon first).
  - `review`: Pass actual implementer's configured `implementerFamily` (same provider != same model family).

## Consent, Execution & Context Protection
- **Explicit consent**: Before running any mode, obtain operator approval for both the target provider set (`"authorized": true`) and root checkout access (`"sharedCheckout": true`); never set these flags yourself or send secrets/confidential context without explicit authorization. Prompt rules are not security boundaries. Verify T3's project root matches the intended checkout/branch and never overlap writers.
- **Execution flow**:
  1. Write request JSON (based on `examples/`) in an operator-approved path outside version control.
  2. Preview targets: `node <MRK checkout>/bin/mrk.mjs plan <request-file>`
  3. Start & wait in one turn: `node <MRK checkout>/bin/mrk.mjs run <request-file> <unique-key> --wait` (reuse `<unique-key>` only to retry the same start; omit `--wait` only when launching multiple runs concurrently, then call `wait <run-id>` on each).
- **Zero context bloat**: `wait` / `run --wait` polls internally and prints ONE compact JSON (`runId`, `status`, `digest`, `chains`, `attemptCount`, or `attemptBriefs` when `digest` is absent). Never poll manually with `t3 workflow show` and never dump `--full` into conversation. On `timeout-waiting` (exit 3), call `wait <run-id>` again; if still running when asked, tell the operator where to view it without starting a duplicate run. Never auto-resume blocked/paused/cancelled/exhausted runs or bypass pending approvals.
- **Drill-down & verification**: Read `result.digest` first (compact single-attempt runs pass through directly; multi-attempt/parallel/long runs are compressed by `reporter`; set `"digest": false` when raw trial-and-error matters). Inspect specific attempts without `jq` via `node <MRK checkout>/bin/mrk.mjs result <run-id> --attempt <n>` (`-1` for latest) or `--chain <n>`. Any mismatch between `digest`/reports and actual files, diffs, logs, or test output invalidates `digest` completely—inspect raw attempts and verify actual diff/tests (preferring delegated `readOnly: true` parallel verification + personal spot-checks) before claiming completion. Remove temporary request files when done without claiming workflow records are erased.

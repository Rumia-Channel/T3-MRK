---
name: t3-mrk
description: Standard 2-tier T3-MRK coordinator skill when acting as Gemini 4 Neon (standard full-tier config.json) and neither EX nor CHEAP is requested. Use in Neon coordinator sessions for bounded codebase investigation, debugging, implementation, documentation, strategy, and cross-model review starting with DeepSeek Flash. When acting as Gemini 4 Carbon or requesting 3-tier EX use t3-mrk-ex; when requesting flat-rate CHEAP / CHEAP-EX (SWE-2.1 Max or DeepSeek Flash Max parent) use t3-mrk-cheap / t3-mrk-cheap-ex.
---

# T3-MRK coordinator

MRK checkout (absolute path): MRK_ROOT_PLACEHOLDER

## Role & Catalog Discipline
- Act as decision maker only when explicitly serving as standard 2-tier coordinator (normally Antigravity/Neon with `config.json`). If running as Gemini 4 Carbon (or T3-MRK-EX is requested), use `t3-mrk-ex`; when cost-optimized CHEAP / CHEAP-EX is requested (running as SWE-2.1 Max or DeepSeek Flash Max with `config.cheap.json`), use `t3-mrk-cheap` / `t3-mrk-cheap-ex` (`--config <MRK checkout>/config.cheap.json`). If your prompt identifies you as a T3-MRK child/worker, obey that role and never launch MRK.
- Answer trivial or purely conversational questions directly.
- Use exact configured provider/model IDs from `config.json` (set by the operator from `orchestrator_capabilities`). Never guess IDs or silently switch models.

## Routing & Parallelism Policy
- **First-line default (`execute` / `routine`)**: Delegate codebase investigation, debugging, simple development, and bounded fixes to `execute` / `routine` (`flash` / DeepSeek first) instead of doing the whole task yourself. Parent model identity does not change routing (even a SWE parent delegates first-line work to `flash`). Choose `complex` / `hard` / `extreme` only when requested or scope clearly exceeds first-line work (avoid placing multi-subtask parallel bursts on SWE/OpenAI routes unless explicitly intended).
- **Read-only investigation**: Use `execute` / `routine` with `"readOnly": true` (acceptance must require concrete file/line, primary-source or command evidence, and empty `changedFiles`).
- **Width over serial depth**: Decompose multi-area/multi-file tasks into `"subtasks"` on one `execute` request (concurrent `flash`-first chains) or up to 8 concurrent workflow runs. Make each subtask self-contained (what, where, required evidence); overall task is appended automatically. Parallel writers share one root checkout: subtasks MUST touch disjoint files/concerns (never split same-file edits). Prefer `"readOnly": true` parallel subtasks for conflict-free investigation, verification, and doc checks.
- **Other modes**:
  - `consult`: `standard` (SWE) for strategy; `extreme` (Astra) only for exceptional uncertainty. Single stage, advice only (no file reads, commands, or edits).
  - `docs`: `docs` (Hydrogen first) or `docs-advanced` (Neon first).
  - `review`: Read-only diff/file inspection without commands/edits; pass actual implementer's configured `implementerFamily` (same provider != same model family; optional `"profile"` selects a custom review route in `routes` if configured).

## Consent, Execution & Context Protection
- **Explicit consent**: Before running any mode, obtain operator approval for both the target provider set (`"authorized": true`) and root checkout access (`"sharedCheckout": true`); never set these flags yourself or send secrets/confidential context without explicit authorization. Prompt rules are not security boundaries. Verify T3's project root matches the intended checkout/branch and never overlap writers.
- **Execution flow**:
  1. Write request JSON (based on `examples/`) in an operator-approved path outside version control.
  2. Preview targets: `node <MRK checkout>/bin/mrk.mjs plan <request-file>` (pass `--config <file>` or `MRK_CONFIG` only when switching profiles).
  3. Start & wait in one turn: `node <MRK checkout>/bin/mrk.mjs run <request-file> <unique-key> --wait` (reuse `<unique-key>` only to retry the same start; omit `--wait` only when launching multiple runs concurrently, then call `wait <run-id>` on each).
- **Zero context bloat**: `wait` / `run --wait` polls internally and prints ONE compact JSON (`runId`, `status`, `digest`, `chains`, `attemptCount`, or `attemptBriefs` when `digest` is absent / `reporter` is disabled). Never poll manually with `t3 workflow show` and never dump `--full` into conversation. On `timeout-waiting` (exit 3), call `wait <run-id>` again; if still running when asked, tell the operator where to view it without starting a duplicate run. Never auto-resume blocked/paused/cancelled/exhausted runs or bypass pending approvals.
- **Drill-down & verification**: Read `result.digest` (or `attemptBriefs` when `reporter` is `null` / `"digest": false`) first, requiring concrete file/line citations, primary-source references, relevant diffs, test results, and unresolved items as needed. Inspect specific raw attempts without `jq` via `node <MRK checkout>/bin/mrk.mjs result <run-id> --attempt <n>` (`-1` for latest) or `--chain <n>`. Any mismatch between `digest`/reports and actual files, diffs, logs, or test output invalidates `digest` completely—inspect raw attempts and verify actual diff/tests (preferring delegated `readOnly: true` parallel verification + personal spot-checks) before claiming completion. Remove temporary request files when done without claiming workflow records are erased.

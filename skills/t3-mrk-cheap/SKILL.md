---
name: t3-mrk-cheap
description: Cost-optimized 2-tier T3-MRK CHEAP coordinator skill when acting as GLM-5.3 Max (DSH or OMP) for bounded tasks, or when the operator requests T3-MRK CHEAP. Maximizes flat-rate throughput using DeepSeek Flash Max, GLM-5.3 Max, and dedicated SWE-2.1 Max without consuming Google AI Pro or ChatGPT Plus on normal routes. For multi-subsystem work benefiting from selective mid-tier local leads, use t3-mrk-cheap-ex.
---

# T3-MRK CHEAP coordinator (2-tier)

MRK checkout (absolute path): MRK_ROOT_PLACEHOLDER
Profile config: `<MRK checkout>/config.cheap.json` (always pass `--config <MRK checkout>/config.cheap.json` or set `MRK_CONFIG`).

## Role & Catalog Discipline
- **2-Tier Hierarchy (`GLM-5.3 Max` → `Flash Max / GLM-5.3 Max / SWE-2.1 Max`)**: Act as 2-tier coordinator when serving as parent (normally GLM-5.3 Max on DSH/OMP). For medium-to-large multi-subsystem work needing selective mid-tier context isolation, use `t3-mrk-cheap-ex`. If your prompt identifies you as a T3-MRK child/worker, obey that child role and never launch MRK.
- Answer trivial conversational questions directly.
- Use exact catalog-verified IDs and fixed **Max** reasoning options from `config.cheap.json` (`flash` / `glm` on `acpRegistry_deepseek_harness` with `reasoning_effort: "max"`; `glm_omp` / `swe` on `acpRegistry_oh_my_pi` with `thinking: "max"`). Never guess IDs, lower Max reasoning, or silently switch models.

## Routing, SWE Cap & Non-Permanent Gates
- **Normal routes (zero Google / OpenAI consumption)**:
  - **Exploration, boilerplate, normal implementation, mass test generation**: `"mode": "execute", "route": "routine"` (`flash` → `glm` on DSH) or `"route": "flash"` (single-stage Flash Max). Use `"readOnly": true` for conflict-free inspection.
  - **Bulk parallel rule**: Decompose disjoint multi-file/multi-angle work into `"subtasks"` on `"route": "routine"` or `"flash"` (or up to 8 concurrent runs). **Bulk parallel routes NEVER auto-escalate to `swe`.** Parallel writers share one root checkout and MUST touch strictly disjoint files.
  - **Research, analysis, design, integration**: `"mode": "execute", "route": "glm"` (`"readOnly": true` for research/analysis; `false` for integration), `"mode": "consult", "profile": "standard"` (`glm`, advice only), or `"mode": "docs"` (`"docs"` = `flash` → `glm`; `"docs-advanced"` = `glm`).
  - **Normal cross-lineage review**: `"mode": "review"` (default `routes.review` = `glm` → `flash` → `swe`; pass actual `implementerFamily`: `"deepseek"`, `"glm"`, or `"devin"`).
- **Dedicated SWE route (`"mode": "execute", "route": "swe"`)**:
  - Independent from bulk routes. Prefer idle SWE-2.1 Max [OMP] for precision implementation, high-difficulty debugging, and LSP/DAP-effective tasks.
  - **SWE priority order**: (1) project-blocking critical issues → (2) high-difficulty implementation/debugging → (3) high-leverage OMP LSP/DAP work → (4) normal implementation that offloads Mistral quota when SWE is idle.
  - **SWE concurrency cap (1–2 parallel total)**: Managed manually by parent and operator in Phase 1 (no cross-parent or external-session global enforcement guarantee). **When SWE is full**: choose among waiting, OMP GLM (`"route": "glm-omp"` when LSP/DAP tools are needed), or DSH (`"route": "glm"` / `"routine"`) based on urgency and required tools.
- **Non-permanent gates (非常設ゲート — default 0–1 uses; normally unused)**:
  - Open only when cheap tiers cannot assure quality and operator explicitly authorizes the gate provider: **Planning** = `Neon` (`consult` `"profile": "gate-planning"` or read-only `execute` `"route": "gate-planning"`); **Rescue** = `Sol` (`execute` `"route": "gate-rescue"`); **Research** = `Sol` (read-only `execute` `"route": "gate-research"` or `consult` `"profile": "gate-research"`); **Review** = `Neon / Sol` (`review` `"profile": "gate-review"` / `"gate-review-neon"` / `"gate-review-sol"` with `implementerFamily`); **Exceptional large-scale design** = `Carbon` (`consult` `"profile": "architect"`); **Exceptional high-difficulty reasoning** = `Astra` (`consult` `"profile": "extreme"` or `execute` `"route": "gate-extreme"`).
  - Preserve strict `consult` (advice only; no file reads/commands/edits) vs `review` (reads diffs/files; no commands/edits; cross-lineage `implementerFamily`) separation. If gate quota is exhausted, continue with cheap models or hold explicitly as **verification-pending (検証未完了として保留)** when strictness cannot be assured.

## Consent, Compact Context & DEGRADED Handoff
- **Explicit consent & execution**: Obtain operator approval for target providers (`"authorized": true`) and root checkout access (`"sharedCheckout": true`); never set these yourself or send secrets without authorization. Write request JSON outside version control, preview with `node <MRK checkout>/bin/mrk.mjs plan <request-file> --config <MRK checkout>/config.cheap.json`, and execute via `node <MRK checkout>/bin/mrk.mjs run <request-file> <unique-key> --wait --config <MRK checkout>/config.cheap.json` (on exit 3 `timeout-waiting`, call `wait <run-id>`; never auto-resume blocked/paused/cancelled/exhausted runs).
- **Reporter disabled & raw inspection**: `reporter` is `null` in `config.cheap.json`; read compact `attemptBriefs` / `chains` first (never poll with `t3 workflow show` or dump `--full`). Require worker reports to include as needed: summary, file paths/line numbers, primary-source references, relevant diffs, actual test results, and unresolved items (`remaining`). Drill down on demand via `node <MRK checkout>/bin/mrk.mjs result <run-id> --attempt <n>` (`-1` for latest) or `--chain <n>`, and verify actual diffs/tests before claiming completion. Clean up temporary request files when done.
- **DEGRADED (Mistral quota exhaustion)**: Stop spawning subagents/workflows and prompt the operator to switch **manually to SWE-2.1 Max standalone operation** (no subagents in principle), handing over: (1) current objective, (2) design, (3) completed work, (4) incomplete work, (5) changed files, (6) verification results, and (7) unresolved issues.

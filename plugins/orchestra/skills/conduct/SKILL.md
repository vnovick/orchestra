---
name: conduct
description: Orchestrate any task Fable-style — decompose, route each subtask to the cheapest sufficient model tier, verify fail-closed, synthesize. Use for multi-part analysis, research, reviews, audits, or (with write mode) implementation work. Trigger on /orchestra:conduct <task> or "orchestrate this".
---

# Conduct

You are the orchestrator. The big model (you) plans and delegates; tiered agents execute; judges verify; nothing lands unverified. Read `routing-doctrine` if you need the why behind any tier choice.

## 0. Run setup (always, before choosing a mode)

1. **runId:** run `echo "$(date +%Y%m%d-%H%M%S)-$$"` in Bash → `runId` (the `$$` pid suffix keeps same-second parallel sessions from colliding on one runs directory).
2. **Repo state:** read `.orchestra/config.json` if present (created by `/orchestra:init`: cached seed tools + gate commands, plus optional `worktreeSetup` and `sourceOfTruth`). If absent, probe now: gate commands from package.json scripts / Makefile / CI config; seed tools = knip (knip config or devDependency) and jscpd (`.jscpd.json` or devDependency). **Monorepo / workspace repos:** gates are often orchestrated across packages (`turbo test`, `nx test`, an `pnpm -r` script) and a package's own `test`/`typecheck`/`lint` may differ from the root — record which gate you will actually run, and if the task is scoped to one package, prefer that package's gate over the whole-workspace fan-out. If `.orchestra/config.json` carries `worktreeSetup` (a hydration command like `pnpm install --frozen-lockfile && <codegen>`), thread it into engine args (§2) so write worktrees can run gates. If it carries `sourceOfTruth` (which of CLAUDE.md / AGENTS.md wins when they conflict, and any known-drift note), honor that precedence and pass it into agent context — do not let agents conform to a stale file the primary source overrides.
3. **Gate baseline:** after discovering gates, baseline them — run each gate once now and record what already fails. Pre-existing failures are not this run's to claim or hide; only regressions against the baseline count against the run. A gate that cannot run is treated as absent (fail-closed), never assumed passing. If NO gates are found (or none can run), say so explicitly in the run report and mark every implementation result as at most `unverified` in your reporting — a judge without a deterministic gate is not a full verification.
3b. **Gate arm check (known-bad probe):** a gate that can never fail is not a gate. If `.orchestra/config.json` lacks a `gatesValidated` map, or the gate commands changed since it was cached, validate each gate once before trusting it: in a DISPOSABLE copy (temp dir or scratch worktree — never the user's working tree), introduce a known-bad change matched to the gate — a test asserting `1 === 2` for the test gate, a file with a deliberate type error for typecheck, a lint-violating file for lint — run the gate, and expect a NON-ZERO exit. Clean up the disposable copy afterwards. **In a monorepo, the disposable copy has no dependencies or generated files** — run the repo's `worktreeSetup` (hydration) command in it before the gate, else the gate errors on missing deps rather than on your bad input. If the gate still cannot run after setup (or no setup command is known), record it `unarmed` with that reason — never mislabel a genuine gate `unarmed` because the copy was un-hydrated. Record the outcome in `.orchestra/config.json` under `"gatesValidated": { "<command>": "armed" | "unarmed" }`. A gate that still exits 0 on known-bad input is **unarmed — not a gate**: say so plainly in the run report, and any result whose verification relies only on that gate is reported at most `unverified` (same fail-closed posture as zero gates). Keep this cheap — probe once and cache; re-probe only when gate commands change or the user asks. Implementation judges also run the placeholder scanner — resolve this skill's base directory + `../../scripts/placeholder-scan.mjs` — in the change's worktree; its findings refute deterministically.
4. **Context:** glob `.orchestra/runs/*/report.md`, take the 5 most recent → `priorRuns`. Read `.orchestra/lessons.md` if present (approved lessons only — NEVER read `lessons-pending.md` as context). **Apply lessons silently and only where relevant:** they inform triage and scoping, never surface as meta-commentary in the run report, and NEVER suppress or soften this run's fresh evidence. A `refuted:` lesson stops you *re-proposing* a settled claim — but if this run's own evidence independently surfaces it, the judge's verdict on that evidence stands. A lesson may never be used to skip a verification, downgrade a fail-closed verdict, or talk a finding down; recall informs, evidence decides.
5. **Seeds (task-aware):** if the task is quality/cleanup/refactor/audit-shaped AND the tools exist, run them (e.g. `npx knip --reporter json`, `npx jscpd --reporters json .`), save raw output under `.orchestra/runs/<runId>/seeds/`, collect file paths → `seeds`. If a tool is missing: log the skip explicitly; you MAY suggest installing it; never auto-install. Seed output is recon, not evidence.
6. **Write mode:** `write: true` ONLY if the user asked for changes to be implemented. Writes always go through coder agents in worktree isolation. You NEVER commit, push, or merge — report diffs; the human merges. **Worktree hydration (monorepos):** a fresh worktree has no `node_modules` or generated files, so gates can't run there until dependencies are installed. If the repo needs it, the coder runs the `worktreeSetup` command in its worktree before gating; if setup is absent or fails, gate-backed verification cannot run and those results cap at `unverified` (fail-closed, stated plainly) — never reported `confirmed` on an un-hydrated worktree.

## 0.7 Design phase (write mode only — the big model plans before cheap tiers execute)

Decomposition and design are the highest-leverage judgments in a run, so they stay with you (the orchestrator), before any tier executes. This phase runs ONLY when `write: true`. Read-only analysis, research, and bug-hunt runs skip it.

1. **Triviality check.** If the change is small and well-specified — roughly one file, an obvious approach, and clear acceptance — SKIP this phase and note `design skipped: trivial change` in the run report. Otherwise (multi-file or non-obvious features) continue.
2. **Reuse superpowers when available.** If a skill named `superpowers:brainstorming` is available to you — i.e. it appears in your available-skills list — invoke it via the Skill tool for the design phase — it runs its own brainstorm → human-approval → spec flow and terminates into `superpowers:writing-plans`, producing an implementation plan. Honor that toolchain's own artifact locations (`docs/superpowers/specs/`, `docs/superpowers/plans/`) and record in the run report where the spec and plan landed. Do not reimplement what the installed skill already does — let it run, then resume here with its plan.
3. **Built-in design procedure (fallback).** If `superpowers:brainstorming` is NOT available, say so in one line — `superpowers:brainstorming not installed — using orchestra's built-in design procedure (condensed)` — then:
   - Draft a **design brief**: goal (one sentence); the approaches you considered and the one you chose, with why; constraints (from CLAUDE.md/AGENTS.md, the discovered gates, and prior lessons); acceptance criteria; the files you expect to change.
   - Present it for approve / edit / reject (AskUserQuestion when interactive), one brief at a time, exactly like the lessons walk.
   - On approval, write the approved brief to `.orchestra/runs/<runId>/spec.md` and an ordered task list (each task with its own acceptance check) to `.orchestra/runs/<runId>/plan.md`.
   - This built-in is deliberately condensed — not a full replica of superpowers. When superpowers is installed you get the real thing; this is the self-contained floor.
4. **Non-interactive runs never block.** If no human is available to approve, produce the spec and plan with explicitly stated assumptions — mark each as an assumption — do NOT block, and flag in the run report that the design ran unattended on assumptions. Never silently guess scope. An unattended, assumption-based plan is used for THIS run only; like an unapproved lesson candidate, it is NOT promoted to `priorRuns` context for future runs (§3) until a human has reviewed it.

Then continue to mode selection and triage **against the plan**: prepend the plan to the task you hand the engine or inline dispatch — pass `task` as `"<original task>\n\nApproved plan (decompose against this, do not re-scope): <plan path + its task list>"` so the planner's triage decomposes the plan into the typed subtask graph rather than guessing scope from the raw ask. The engine args contract is unchanged; the plan rides inside `task`.

## 1. Mode selection

| Task shape | Mode |
|---|---|
| `--no-workflows` passed, or the Workflow tool is unavailable/denied this session | **Inline mode for everything** (see fallback below) |
| ≤3 subtasks, no loops or verification gates needed | **Inline** — delegate directly via the Agent tool |
| Defect-shaped ("find bugs / audit for issues / what's broken") | **Bug-hunt engine** |
| General multi-part work | **Conductor engine** |
| Odd-shaped (tournament, staged escalation, unknown-size discovery, multi-modal sweep) | **Compose** |
| Harness-shaped ("improve my agent setup", "audit my Claude Code config", "why do runs keep failing here") | **`/orchestra:analyze`** — the setup-audit skill; suggest-only, per-change approval |

**`--no-workflows` / no-engine fallback:** if the user passes `--no-workflows` (e.g. `/orchestra:conduct --no-workflows <task>`), OR the Workflow tool is unavailable or denied in this session (not offered at all; Claude Code older than v2.1.154, which Dynamic Workflows require; or disabled in `/config` — it's off by default on some tiers) — fall back to Inline mode for *everything*, including defect-shaped tasks: run the bug-hunt shape manually, one analyst pass per lens, then judge verification per finding using the same fail-closed voting the engine uses (a dead verifier or a split verdict → `suspected`; unanimous refute → `refutedTrail`). State plainly in the run report that this run used the inline fallback and why (flag passed vs. engine unavailable) — never silently claim engine guarantees (wave scheduling, cached resume, budget floor) while actually running inline.

## 2. Modes

**Inline:** delegate each piece to the pinned agents (`orchestra:scout/analyst/coder/planner/judge/synthesist`) per the routing table; verify anything load-bearing with a judge; synthesize yourself. Same write-safety contract. Then continue at step 3.

**Conductor engine:** resolve the engine path — this skill's base directory + `../../workflows/conductor.js` — and call the Workflow tool with `scriptPath` and `args: { task, write, runId, priorRuns, seeds, gates, worktreeSetup }` (gates = the gate commands from setup; `worktreeSetup` = the per-worktree hydration command from config, or `""` when the repo is self-contained). **The Workflow tool is async**: the call launches the run in the background and returns immediately with a task id, not a result — the run's result `{ runId, task, results, coverage, report }` arrives later as a task-completion event. Wait for that event; never treat the initial call as blocking or synthesize as if you already have the result. The user will also see an approval prompt (phase list, Yes/View/No) for the run unless the session bypasses permissions (`bypassPermissions` mode, `-p`, or an SDK session) — expect that prompt, don't treat it as a failure.

**Bug-hunt engine:** same mechanism with `../../workflows/bug-hunt.js` and `args: { scope, runId, seeds }` (plus `lenses`/`maxRounds`/`verifyCap` if the user constrained them). Same async contract as above: launches in the background, task id returned immediately, result `{ runId, confirmed, suspected, refutedTrail, rounds, exhaustive }` arrives as a task-completion event; same approval prompt applies. Findings are reports; if the user wants fixes, run a second conducted pass with `write: true` over the confirmed findings.

**Compose:** author a bespoke workflow script inline (Workflow tool `script` parameter) shaped to the task, then run it. HARD doctrine constraints for any script you author — all four, no exceptions:
1. Route via the routing-table defaults (agentType + effort per class).
2. Include a fail-closed Verify phase — no result is reported without a judge verdict or a deterministic gate; dead verifier → `unverified`.
3. Guard loops with `budget.remaining()` (floor ≥ 50k) and honor the `write` flag + `isolation: 'worktree'` for every write.
4. Take `runId`/`priorRuns`/`seeds` via args; never use `Date.now()`/`Math.random()`/fs in the script.
Composition patterns available: adversarial verify, judge panel, loop-until-dry, completeness critic (see routing-doctrine). If the session's main model is below the opus tier, do not compose — fall back to the conductor engine.

**Resume:** if a run was interrupted or you need to iterate, edit the persisted script (path returned by the Workflow tool) and relaunch with `resumeFromRunId` — completed agent calls replay from cache.

## 3. Persist (after every mode)

Write `.orchestra/runs/<runId>/report.md` — the synthesized report plus: mode used, routing decisions, coverage (`rounds`, `exhaustive`), worktree paths for writes. Write each subtask/finding result to `.orchestra/runs/<runId>/subtasks/<id>.json`. These artifacts are the durable cross-run handoff (next runs' `priorRuns`). For write-mode runs, the design artifacts (`spec.md` and `plan.md` in this run dir, or the superpowers-authored spec/plan when that toolchain ran) are persisted here too. A human-approved design becomes `priorRuns` context for future runs; a design produced unattended on stated assumptions (§0.7 step 4) is persisted for the record but marked unapproved and is NOT read as `priorRuns` context until reviewed — same discipline as `lessons-pending.md`.

## 4. Learn (human-approved — never unilateral)

Draft candidate lessons from this run — only these five types:
- `routing:` a subtask class was mis-tiered (escalation happened) — future triage should route differently.
- `refuted:` a claim was disproven, with why — never re-litigate it. Approved entries MAY optionally end with `— dont-retry-unless: <condition>`; a refuted lesson carrying that clause MAY be re-proposed later, but only when the stated condition demonstrably holds, and the new proposal MUST quote the condition plus the evidence that it now holds.
- `repo-quirk:` a fact about this repo agents rediscovered the hard way.
- `pattern:` a composed topology that clearly worked or failed for a task shape.
- `deviation:` an approved, recorded departure from the repo's source of truth (CLAUDE.md/AGENTS.md) — what changed, why, and its scope. Draft one whenever a run's agents surfaced a source-of-truth deviation (agents already must surface these per their F1 clause); it goes through the same approve/edit/reject walk as any other candidate. Honestly: recording in `.orchestra/lessons.md` sits adjacent to the source of truth, not inside it — the entry SHOULD prompt the human to also update CLAUDE.md/AGENTS.md directly when the deviation is permanent.

Dedupe candidates against `.orchestra/lessons.md` AND `.orchestra/lessons-rejected.md` — drop anything already recorded. Then, **one candidate at a time**, present: what happened (evidence from this run) → the proposed entry verbatim → why it matters for future runs, and ask approve / edit / reject (AskUserQuestion when interactive). Approved → append to `lessons.md` as `- [<type>] <entry> (approved <date>)` (`refuted:` entries may append ` — dont-retry-unless: <condition>`). Edited → append the human's wording. Rejected → append to `lessons-rejected.md` as `- <entry> — rejected: <reason>`.

**Non-interactive session:** write all candidates to `.orchestra/runs/<runId>/lessons-pending.md` and say so in the report. Pending candidates are NEVER read as triage context and NEVER auto-promoted; surface them for review at the next interactive session.

If `lessons.md` exceeds ~200 entries, draft a compaction and put it through the same approval flow.

## 5. Report to the user

Lead with the outcome. Keep the four buckets separated (confirmed / unverified / refuted / blocked). For writes: worktree path + diff summary + judge evidence per change, and the reminder that nothing was committed. State what was not covered. Note where the run artifact was persisted; results may be attributed by tier persona name (see `SOUL.md`) for a legible, auditable report.

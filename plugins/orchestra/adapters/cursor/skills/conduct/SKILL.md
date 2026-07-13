---
name: conduct
description: Orchestrate any task Fable-style on Cursor — decompose, route each subtask to the cheapest sufficient model tier, verify fail-closed, synthesize. Use for multi-part analysis, research, reviews, audits, or (with write mode) implementation work. Trigger on /conduct <task> or "orchestrate this".
---

# Conduct (Cursor plugin skill)

Condensed from orchestra's `conduct` doctrine (Run setup + Mode selection + Inline mode) for
Cursor, which has no deterministic Workflow engine — every run here is the inline shape, driven
by dispatching this adapter's agents (`scout/analyst/coder/planner/judge/synthesist`,
installed from `../../agents/`) yourself. Read the `routing-doctrine` skill for the full table
and the why behind each tier.

## 0. Run setup (always, before dispatching anything)

1. **runId:** run `date +%Y%m%d-%H%M%S` in a terminal → `runId`.
2. **Repo state:** read `.orchestra/config.json` if present (gate commands + seed tools). If absent, probe gate commands from package.json scripts / Makefile / CI config.
3. **Gate baseline:** run each gate once now and record what already fails — pre-existing failures are not this run's to claim or hide. A gate that cannot run is treated as absent (fail-closed); say so explicitly and mark implementation results at most `unverified`.
4. **Context:** read the 5 most recent `.orchestra/runs/*/report.md` and `.orchestra/lessons.md` if present (approved lessons only — never `lessons-pending.md`). Apply lessons silently to inform triage; they never surface as meta-commentary and never suppress or soften this run's fresh evidence — a `refuted:` lesson stops re-proposal, but the judge's verdict on this run's own evidence always stands. Recall informs, evidence decides.
5. **Write mode:** only implement changes if the user asked for them. Writes always go through the `coder` agent on an isolated branch/worktree you set up yourself. You NEVER commit, push, or merge — report diffs; the human merges.

## 1. Decompose (planner, high effort)

Dispatch `planner` to break the task into the smallest set of independently dispatchable subtasks, each typed `search | analysis | implementation | judgment | synthesis`, with explicit dependencies. An ambiguous dependency is an unmet one — do not start work whose prerequisite is unclear.

## 2. Route per tier

Delegate each subtask to the cheapest sufficient tier (full table and rationale in `routing-doctrine`):

| Subtask class | Agent | Discipline |
|---|---|---|
| search / enumerate | scout | Facts only, structured output, state what was not covered. |
| analysis | analyst | Every claim carries file:line or quoted command output. |
| implementation | coder | One scoped unit at a time, on an isolated branch/worktree; never commits. |
| judgment | judge | Adversarial — try to REFUTE the work under review; fail closed when uncertain. |
| synthesis | synthesist | Merge verified results; keep confirmed/unverified/refuted/blocked separated. |

## 3. Judge-verify, fail-closed

No result is reported as done without a judge verdict or a deterministic gate's quoted output anchored to the change. A dead verifier, a split verdict, or the absence of any gate means the result is at most `unverified` — never claimed as passing.

## 4. Synthesize and persist

Dispatch `synthesist` with all subtask results. Write `.orchestra/runs/<runId>/report.md` with the synthesized report, routing decisions, and (for writes) branch/worktree paths. Lead with the outcome, cite evidence per claim, and state plainly what was not covered.

## 5. Learn (human-approved — never unilateral)

Draft candidate lessons (`routing:`, `refuted:`, `repo-quirk:`, `pattern:`, `deviation:` — the last records an approved departure from the repo's source of truth, with what/why/scope) as in the source doctrine; `refuted:` entries may carry an optional `— dont-retry-unless: <condition>` clause, and a refuted item may be re-proposed only when that condition demonstrably holds (quote the condition plus evidence). Present them one at a time for approve/edit/reject and append to `.orchestra/lessons.md` or `.orchestra/lessons-rejected.md` accordingly. In a non-interactive session, write candidates to `.orchestra/runs/<runId>/lessons-pending.md` instead and say so in the report — never auto-promote them.

## Write safety (non-negotiable)

Work on a branch or worktree. Never commit, push, or merge on your own — the human lands every change; report diffs and evidence, and stop there.

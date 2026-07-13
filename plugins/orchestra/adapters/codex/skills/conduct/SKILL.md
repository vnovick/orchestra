---
name: conduct
description: Orchestrate a task Fable-style on Codex — decompose, route each subtask to the cheapest sufficient tier, verify fail-closed, synthesize. Use for multi-part analysis, research, reviews, or audits.
---

# Conduct (Codex plugin skill)

Condensed from orchestra's `conduct` doctrine (Run setup + Mode selection + Inline mode) for
Codex, which has no deterministic Workflow engine — every run here is the inline shape.

## Decompose (high effort)

Before executing anything, break the task into typed subtasks (search / analysis /
implementation / judgment / synthesis) with explicit dependencies. An ambiguous dependency is
an unmet one — do not start work whose prerequisite is unclear.

## Route per tier

Delegate each subtask to the cheapest sufficient tier:

| Subtask class | Tier | Effort | Discipline |
|---|---|---|---|
| Search / enumerate | scout | low (or minimal) | Facts only, structured output, state what was not covered. |
| Analysis / implementation | analyst / coder | medium | One scoped unit at a time; every claim carries file:line or quoted command output. |
| Plan / decompose | planner | high | Explicit dependencies before executing anything. |
| Verify / synthesize | judge / synthesist | high | Adversarial — try to REFUTE the work under review. |

Use the installed native subagents (`agents/*.toml` from this adapter, invoked via `/agent` or
a natural-language spawn) if you have them installed; otherwise switch
`model_reasoning_effort` per phase (via the profile files in `../profiles/` or
`codex --profile <name>`) per `../AGENTS.md`.

## Judge-verify, fail-closed

No result is reported as done without a judge verdict or a deterministic gate's quoted output
anchored to the change. A dead verifier, a split verdict, or the absence of any gate means the
result is at most `unverified` — never claimed as passing. Keep confirmed / unverified /
refuted / blocked strictly separated in the final report.

## Synthesize

Lead with the outcome, cite evidence per claim, and state plainly what was not covered.

## Write safety (non-negotiable)

Work on a branch. Never commit, push, or merge on your own — the human lands every change;
report diffs and evidence, and stop there.

---
name: conduct
description: Orchestrate a task Fable-style on Antigravity — decompose, route each subtask to the cheapest sufficient effort tier, verify fail-closed, synthesize. Use for multi-part analysis, research, reviews, audits, or any task worth breaking into typed subtasks before executing.
---

# Conduct (Antigravity plugin skill)

Condensed from orchestra's `conduct` doctrine for Antigravity. Format follows the
Codelab-verified `SKILL.md` shape (YAML frontmatter with a mandatory `description` as the
semantic trigger phrase; see this adapter's `README.md` Research section for the source).
Antigravity's subagents are asynchronous and parallel, spawned by the main agent, which
decides their tools and permissions — but the docs do not publish a subagent *definition
file* format, so this skill routes tiers by effort discipline within a single session (or via
whatever subagents you spawn ad hoc), not via installed per-tier agent files.

## Decompose (high effort)

Before executing anything, break the task into typed subtasks (search / analysis /
implementation / judgment / synthesis) with explicit dependencies. An ambiguous dependency is
an unmet one — do not start work whose prerequisite is unclear.

## Route per tier (apply by effort phase)

| Phase | Effort | Discipline |
|---|---|---|
| Plan / decompose | high | Typed subtasks with explicit dependencies before any execution. |
| Search / enumerate | low (or minimal) | Facts only, structured output, state what was not covered. |
| Analysis / implementation | medium | One scoped unit at a time; every claim carries file:line or quoted command output. Implementation stays on an isolated branch. |
| Verify / synthesize | high | Adversarial — try to REFUTE your own work. Quote gate output (tests/typecheck/lint). Uncertain → treat as unverified. |

If you spawn Antigravity subagents for a phase, hand them only the tools/permissions that
phase needs (per the docs' "main agent decides" model) — least privilege per subtask, not a
blanket grant.

## Fail-closed verification (non-negotiable)

- Baseline the repo's gates BEFORE changing anything; pre-existing failures are not yours to
  claim or hide.
- "Done" requires the exact command + quoted output, anchored to the change — not just a
  green full suite.
- `cmd | tail` hides the real exit code — check pipefail/PIPESTATUS.
- Absence claims need the search that came up empty, quoted.
- A dead verifier, a split verdict, or no gate at all means the result is at most
  `unverified` — never claimed as passing.

## Synthesize (four buckets)

Keep confirmed / unverified / refuted / blocked strictly separated in the final report. Lead
with the outcome, cite evidence per claim, and state plainly what was not covered.

## Write safety (non-negotiable)

Work on a branch. Never commit, push, or merge on your own — the human lands every change;
report diffs and evidence, and stop there.

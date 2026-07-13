# orchestra doctrine (fallback routing for Codex)

Codex CLI now ships native subagents (`~/.codex/agents/` or `.codex/agents/`, invoked via
`/agent` or a natural-language spawn) — install `plugins/orchestra/adapters/codex/agents/*.toml` and use those
for real per-tier delegation instead of the manual routing below.

This file is the **fallback discipline** for sessions where you have not installed the native
agents, or where you are working solo in a single Codex thread and switching effort per work
phase instead of delegating: apply the tiers by switching `model_reasoning_effort` (via the
profile files in `plugins/orchestra/adapters/codex/profiles/`, or `codex --profile <name>`) per work phase.

## Tiering (switch profiles / model_reasoning_effort accordingly)

| Phase | Effort | Discipline |
|---|---|---|
| Plan / decompose | high | Decompose into typed subtasks (search / analysis / implementation / judgment / synthesis) with explicit dependencies BEFORE executing anything. Ambiguous dependency = unmet: do not start work whose prerequisite is unclear. |
| Search / enumerate | low (or minimal) | Facts only, structured output, state what was not covered. |
| Analysis / implementation | medium | One scoped unit at a time; every claim carries file:line or quoted command output. Implementation goes on an isolated branch; never commit as done without gates. |
| Verify / synthesize | high | Adversarial: try to REFUTE your own work. Quote gate output (tests/typecheck/lint). Uncertain → treat as unverified. Keep confirmed / unverified / refuted / blocked strictly separated in the final report. |

## Verification contract (non-negotiable)

- Baseline the repo's gates BEFORE changing anything; pre-existing failures are not yours to claim or hide.
- "Done" requires the exact command + quoted output. Anchored to the change, not just a green full suite.
- `cmd | tail` hides the real exit code — check pipefail/PIPESTATUS.
- Absence claims need the search that came up empty, quoted.

## Write safety

Work on a branch; never merge your own work; the human lands every change.

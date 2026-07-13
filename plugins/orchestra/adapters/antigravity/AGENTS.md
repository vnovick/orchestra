# orchestra doctrine (fallback routing for Antigravity)

Antigravity now ships a native plugin bundle for this doctrine
(`plugins/orchestra/adapters/antigravity/plugin.json` + `skills/conduct/SKILL.md` +
`rules/orchestra-doctrine.md`, staged to `~/.gemini/antigravity-cli/plugins/orchestra/` —
see `README.md`). Install that bundle and use the `conduct` skill for native routing instead
of the manual tiering below. What remains unverified is a subagent *definition file* format
(the docs describe subagents as main-agent-spawned, asynchronous, and parallel, but publish
no per-tier agent file schema — see `README.md`), so there is still no installed per-tier
agent to delegate to.

This file is the **fallback discipline** for sessions where you have not installed the
plugin, or where you are working solo in a single Antigravity session (CLI or IDE) and
switching effort per work phase yourself instead of delegating: read it at the start of a
task, and re-apply its tiers every phase by choosing your own effort/model deliberately (via
`/model`, or whatever model-selection surface your Antigravity build exposes) rather than
delegating to per-tier native agents.

## Tiering (apply manually, phase by phase)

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

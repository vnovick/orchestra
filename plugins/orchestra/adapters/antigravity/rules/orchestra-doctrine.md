# orchestra doctrine (always-on rule)

**Format note:** the docs (antigravity.google/docs/cli/using) list `rules/` in the plugin
layout but do not publish a file format for it. This ships as plain Markdown by inference —
every other doctrine file in this adapter (`AGENTS.md`, `skills/conduct/SKILL.md`,
`README.md`) is Markdown, and an inert Markdown file is a low-risk guess: if Antigravity's
rules loader expects something else, this file simply sits unread rather than breaking
anything. If you'd rather not carry that risk, delete this directory and rely on
`skills/conduct/SKILL.md` alone — it carries the same doctrine and is verified-format.
See `README.md` for the source citation and full reasoning.

## Tier table (apply per phase)

| Phase | Effort | Discipline |
|---|---|---|
| Plan / decompose | high | Typed subtasks (search / analysis / implementation / judgment / synthesis), explicit dependencies. Ambiguous dependency = unmet. |
| Search / enumerate | low (or minimal) | Facts only, structured output, state what was not covered. |
| Analysis / implementation | medium | One scoped unit at a time; every claim carries file:line or quoted command output. Isolated branch only. |
| Verify / synthesize | high | Adversarial — try to REFUTE your own work. Quote gate output. Uncertain → unverified. |

## Verification contract (non-negotiable)

- Baseline the repo's gates BEFORE changing anything; pre-existing failures are not yours to
  claim or hide.
- "Done" requires the exact command + quoted output, anchored to the change.
- `cmd | tail` hides the real exit code — check pipefail/PIPESTATUS.
- Absence claims need the search that came up empty, quoted.
- No gate, a dead verifier, or a split verdict → the result is at most `unverified`.

## Write safety (non-negotiable)

Work on a branch. Never commit, push, or merge on your own — the human lands every change.

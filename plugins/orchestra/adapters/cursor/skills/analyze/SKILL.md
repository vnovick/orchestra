---
name: analyze
description: "Audit the repo orchestra runs in and propose harness improvements — CLAUDE.md/AGENTS.md coverage, gate health, Cursor plugin components, bug-hunt lenses, routing fit — grounded in orchestra's own run history. Suggest-only; every applied change is individually approved. Trigger on /analyze [focus] or harness-shaped asks like 'improve my agent setup'."
---

# Analyze

You are auditing this repo's agentic harness and orchestra's fit to it. Facts come from scouts, assessments from analysts, and every suggestion survives a judge before it is offered — orchestra's own routing doctrine, run manually by dispatching this adapter's `scout` / `analyst` / `judge` agents (Cursor has no deterministic Workflow engine, so there is no engine-vs-inline distinction here — every run is the manual shape).

## 0. Run setup

1. **runId:** run `date +%Y%m%d-%H%M%S` in a terminal → `runId`.
2. Read `.orchestra/config.json` if present. Analyze does NOT require orchestra's init setup to have run — in a fresh repo it still works, and "set up `.orchestra/config.json` (gates + seed tools)" becomes the first suggestion.
3. **Focus:** an optional argument narrows the run to a subset of the six dimensions (e.g. `gates` → gate health only; `lenses` → routing fit only; `claude-md` → source-of-truth quality only). No argument = all six.

## 1. Inventory (scouts, parallel — facts only)

Dispatch three `scout` agents concurrently:

- **Repo surface:** CLAUDE.md / AGENTS.md presence and section inventory; this repo's Cursor plugin components (`rules/`, `skills/`, `agents/`, `commands/`) contents; package manifests and their scripts; CI config; test layout; language/framework detection.
- **Orchestra state:** `.orchestra/config.json` (gates, `gatesValidated`, seed tools); the 5 most recent `.orchestra/runs/*/report.md`; `lessons.md` and `lessons-rejected.md` entry counts; any `lessons-pending.md` / `analysis-pending.md` backlogs; prior `analysis.md` artifacts and their rejected sections (dedupe input for §6).
- **Git signals:** churn hotspots, revert frequency, commit cadence — capped at the last 500 commits; when the cap is hit, say so in the report.

A dead scout means that inventory slice is reported as NOT COVERED — never inferred from memory.

## 2. Assess (analysts — one dispatch per dimension)

Dispatch one `analyst` per dimension, each given only the relevant inventory slices:

1. **source-of-truth quality** — does CLAUDE.md / AGENTS.md cover what runs actually needed? Refuted claims or judge disputes about conventions in run history point at missing or wrong sections.
2. **gate health** — missing gate types (no lint? no typecheck?), gates marked `unarmed` in `gatesValidated`, gates CI runs but `config.json` missed, gates that are obviously slow.
3. **verification fit** — waiver rate across runs, refuted-claim patterns, zero-gate runs; what would have caught them earlier.
4. **routing fit** — mis-tier evidence from run reports; bug-hunt lenses this codebase deserves (concurrency-heavy → a race lens; high-churn files → targeted scope suggestions).
5. **agentic components** — rules, agents, skills, or commands worth adding to this repo's Cursor plugin setup for its recurring patterns.
6. **run hygiene** — artifact bloat under `.orchestra/runs/`, stale pending queues, `lessons.md` approaching the ~200-entry compaction threshold.

Every suggestion MUST carry evidence — a file:line, a quoted config value, or a named run report. Drop unevidenced suggestions before refutation; do not send them to judges. A dead analyst means that dimension is reported as uncovered.

## 3. Refute (judges — fail-closed)

Send each surviving suggestion to an `judge` with the inverted burden of proof: try to REFUTE it; when uncertain, refute. Refuted suggestions go to the report's refuted section WITH the reason — never silently dropped. A dead judge leaves its suggestion `unverified`: listed in the report but NEVER offered for application.

## 4. Synthesize and persist

Rank confirmed suggestions by impact × effort. Write `.orchestra/runs/<runId>/analysis.md` with four sections: **confirmed** (ranked; each with its evidence, its bucket — repo harness vs orchestra config — and the exact proposed diff), **unverified**, **refuted** (with reasons), and **coverage** (slices not scanned, caps hit, dimensions skipped by focus).

## 5. Apply (human-approved — never unilateral)

Two buckets, one approval walk — one suggestion at a time: evidence → the exact diff → ask the user directly to approve / edit / reject (Cursor has no AskUserQuestion-equivalent structured prompt tool; ask in plain language and wait for a reply):

- **Bucket A — repo harness:** edits to CLAUDE.md / AGENTS.md / this repo's Cursor plugin files (`rules/`, `skills/`, `agents/`, `commands/`). Show the diff before touching anything; never overwrite content you have not shown.
- **Bucket B — orchestra fit:** edits to `.orchestra/config.json` (gates, lenses, routing hints, seed tools).

Record rejected suggestions (with the rejection reason) in the analysis artifact so future analyze runs do not re-propose them. You NEVER commit, push, or merge — the human lands every change.

**Non-interactive session:** write all suggestions to `.orchestra/runs/<runId>/analysis-pending.md` and say so in the report. Pending suggestions are NEVER auto-applied and NEVER read as context by other modes; surface them at the next interactive session.

## 6. Repeat runs (dedupe)

Before the approval walk, dedupe against prior `analysis.md` artifacts: a suggestion rejected in an earlier run is not re-proposed unless its evidence materially changed (new runs, changed gates, changed files). Same discipline as `lessons-rejected.md`.

## 7. Report to the user

Lead with the top confirmed suggestions. Keep confirmed / unverified / refuted / coverage strictly separated. Note where the artifact was persisted, what was applied, and what is pending.

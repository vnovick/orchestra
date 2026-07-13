# Changelog

All notable changes to this project are documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).

## [0.0.1] - 2026-07-13

Initial public release. orchestra turns Fable-class model orchestration into explicit,
enforced doctrine: a deterministic routing table, fail-closed verification, worktree-isolated
writes, and a human-approved cross-run learning loop. Covered by 128 passing tests; the engines
run against a stubbed Workflow harness and are not yet smoke-tested against a live session
(see `docs/smoke-test.md`).

### Orchestration
- Six tier personas (`scout`, `analyst`, `coder`, `planner`, `judge`, `synthesist`) with pinned model/effort and a fixed tool surface per tier, plus a generated `SOUL.md` (drift-locked to the agent registry) describing the ensemble and its constructive-tension design.
- Deterministic engines: `conductor` (general orchestration) and `bug-hunt` (defect-shaped requests) — Workflow-runtime JavaScript, exercised through a stubbed test harness.
- `conduct`, `routing-doctrine`, and `verify-before-done` skills carrying the routing table, the orchestration contract, and the fail-closed verification doctrine; `--no-workflows` inline fallback for sessions without Dynamic Workflows.
- Design-first write mode: brainstorm → spec → plan before execution (reusing `superpowers:brainstorming` / `writing-plans` when installed, a condensed built-in otherwise); trivial changes skip it.
- `/orchestra:analyze` — audits the repo's agentic harness and orchestra's fit to it; suggest-only, per-change approval, non-interactive pending queue.

### Verification & safety
- Fail-closed verification: judge ≠ producer; a dead or split verdict can never yield `confirmed`; waived subtasks report `unverified`. Implementation verdicts use a truth/artifact/wiring triad — non-pass checks refute deterministically — with a placeholder pre-judge gate (`scripts/placeholder-scan.mjs`).
- Write safety per harness: worktree-isolated writes that never commit/push/merge, enforced by a Claude Code `PreToolUse` hook (config-gated via `.orchestra/config.json` `enforcement.blockGitWrites`), OpenCode per-agent `permission:` deny maps, a Pi run-scoped `tool_call` guard, and opt-in policy files for Codex/Cursor/Antigravity. `git pull`/`gh pr merge`/`git switch` and Bash writes to lessons files are treated as git writes.
- Gates baselined before work and arm-checked against a known-bad probe (`gatesValidated` cached in `.orchestra/config.json`); zero-gate or unarmed-gate runs are flagged and capped at `unverified`.
- Monorepo support: `worktreeSetup` hydration command run in write worktrees before gates (a fresh worktree has no `node_modules`/generated files), per-package gate selection, and `sourceOfTruth` precedence when CLAUDE.md and AGENTS.md conflict — all probed by `/orchestra:init`.

### Memory & learning
- Typed, dedup-guarded `lessons.md` — candidates drafted per run, human-approved one at a time, with a rejected list; five types (`routing`, `refuted`, `repo-quirk`, `pattern`, `deviation`) and an optional `dont-retry-unless:` clause on `refuted:` entries.
- Lessons application discipline: approved lessons inform triage only — applied silently, never surfacing as meta-commentary, and never suppressing or softening a run's fresh evidence (a `refuted:` lesson gates re-proposal, never verification).
- `.orchestra/runs/` deliverables read back as `priorRuns` context on the next run.

### Harnesses
- Native plugins for Claude Code (full engines + compose mode), Cursor, and Codex; the repo doubles as a Claude Code and a Cursor plugin marketplace.
- OpenCode (real per-agent model routing + inline orchestration), Pi (single-file extension with real model pinning, sequential), and Antigravity (native skills + rules, agents pending an unpublished format) adapters, with `AGENTS.md` doctrine fallbacks where plugins aren't supported.
- Harness-aware `/orchestra:init`: inventories existing state and detected harnesses, presents one approvable scaffold/install plan, executes only approved rows.
- Deferred/MCP tool discipline for composed workflows: load a tool before calling it and use the returned parameter names — never guess; an empty result means re-verify the schema, not report a finding.

### Project
- CI (`.github/workflows/ci.yml`): tests + typecheck + a forbidden-string tripwire.
- Test guards: 6-agent adapter body-sync, cross-manifest version consistency, adapter routing-table sync, `hooks.json` shape validation, adapter file presence, and a docs dead-link/path scan across the README, docs, and adapter READMEs.

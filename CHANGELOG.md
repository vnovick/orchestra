# Changelog

All notable changes to this project are documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).

## [Unreleased]

Verification lessons ported from [itervox](https://github.com/vnovick/itervox) — the autonomous-daemon implementation of the same Orchestrated Coding spec — into the in-session plugin.

### Added
- conductor: **rejected work goes back to the coder.** When the judge refutes an implementation (a failing gate, a failing truth/artifact/wiring check, a placeholder-scan hit, or the judge's own refutation), a coder gets the judge's reason, the gate exit codes and the previous attempt's report, starts in a fresh worktree from that attempt's diff, and is judged again. The judge is told what the last attempt failed on and refutes a fix that skips, deletes or weakens a test, gate or CI config. Up to `maxRework` reworks (default 2, `0` turns it off); then the subtask stays refuted, with `attempts` and `rejected` reasons in its result. `unverified` never loops: unknown blocks, it doesn't retry. A coder that dies on rework leaves the subtask `unverified`. Coders now report their worktree's absolute path.
- `review-pr` skill: independent, read-only, fail-closed PR review. Lanes by the most sensitive file touched (auto / second-opinion / human, never by name heuristics), a "check the checks" pass that blocks PRs changing *how* CI checks, blast-radius enumeration with a breaking-change stop, new tests required to fail on the merge base, any-block quorum, and a tamper check (HEAD, porcelain status, remote head) on the reviewer's own starting point. Routed from `conduct` for review-shaped requests.
- `goal-loop` skill: adversarial rounds with a grounded Round 0, stable gap labels, an inline falsification trail, completeness proofs for countable units, and termination only after a fully dry round (ported from itervox's `goal-loop-round`).
- bug-hunt engine: `test-integrity` default lens (tests that cannot fail) and a `falsePositives` arg injected into every finder and every refuter; `conduct` fills it from approved `refuted:` lessons so disproven claims are ruled out before they cost a verifier.

### Fail-closed
An audit found six places where Orchestra failed open; each now fails closed.
- Write-safety hook: unreadable stdin or any internal error emits `permissionDecision: "ask"` instead of exiting silently (a crashing hook is non-blocking in Claude Code). Also closes bypasses: git plumbing (`commit-tree`, `update-ref`, `fast-import`, write-form `symbolic-ref`), separate-argument git globals (`git --git-dir x commit`), `gh -R o/r pr merge` / `gh pr --repo o/r merge`, and absolute-path redirects into lessons files. Also denies the other commit-creating subcommands (`cherry-pick`, `revert`, `am`, `rebase`) and matches protected `.orchestra/` paths after resolving them against the cwd, resolving the parent's symlinks and case-folding (`.orchestra/./config.json`, `.orchestra/runs/../config.json` and `.ORCHESTRA/Config.JSON` were bypasses). Pattern: itervox `hook_cmd.go` — "a failure to decide is an ask".
- Gate evidence is exit codes: new `scripts/run-gates.mjs` runs each gate and prints `{gates:[{command, exitCode, tail}]}` (a gate that cannot run is `exitCode: null`); implementation verdicts must carry `gateResults`, and the conductor confirms only when every configured gate reports exit 0. Any non-zero exit refutes; missing, null, or empty evidence is `unverified` ("nothing to check is inconclusive, not a pass"). Pattern: itervox `referee run/verify` (exit codes decide, any error blocks).
- bug-hunt: a dead or malformed lens makes its round "unknown" — it neither counts as dry nor survives in a dry streak, so `exhaustive: true` requires two consecutive rounds in which every lens actually ran; failures are surfaced as `coverage.failedLenses`.
- conductor handoffs: a dependent subtask's prompt now opens with a "Prior subtask handoffs" block — each prerequisite's id, status and output (capped at 4000 chars, with a truncation note); waived prerequisites are labeled UNVERIFIED. Pattern: Itervox "Prior Agent Handoffs".
- Agents cannot edit their own guardrails: any orchestra agent writing `.orchestra/*.json` (config, not `runs/**`) is denied via file tools and Bash, and `enforcement.blockGitWrites` is read from the committed `HEAD:.orchestra/config.json` (any error → enforce; working-tree walk only outside git). Pattern: itervox referee — "rules come from the base ref", policy in the human lane. **Behavior change:** the opt-out now has to be committed; with `.orchestra/` gitignored, use `git add -f .orchestra/config.json`.

### Changed
- `verify-before-done` (and its Cursor copy): two questions / two kinds of evidence, "a test is evidence only if it can fail" (revert → red → restore → green), evidence bound to the tree rather than a ref name, the classic false-"done" refusal list, and escalation to a read-only fresh-context verifier whose verdict counts as a block if it touched the tree.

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

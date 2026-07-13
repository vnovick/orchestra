<!-- diverges from spec §4.5 table: honesty pass 2026-07-07 — see git history -->
# orchestra vs vanilla Fable orchestration

Shipped as the honest positioning doc (README links it next to the conformance claim):

| Capability | Vanilla Fable (Claude Code default) | orchestra |
|---|---|---|
| Task decomposition | Implicit, per-turn, inside the main context | Explicit `planner` agent (opus/high) → typed subtask graph, logged and inspectable; design-first — brainstorm → spec → plan before implementation (reuses superpowers when present, condensed built-in otherwise) |
| Model routing | Trained-in delegation judgment, invisible | Explicit routing table (class → model/effort/isolation), execute-phase routing `log()`ged in engines |
| Effort calibration | Trained-in, adaptive | Pinned declaratively (frontmatter, test-guarded) + table defaults |
| Dynamic topologies | Authors bespoke workflow scripts ad hoc | Compose mode — same mechanism; the compose constraints (Verify phase, budget floor, routing defaults) are authoring doctrine the orchestrator follows, not a linter |
| Verification | At the model's discretion | Fail-closed on engine paths: judge ≠ producer, dead/split verdict can never yield `confirmed`, waived → `unverified`; doctrine-enforced in inline mode; deterministic placeholder pre-gate + triad-structured implementation verdicts (truth/artifact/wiring, engine-enforced — non-pass checks refute) |
| Context isolation | Subagents (harness feature) | Same — inherited, not reimplemented |
| Write safety | Worktree isolation *available*, at model's discretion; can commit | Contract + mechanism: hook-enforced on Claude Code (agent-scoped deny of git commit/push/merge, config-gated), permission-enforced per agent on OpenCode, run-scoped guard on Pi; opt-in policy files for Codex/Cursor/Antigravity. Worktree isolation for writes. |
| Dependency ordering | Implicit in the plan | Explicit `dependsOn[]` + ambiguous-state-is-unmet fail-safe (OC-D4) |
| Deterministic seeds | At the model's discretion | Probed seed registry (knip, jscpd, repo gates), task-aware, recon-not-evidence |
| Cross-run memory | User-level memory dir (not per-repo orchestration state) | `.orchestra/runs/` deliverables + read-before-act triage (OC-F2/D3) |
| Learning | Free-form, model-curated memory (auto-memory, CLAUDE.md) | Typed, dedup-guarded `lessons.md` — candidates drafted per run, **human-approved** one at a time, with a rejected-list (OC-F1) |
| Defect hunting | Single-pass code-review skills (stock machinery) | Dedicated `bug-hunt.js` engine: multi-lens, two adversarial verdicts per finding, fail-closed voting, loop-until-dry, explicit `exhaustive` flag |
| Conformance | Unstated | Self-assessed [Orchestrated Coding](https://github.com/vnovick/orchestrated-coding) **L1, L2-ready**, evidence-linked |
| Cost profile | Model's judgment per turn | Tiered by table — designed to be materially cheaper than top-tier-everywhere (the pattern it borrows typically runs half to a third; orchestra's own ratio is unmeasured pending the §7 smoke test) |
| Recovery | Resume available in harness | Resume path documented in the skill (`resumeFromRunId` + script edit) |

One-line thesis (also the README pitch): *orchestra doesn't compete with Fable's intelligence — it runs on it. It replaces Fable's discretionary orchestration habits with enforced doctrine: same conductor, now with sheet music.*

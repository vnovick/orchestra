---
name: routing-doctrine
description: The orchestra routing table and model-tiering doctrine — which model tier and effort level each class of subtask gets, and why. Read when orchestrating manually, authoring composed workflows, or tuning the tiers.
---

# Routing Doctrine

**The principle: the big model plans and judges; cheap tiers execute.** Decomposition and verification are the highest-leverage judgments in a run — never delegate them downward. Mechanical work in a strong model burns budget without adding quality.

## The table

Cursor has no deterministic Workflow engine to embed this table in (unlike the Claude Code adapter's `workflows/conductor.js` and `workflows/bug-hunt.js`), so the table lives here as the single source of truth for this adapter's `agents/*.md` and the `conduct` skill. If you change a tier, change the matching agent's `model:` suggestion in its description too.

| Class | Agent | Model / effort | Isolation |
|---|---|---|---|
| (triage / gap check) | planner | opus / high | none |
| search | scout | haiku / low | none |
| analysis | analyst | sonnet / medium | none |
| implementation | coder | sonnet / medium | worktree |
| judgment | judge | opus / high | none |
| synthesis | synthesist | opus / high | none |

## Why these values

- **planner/judge/synthesist on the top tier:** a mis-scoped plan is unrecoverable downstream; a rubber-stamp judge silently converts "unverified" into "confirmed"; a weak synthesis buries dissent. These three are where quality is decided.
- **scout on the cheapest tier, low effort:** enumeration and extraction are mechanical; findings get verified upstream anyway.
- **coder on the mid tier:** implementation is guided by an explicit subtask prompt and checked by an opus judge — the judge, not the coder's tier, carries correctness.
- Published tiering experience: orchestrator-plans + mid-tier-executes + cheap-tier-loops costs roughly half to a third of running everything on the top model, at comparable outcomes.

## Composition patterns (for composed workflows)

Adversarial verify (N refuters per claim, majority kills), judge panel (independent attempts → scored → synthesize from the winner), loop-until-dry (K consecutive empty rounds terminate discovery), completeness critic (a final "what's missing?" agent). Cursor has no Workflow-script equivalent to compose these into, so treat these patterns as manual dispatch shapes: run the agents/rounds yourself, in the order the pattern implies. Every composed sequence MUST keep: a fail-closed Verify phase, this routing table's defaults, and worktree isolation for writes.

**Deferred / MCP tools.** When a dispatched agent depends on an MCP tool whose schema loads on demand, tell it to load the tool before calling it and to use the exact parameter names it gets back — never guess. An unloaded or mis-parametered tool returns nothing; treating that empty result as a finding (or as "nothing to find") is a silent fail-open the Verify phase cannot catch after the fact.

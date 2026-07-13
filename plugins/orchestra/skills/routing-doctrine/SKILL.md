---
name: routing-doctrine
description: The orchestra routing table and model-tiering doctrine — which model tier and effort level each class of subtask gets, and why. Read when orchestrating manually, authoring composed workflows, or tuning the tiers.
---

# Routing Doctrine

**The principle: the big model plans and judges; cheap tiers execute.** Decomposition and verification are the highest-leverage judgments in a run — never delegate them downward. Mechanical work in a strong model burns budget without adding quality.

## The table

KEEP IN SYNC — this table is embedded in `workflows/conductor.js` and `workflows/bug-hunt.js` (engines must stay self-contained). If you change a tier, change all three files in the same commit; `tests/skills.test.mjs` guards the sync.

| Class | Agent | Model / effort | Isolation |
|---|---|---|---|
| (triage / gap check) | orchestra:planner | opus / high | none |
| search | orchestra:scout | haiku / low | none |
| analysis | orchestra:analyst | sonnet / medium | none |
| implementation | orchestra:coder | sonnet / medium | worktree |
| judgment | orchestra:judge | opus / high | none |
| synthesis | orchestra:synthesist | opus / high | none |

## Why these values

- **planner/judge/synthesist on the top tier:** a mis-scoped plan is unrecoverable downstream; a rubber-stamp judge silently converts "unverified" into "confirmed"; a weak synthesis buries dissent. These three are where quality is decided.
- **scout on the cheapest tier, low effort:** enumeration and extraction are mechanical; findings get verified upstream anyway.
- **coder on the mid tier:** implementation is guided by an explicit subtask prompt and checked by an opus judge — the judge, not the coder's tier, carries correctness.
- Published tiering experience: orchestrator-plans + mid-tier-executes + cheap-tier-loops costs roughly half to a third of running everything on the top model, at comparable outcomes.

## Composition patterns (for composed workflows)

Adversarial verify (N refuters per claim, majority kills), judge panel (independent attempts → scored → synthesize from the winner), loop-until-dry (K consecutive empty rounds terminate discovery), completeness critic (a final "what's missing?" agent). Every composed script MUST keep: a fail-closed Verify phase, this routing table's defaults, the budget floor, and worktree isolation for writes.

**Deferred / MCP tools inside composed agents.** A composed script's agents reach session-connected MCP tools through ToolSearch, and those tool schemas load on demand — an agent does not know a deferred tool's parameter names until it loads them. So any agent prompt that depends on a specific tool must tell the agent to load it first (search for it, then call it with the exact returned parameter names) and never to guess parameters. If a tool call comes back empty or malformed, re-verify the schema before retrying — an unloaded or mis-parametered tool returns nothing, and treating that empty result as a finding (or as "nothing to find") is a silent fail-open that the Verify phase cannot catch after the fact.

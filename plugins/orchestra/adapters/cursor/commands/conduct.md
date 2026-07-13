---
name: conduct
description: Orchestrate a task across the orchestra tier agents — plan with planner, execute with scout/analyst/coder, verify with judge, merge with synthesist.
---

# Conduct

Run the orchestra `conduct` skill's inline procedure over the task described in your prompt (Cursor has no deterministic Workflow engine, so you are the engine):

1. Dispatch `planner` to decompose the task into typed subtasks (search/analysis/implementation/judgment/synthesis) with explicit dependencies; an ambiguous dependency is unmet — report it blocked rather than guessing.
2. Route each subtask per the routing table: search → `scout`, analysis → `analyst`, implementation → `coder` (on an isolated branch/worktree, only if the user asked for changes), judgment → `judge`, synthesis → `synthesist`.
3. Verify fail-closed: every implementation and every load-bearing claim goes to `judge`, who must quote gate output; a missing or uncertain verdict is "unverified", never a pass.
4. Synthesize via `synthesist`: confirmed / unverified / refuted / blocked strictly separated; state what was not covered.
5. Persist the report to `.orchestra/runs/<runId>/report.md`. Never commit, push, or merge — the human lands every change.

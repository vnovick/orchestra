---
description: Orchestrate a task across the orchestra tier agents — plan with planner, execute with scout/analyst/coder, verify with judge, merge with synthesist.
---

Orchestrate: $ARGUMENTS

Run the orchestra inline procedure (OpenCode has no deterministic workflow engine, so you are the engine):

1. Delegate decomposition to @planner: typed subtasks (search/analysis/implementation/judgment/synthesis) with dependencies; ambiguous dependency = unmet, report it blocked rather than guessing.
2. Route each subtask per the table: search→@scout, analysis→@analyst, implementation→@coder (on an isolated branch/worktree, only if the user asked for changes), judgment→@judge, synthesis→@synthesist. Dispatch independent subtasks concurrently where supported.
3. Verify fail-closed: every implementation and every load-bearing claim goes to @judge, who must quote gate output; a missing or uncertain verdict is "unverified", never a pass.
4. Synthesize via @synthesist: confirmed / unverified / refuted / blocked strictly separated; state what was not covered.
5. Persist the report to .orchestra/runs/<runId>/report.md. Never commit, push, or merge — the human lands every change.

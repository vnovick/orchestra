# orchestra

orchestra is a Claude Code plugin that turns Fable's implicit model routing into explicit, enforced doctrine.
It runs on the same session model as vanilla Fable orchestration — the same conductor — but adds a deterministic routing table, fail-closed verification on engine paths (doctrine-enforced inline), worktree-isolated writes, and a human-approved cross-run learning loop.
See `docs/fable-comparison.md` for the full capability-by-capability comparison.

*orchestra doesn't compete with Fable's intelligence — it runs on it. It replaces Fable's discretionary orchestration habits with enforced doctrine: same conductor, now with sheet music.* — conforming to the [Orchestrated Coding](https://github.com/vnovick/orchestrated-coding) discipline.

> **Status:** v0.0.1, pre-1.0. The doctrine, routing table, hooks, and engines are covered by 128 passing tests, but the engines run against a stubbed Workflow harness (see [Development](#development)) — they have not yet been smoke-tested end-to-end against a live Claude Code session. Three guarantees (hook enforcement, worktree isolation, fail-closed verification) each depend on a runtime contract that is verified against docs, not observed; `docs/smoke-test.md` is the checklist that confirms them on first real run. Treat engine-mode output as promising but unverified in the wild until then; `--no-workflows` inline mode has the same doctrine with a simpler, more-tested code path.

## Install (Claude Code)

```
/plugin marketplace add vnovick/orchestra
/plugin install orchestra@vnovick
```

The second command is `plugin@marketplace` (the `orchestra` plugin from the `vnovick` marketplace); it installs *and* enables the plugin non-interactively — no manual enable step. Restart or reload your session to pick it up.
orchestra is a Claude Code plugin — it needs Claude Code for the marketplace install, agents, skills, and commands described below; the OpenCode, Codex, Cursor, Antigravity, and Pi adapters (see "Other CLIs") are the supported path for those other targets.
Optionally run `/orchestra:init` in your repo to scaffold `.orchestra/` (run history, `lessons.md`) and cache probed seed tools and gate commands to `.orchestra/config.json`.
`/orchestra:init` offers to add a `.orchestra/` line to your `.gitignore` — take it unless the team wants shared run memory and lessons committed; run history and caches are local-only otherwise, and a fresh clone won't have this repo's own `.gitignore` to fall back on.
Init is state, not code — skills, agents, and commands are available globally the moment the plugin is enabled, with no per-repo install required.
Other harnesses: see `docs/install.md` for the Cursor, Codex, OpenCode, Antigravity, and Pi install steps.

## Adopting orchestra in an existing repo

orchestra reads its guarantees *from your repo* — it verifies against your gates and conforms to your source of truth. A few minutes of setup is what separates useful runs from `unverified` ones:

1. **Install and enable** the plugin (above). Nothing is written to your repo yet.
2. **Give it gates to verify against.** orchestra's whole "nothing lands unverified" story depends on deterministic checks it can run — `test` / `typecheck` / `lint` scripts in `package.json`, a `Makefile`, or CI config. With no runnable gate, every implementation result is capped at `unverified` (honestly, not silently). If your repo has none, add at least a test script before expecting engine-mode value.
3. **Point it at a source of truth.** A `CLAUDE.md` or `AGENTS.md` is what the agents conform to (F1); a repo without one gets weaker, less-grounded results. If you don't have one, `/orchestra:analyze` can propose the sections worth adding.
4. **Run `/orchestra:init`.** It probes your gates and seed tools, arm-checks the gates (a known-bad probe, so a gate that can't fail is flagged), caches everything to `.orchestra/config.json`, and offers the `.gitignore` line. Idempotent — safe to re-run.
5. **Set up the team (optional).** Commit a `.claude/settings.json` that adds this marketplace and enables `orchestra` (see [Vendoring](#vendoring)) so every contributor gets it on session start — no per-developer install.
6. **First run cheap.** Start with `/orchestra:conduct --no-workflows <a small read-only task>` — inline mode is the simpler, more-tested path and costs far less than a full engine fan-out while you learn the shape of a run. Graduate to engine mode (Dynamic Workflows on) once you trust it.
7. **Let it accumulate.** Each run writes to `.orchestra/runs/<runId>/` and feeds the next run as context; lessons are drafted but only recorded when you approve them one at a time. `/orchestra:analyze` later reads that history back to suggest harness improvements.

Optional but high-leverage: install `superpowers:brainstorming` / `superpowers:writing-plans` (write-mode runs reuse them for the design phase), and the `knip` / `jscpd` seed tools for quality/cleanup runs.

### Monorepos and workspaces

In a pnpm/turbo/nx workspace, two things differ from a single-package repo, and `/orchestra:init` probes for both:

- **Which gate runs.** Root gates usually fan out across every package (`turbo test`, `nx test`) — correct but slow to baseline on every run. `init` records the root gate and, where relevant, per-package gates, so a run scoped to one package can use that package's cheaper gate instead of the whole-workspace fan-out. Override anytime by editing `gates` in `.orchestra/config.json`.
- **Worktree hydration for write mode.** Write-mode runs happen in an isolated `git worktree`, and a fresh worktree has no `node_modules` or generated files — so gates can't run there until dependencies are installed. `init` detects this (gitignored `node_modules` + a lockfile, plus any codegen the gates need) and proposes a `worktreeSetup` command (e.g. `pnpm install --frozen-lockfile && pnpm codegen`) stored in `.orchestra/config.json`; the coder runs it in its worktree before gating. If no setup is configured and one is needed, write-mode results honestly cap at `unverified` rather than claiming a `confirmed` the un-hydrated worktree never actually verified.

If your two source-of-truth files disagree by design (e.g. a CLAUDE.md that corrects drift in a larger AGENTS.md), `init` also records which one wins in `sourceOfTruth` so agents conform to the primary, not the stale copy.

## Usage

`/orchestra:init` is a real slash command; `/orchestra:conduct` and `/orchestra:analyze` are Skills invoked by their trigger phrasing, not registered slash commands — if typing `/orchestra:conduct` doesn't surface, describe the task in natural language ("orchestrate this…", "conduct a run to…") and the skill triggers instead.

`/orchestra:conduct <task>` orchestrates read-only work: decompose, route each subtask to its model tier, verify, synthesize a report.
`/orchestra:conduct implement <change>` switches to write mode — every write happens in an isolated git worktree, and orchestra reports a diff plus judge evidence but never commits, pushes, or merges. Write-mode runs open with a design phase — brainstorm → spec → plan (reusing `superpowers:brainstorming` and `superpowers:writing-plans` when installed, a condensed built-in otherwise) — before any code is written; trivial one-file changes skip it.
Defect-shaped requests ("find bugs", "audit for issues") route automatically to the dedicated bug-hunt engine instead of the general conductor.
Review-shaped requests ("review this PR", "is this safe to merge") route to the `review-pr` skill: it sorts the change into a lane by the most sensitive file it touches (auto / second-opinion / human), flags PRs that change *how* CI checks (`continue-on-error`, skipped tests, lowered thresholds), enumerates the blast radius, requires each new test to fail on the merge base, and reports only findings that survived refutation — read-only, with a tamper check on its own starting point.
`goal-loop` is the standalone adversarial-rounds skill (Round 0 grounded, every load-bearing claim run, stop only after a fully dry round) for plans and audits where a confident first pass hides gaps.
The engine modes need Dynamic Workflows — Claude Code v2.1.154+, enabled in `/config` on plans where it's off by default. Pass `--no-workflows` (`/orchestra:conduct --no-workflows <task>`) to skip the engines and run everything inline via the Agent tool; orchestra takes the same inline fallback automatically when the Workflow tool is unavailable or denied, and states the fallback and its reason in the run report.
`/orchestra:analyze [focus]` audits this repo's agentic harness and orchestra's fit to it — CLAUDE.md coverage, gate health (including unarmed gates), verification patterns from run history, bug-hunt lenses, `.claude/` components worth adding.
It is suggest-only: every proposed change is shown as a diff and applied one at a time on approval, and it runs inline (no Dynamic Workflows requirement).

**Cost:** a conduct run fans out across up to six model tiers, three of them at the opus/high tier (planner, judge, synthesist), so a full engine run costs meaningfully more than a single chat turn. Use `--no-workflows` for the cheaper inline path, or scope the task narrowly, when cost matters more than the deterministic engine's structure.

## How a run flows

```mermaid
flowchart TD
    T["task"] --> M{"mode selection"}
    M -->|"harness-shaped"| AZ["analyze — setup audit"]
    M -->|"small or --no-workflows"| I["inline — Agent tool dispatch"]
    M -->|"defect-shaped"| BH["bug-hunt engine"]
    M -->|"review-shaped"| RV["review-pr — lane + evidence"]
    M -->|"general multi-part"| C["conductor engine"]
    M -->|"odd-shaped"| CO["compose — bespoke workflow script"]
    C --> TR["planner triage — typed subtask graph"]
    TR --> R{"routing table"}
    R -->|"search"| S["scout — haiku / low"]
    R -->|"analysis"| A["analyst — sonnet / medium"]
    R -->|"implementation"| W["coder — sonnet / medium — isolated worktree"]
    S --> J["judge — opus / high — fail-closed verify"]
    A --> J
    W --> J
    J -->|"confirmed / unverified / refuted / blocked"| G{"gap check — planner"}
    G -->|"new subtasks"| R
    G -->|"empty — exhaustive"| SY["synthesist — opus / high"]
    SY --> REP["report — .orchestra/runs/runId/"]
    REP --> L["lessons — human approve / edit / reject"]
```

Bug-hunt runs the same Verify discipline with two adversarial verdicts per finding; inline mode follows the same table without the engine's deterministic loop.

### Verification pipeline (write mode)

The single `judge` node above expands into orchestra's most differentiated mechanism — a deterministic gauntlet before any implementation is called done. A write-safety hook denies commits at the tool level; a placeholder scanner refutes stubs before a judge is even spent; and the judge's own verdict is structured as a truth/artifact/wiring triad that the engine refuses to round up.

```mermaid
flowchart TD
    CO["coder — writes in an isolated worktree"] --> HK{"write-safety hook (PreToolUse)"}
    HK -->|"git commit / push / merge"| DENY["denied — the human lands every change"]
    HK -->|"edits only"| RPT["coder report"]
    RPT --> PS{"placeholder scan — grep changed files"}
    PS -->|"TODO / not-implemented / skipped-test"| REF1["refuted — no judge spent"]
    PS -->|"clean"| JG["judge — run gates, quote output"]
    JG --> TRI{"triad verdict: truth / artifact / wiring"}
    TRI -->|"any check ≠ pass / gate exit ≠ 0"| REF2["refuted (engine belt)"]
    REF1 -->|"rework ≤ maxRework (default 2)"| CO
    REF2 -->|"reason + gate exit codes"| CO
    TRI -->|"triad missing / verdict malformed"| UNV["unverified — fail-closed"]
    TRI -->|"judge died"| UNV
    TRI -->|"all pass + not refuted"| CONF["confirmed"]
```

A refuted change goes back to a coder with the judge's reason and the gate exit codes, starting from the previous attempt's diff in a fresh worktree; after `maxRework` reworks (default 2) it stays refuted. `unverified` never loops. Every non-green path lands as `refuted` or `unverified`, never `confirmed` — a judge can't confirm by omission, and an implementation verdict without the full triad is treated as un-enforced and demoted. Enforcement strength varies by harness (hook on Claude Code, per-agent permissions on OpenCode, a run-scoped guard on Pi, opt-in policy files elsewhere) — see the [Verification](#verification) section.

## How it routes

| Class | Agent | Model / effort | Isolation |
|---|---|---|---|
| (triage / gap check) | orchestra:planner | opus / high | none |
| search | orchestra:scout | haiku / low | none |
| analysis | orchestra:analyst | sonnet / medium | none |
| implementation | orchestra:coder | sonnet / medium | worktree |
| judgment | orchestra:judge | opus / high | none |
| synthesis | orchestra:synthesist | opus / high | none |

The big model plans and judges; cheap tiers execute.
Decomposition (`planner`) and verification (`judge`, `synthesist`) are the highest-leverage judgments in a run and never get delegated downward, while mechanical, high-volume work — search, analysis, implementation guided by an explicit prompt — runs on cheaper tiers because correctness is carried by the judge, not the executor's tier.

orchestra's six tiers are named for legible, accountable run reports — see [`plugins/orchestra/SOUL.md`](plugins/orchestra/SOUL.md).

## Verification

Verification is fail-closed by contract, with one deliberate exception made honestly: triage may waive verification for non-load-bearing subtasks, and waived results are always reported as `unverified` (never `confirmed`) with the waiver stated.
Beyond that: a judge is never the producer of what it verifies, deterministic gates (tests, typecheck, lint) are quoted rather than asserted, and a verifier that dies or can't run leaves the result `unverified` — never "probably fine".
Gates are baselined before work begins — each gate runs once up front so pre-existing failures aren't claimed or hidden by the run — and a run that finds no runnable gates is flagged as such, with implementation results capped at `unverified`.
Gates are also arm-checked, not just baselined: each one is probed against a known-bad fixture (a deliberately failing test, a deliberate type error, a lint violation) in a disposable copy, and the armed/unarmed result is cached in `.orchestra/config.json` — a gate that stays green on known-bad input is unarmed, and results verified only by an unarmed gate are demoted to `unverified`.
Implementation verdicts add a deterministic belt-and-braces layer: a placeholder scanner (`scripts/placeholder-scan.mjs`) greps changed files for TODO/not-implemented/skipped-test markers before the judge even opens the diff, and the judge's own verdict is structured as a truth/artifact/wiring triad — engine-enforced, so an unknown check never yields a pass.
Gate evidence is exit codes, not prose: the judge runs the gates through `scripts/run-gates.mjs` and copies the per-gate `{command, exitCode}` results into its verdict, and the engine confirms only when every configured gate reports exit 0 — any non-zero exit refutes, and a missing gate, a gate that couldn't run (`exitCode: null`), or no gates at all is `unverified`. Honest limit: Workflow engines cannot spawn processes, so the exit codes are still relayed by the judge agent rather than observed by the engine itself; the script makes them mechanical to copy, and the engine refuses to confirm without them.
This discipline is written up standalone in the `verify-before-done` skill (`plugins/orchestra/skills/verify-before-done/SKILL.md`).
It works whether or not a run is in progress — invoke it any time a completion claim needs re-deriving rather than trusting.

The never-commit contract above is backed by a real mechanism on Claude Code, not just prose: a `PreToolUse` hook (`plugins/orchestra/hooks/scripts/write-safety.mjs`) denies `git commit`/`push`/`merge` from orchestra's own agents by default, plus a read-only deny-list for the scout/analyst/planner/judge/synthesist tiers. Opt out per repo with `.orchestra/config.json`'s `{"enforcement":{"blockGitWrites":false}}` — read from the **committed** `HEAD` copy, so an agent editing its working tree can't switch the guard off (`git add -f` it if `.orchestra/` is gitignored); orchestra agents are also denied any write to `.orchestra/*.json`. The hook fails closed: unreadable input or an internal error asks you rather than allowing. Or disable every Claude Code hook (this one included) with `"disableAllHooks": true` in a `settings.json`. Honest limits: the hook's bash-write detection is a heuristic deny-list (segment-split + wrapper-unwrapping, not a real shell parser), and it only fires for orchestra's own agent-scoped tool calls — it does not touch your own top-level session. Enforcement strength varies by harness: hook-enforced on Claude Code, permission-enforced per agent on OpenCode, a run-scoped guard on Pi, and opt-in policy files for Codex/Cursor/Antigravity (see each adapter's README, and `docs/install.md` for the one-line pointer to each).

## Lessons

Each run drafts candidate lessons from what it observed, but nothing is learned unilaterally — a human approves, edits, or rejects each candidate one at a time before it's recorded.
There are exactly five entry types: `routing:` (a subtask was mis-tiered), `refuted:` (a claim was disproven and shouldn't be re-litigated), `repo-quirk:` (a fact about the repo learned the hard way), `pattern:` (a composed topology that worked or failed for a task shape), and `deviation:` (an approved, recorded departure from the repo's source of truth — CLAUDE.md/AGENTS.md — with what/why/scope).
A `refuted:` entry may carry an optional `— dont-retry-unless: <condition>` clause; it's only eligible for re-proposal once that condition demonstrably holds, and the new proposal must quote the condition plus the evidence.
Recording a `deviation:` lesson is honestly adjacent to the source of truth, not inside it — `.orchestra/lessons.md` isn't CLAUDE.md/AGENTS.md itself, so the entry should prompt the human to update those files directly when the deviation is permanent.
Approved entries land in `.orchestra/lessons.md`; rejected ones go to `.orchestra/lessons-rejected.md` so they aren't re-proposed.
In a non-interactive session, candidates are written to `.orchestra/runs/<runId>/lessons-pending.md` instead — that queue is never read as triage context and never auto-promoted, only surfaced for review at the next interactive session.
`/orchestra:analyze` closes the loop the other way: it reads run history and lessons as evidence and proposes improvements to the harness that produced them.

## Other CLIs

| CLI | Ceiling |
|---|---|
| Claude Code | Full: deterministic engines (conductor, bug-hunt) + compose mode + human-approved lessons |
| Cursor | Native plugin (agents, skills, commands via this repo's Cursor marketplace, `plugins/orchestra/adapters/cursor/`) — no deterministic workflow engine |
| Codex | Native plugin (skills, `plugins/orchestra/adapters/codex/.codex-plugin/`) + agents/profiles/`AGENTS.md` as no-plugin fallback (Codex plugins can't declare subagents) — no deterministic workflow engine |
| OpenCode | Real per-agent model routing + inline orchestration + doctrine (`plugins/orchestra/adapters/opencode/`) — no engine equivalent |
| Pi | Native single-file extension (`conduct` command + real model pinning via `pi.setModel`, `plugins/orchestra/adapters/pi/`) — sequential, doctrine-driven; no subagent dispatch |
| Antigravity | Native plugin (skills + rules, `plugins/orchestra/adapters/antigravity/`) + `AGENTS.md` as no-plugin fallback — agents/ subagent format pending (unpublished by docs) |

**Fleet order, most to least capable:** Claude Code > OpenCode > Cursor / Codex > Antigravity > Pi. Capability here tracks how much of the engine + parallel-subagent machinery each CLI can host — not how good the CLI itself is. This is the single authoritative ranking; each adapter README references it rather than re-deriving its own.

Claude Code is the only target with a Workflow-tool equivalent, so it alone gets the deterministic engines and composed scripts.
Cursor and Codex ship as native plugins installable through each CLI's own marketplace/plugin machinery; Codex's plugin schema only supports skills, so its tier agents, effort profiles, and `AGENTS.md` doctrine remain a manually-installed fallback layer alongside the plugin.
OpenCode gets genuine per-agent model-tier routing plus inline orchestration.
Pi gets a native command and real (sequential) model pinning, but no API to dispatch isolated subagents in parallel.
Antigravity ships a native plugin (`skills/conduct/SKILL.md` in the Codelab-verified skill format, plus a `rules/` doctrine file in an inferred-but-flagged format) staged to `~/.gemini/antigravity-cli/plugins/`, per the official docs at antigravity.google/docs/cli/using; its subagent *definition file* format remains unpublished, so per-tier agents stay a manual, doctrine-driven fallback (see the adapter's README for the full research trail and permissions-posture suggestions).

## Conformance

**[Orchestrated Coding spec](https://github.com/vnovick/orchestrated-coding) v0.2: L1 (Orchestrated), L2-ready — merge authority withheld by design.**
Evidence and the self-assessment row live in the spec repo's [IMPLEMENTATIONS.md](https://github.com/vnovick/orchestrated-coding/blob/main/IMPLEMENTATIONS.md).
Evidence map: isolation = worktree-mandatory writes (`plugins/orchestra/skills/conduct/SKILL.md` §0.6, engines' `isolation: 'worktree'`); gates = judge + deterministic checks (`plugins/orchestra/agents/judge.md`, engine Verify phases), with gates baselined before work, arm-checked against a known-bad fixture and cached as `gatesValidated` in `.orchestra/config.json`, and zero-gate or unarmed-gate runs flagged (the F3 validated-gates posture); handoffs = `.orchestra/runs/` artifacts read back in as `priorRuns` on the next run; dependency fail-safe = the conductor's wave scheduler, which treats an unresolved or dead dependency as unmet rather than assuming it's satisfied.
One honest caveat on the gates evidence: triage may waive per-subtask verification for non-load-bearing work, and the engine reports those results as `unverified` with an explicit waiver flag — the L1 claim rests on verified results never being minted without a judge or gate, not on every subtask being verified.
Human merge authority is the never-commit contract: orchestra always stops at a diff.
The documented L2 path is an opt-in `autoLand` mode with a human-only hold list, left on the roadmap rather than shipped.

## Development

```
pnpm install && pnpm test
```

Engines (`plugins/orchestra/workflows/conductor.js`, `bug-hunt.js`) are plain JavaScript written for the Workflow tool runtime — no imports, no fs, no `Date.now()`/`Math.random()`.
They're exercised through a stubbed harness in `tests/harness.mjs` rather than run against a live model.
The routing table is duplicated by necessity across `plugins/orchestra/skills/routing-doctrine/SKILL.md`, `conductor.js`, and `bug-hunt.js` (engines must stay self-contained); `tests/skills.test.mjs` guards that all three stay in sync.
Run `pnpm typecheck` for the JSDoc-based type check over the tests/harness (`jsconfig.json` scopes it to `tests/**/*.mjs`); the engines themselves are deliberately excluded — a top-level `return` is illegal in ordinary ESM — and are instead validated by running them through the vitest harness.

### Vendoring

Teams don't need per-developer plugin installs: commit a `.claude/settings.json` that adds this marketplace and enables the `orchestra` plugin, and every contributor gets it on session start.
If you want a true fork, copy `plugins/orchestra/` into your repo's `.claude/` manually — the copy is yours and no longer receives plugin updates.

## Troubleshooting

- **Engine won't launch / falls back to inline unexpectedly** — check Dynamic Workflows is enabled (`/config`, Claude Code v2.1.154+), or pass `--no-workflows` explicitly if you want the inline path anyway.
- **Write-safety hook isn't denying `git commit`/`push`/`merge`** — confirm the `orchestra` plugin is enabled and that hooks aren't disabled (`"disableAllHooks": true` in `settings.json`), and check the committed `.orchestra/config.json` (`git show HEAD:.orchestra/config.json`) doesn't have `{"enforcement":{"blockGitWrites": false}}` — the working-tree copy is ignored inside a git repo.
- **Run reports "no gates found" / results capped at `unverified`** — add `test`/`typecheck`/`lint` scripts the run can discover, or point at them explicitly in `.orchestra/config.json`.
- **A gate stays green even against known-bad input ("unarmed")** — the gate is checking the wrong thing (wrong script, misconfigured test path); fix the gate itself, then re-run `/orchestra:init` to re-probe and re-cache `gatesValidated`.
- **Agents seem expensive** — see Usage → Cost above; scope the task narrower or use `--no-workflows`/inline mode.
- **A slash command doesn't surface** — `/orchestra:conduct` and `/orchestra:analyze` are Skills, not commands; see Usage above.
- **Uninstalling / disabling** — Claude Code: `/plugin` → disable or uninstall `orchestra` (or remove the marketplace + plugin entries from a vendored `.claude/settings.json`); restart the session. Your `.orchestra/` state (run history, `lessons.md`) is left untouched — delete the directory if you also want to drop it. Other harnesses: remove the adapter you installed (the plugin/extension entry, or the copied files under `.opencode/`/`.pi/extensions/`/`~/.codex/`) plus any enforcement snippet you added — each adapter README notes its own removal step.

## Contributing

See `CONTRIBUTING.md` for the dev loop, the routing-table sync constraint, and the engine runtime constraints. Release history is in `CHANGELOG.md`.

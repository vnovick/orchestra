# orchestra

**Model-routing orchestration for Claude Code.** The big model plans and judges; cheaper models do the mechanical work; nothing is reported as done unless an independent judge and your own gates (tests, typecheck, lint) back it up.

orchestra runs on the same session model as Fable's built-in orchestration. What it adds is structure that Fable otherwise leaves to judgment:

- **A fixed routing table** — every subtask is typed and sent to a pinned model tier.
- **Fail-closed verification** — a judge that dies, a malformed verdict, or missing gate evidence means `unverified`, never `confirmed`.
- **Isolated writes** — code changes happen in throwaway git worktrees. orchestra never commits, pushes, or merges; you do.
- **Human-approved learning** — each run proposes lessons; you approve, edit, or reject each one.

For a side-by-side with plain Fable orchestration, see [`docs/fable-comparison.md`](docs/fable-comparison.md). orchestra follows the [Orchestrated Coding](https://github.com/vnovick/orchestrated-coding) discipline.

> **Status: v0.0.1, pre-1.0.** The engines are tested against a stubbed Workflow runtime (see [Development](#development)), not yet end-to-end in a live Claude Code session. Hook enforcement, worktree isolation, and fail-closed verification each rely on runtime behavior that is documented but not yet observed — [`docs/smoke-test.md`](docs/smoke-test.md) is the checklist that confirms them. Until then, treat engine-mode output as promising but unproven; inline mode (`--no-workflows`) follows the same rules on a simpler code path.

---

## Contents

- [Install](#install)
- [Quick start](#quick-start)
- [What's included](#whats-included)
- [How a run works](#how-a-run-works)
- [Verification](#verification)
- [Write safety](#write-safety)
- [Repo setup and configuration](#repo-setup-and-configuration)
- [Lessons](#lessons)
- [Other CLIs](#other-clis)
- [Conformance](#conformance)
- [Development](#development)
- [Troubleshooting](#troubleshooting)

---

## Install

In a Claude Code session:

```
/plugin marketplace add vnovick/orchestra
/plugin install orchestra@vnovick
```

The second command installs **and** enables the plugin. Restart or reload the session to load it. Skills, agents, and the hook are available in every repo from then on — no per-repo install.

**For a team:** commit a `.claude/settings.json` that adds this marketplace and enables `orchestra`. Everyone gets it on their next session.

**Other CLIs** (Cursor, Codex, OpenCode, Antigravity, Pi): see [`docs/install.md`](docs/install.md).

---

## Quick start

1. **Run `/orchestra:init`** in your repo. It finds your gate commands, checks they can actually fail, and saves what it found to `.orchestra/config.json`. It shows you a plan first and changes nothing you didn't approve.
2. **Try a cheap read-only run:**
   ```
   /orchestra:conduct --no-workflows explain how authentication works in this repo
   ```
3. **Make a change** once you trust it:
   ```
   /orchestra:conduct implement <change>
   ```
   You get a diff in a worktree plus the judge's evidence. Nothing is committed.

> If typing `/orchestra:conduct` doesn't bring up the skill, describe the task in plain words — "orchestrate this…", "conduct a run to…" — and it triggers.

**What makes runs useful:** orchestra verifies against *your* repo. Without a runnable test, typecheck, or lint command, every code change is reported `unverified`. A `CLAUDE.md` or `AGENTS.md` gives the agents rules to follow; without one, results are less grounded.

**Cost:** a full engine run uses up to six model tiers, three of them at the top tier (planner, judge, synthesist). It costs much more than a single chat turn. Use `--no-workflows` or a narrow task when cost matters.

---

## What's included

### Commands and skills

| Name | Type | What it does |
|---|---|---|
| `/orchestra:init` | command | Sets up `.orchestra/` in a repo: finds gates, checks they can fail, records config. Optionally offers installs for other CLIs it detects. Re-running is safe. |
| `conduct` | skill | The main entry point. Picks a mode for the task and runs it. Add `implement` for write mode, `--no-workflows` for inline mode. |
| `review-pr` | skill | Read-only review of a PR, branch, or diff. Triggers on "review this PR", "is this safe to merge". |
| `goal-loop` | skill | Adversarial rounds for plans and audits: keep attacking the last round until a full round finds nothing new. |
| `analyze` | skill | Audits your repo's agent setup (CLAUDE.md, gates, `.claude/`, run history) and proposes changes, one approval at a time. |
| `verify-before-done` | skill | The verification rules on their own. Use any time a "done" claim needs checking, inside or outside a run. |
| `routing-doctrine` | skill | The routing table and the reasoning behind it. |

### Agents (model tiers)

| Agent | Persona | Model / effort | Role | Can write |
|---|---|---|---|---|
| `orchestra:planner` | Atlas | opus / high | Breaks the task into typed subtasks; checks for gaps between rounds | no |
| `orchestra:scout` | Recon | haiku / low | Gathers facts: search, list, extract | no |
| `orchestra:analyst` | Trace | sonnet / medium | Reasons within one area: trace, compare, explain | no |
| `orchestra:coder` | Forge | sonnet / medium | Implements one change, in an isolated worktree | **yes** |
| `orchestra:judge` | Crucible | opus / high | Tries to refute a result; demands quoted evidence | no |
| `orchestra:synthesist` | Ledger | opus / high | Writes the final report | no |

The principle: planning and judging decide quality, so they get the strongest model; search, analysis, and guided implementation run cheaper because the judge — not the worker's tier — carries correctness. Personas are described in [`plugins/orchestra/SOUL.md`](plugins/orchestra/SOUL.md).

---

## How a run works

`conduct` first picks a mode from the shape of the task:

| Task shape | Mode |
|---|---|
| Small (≤3 subtasks), or `--no-workflows`, or the Workflow tool is unavailable | **Inline** — the session dispatches agents directly |
| General multi-part work | **Conductor engine** |
| "Find bugs", "audit for issues" | **Bug-hunt engine** |
| "Review this PR", "is this safe to merge" | **`review-pr` skill** |
| Odd shapes (tournaments, staged escalation, open-ended discovery) | **Compose** — a one-off workflow script that must follow the same rules |
| "Improve my agent setup" | **`analyze` skill** |

The two engines need Dynamic Workflows (Claude Code v2.1.154+, enabled in `/config`). When the Workflow tool isn't available, `conduct` falls back to inline mode and says so in the report.

### Conductor engine

```mermaid
flowchart TD
    T["task"] --> TR["planner: split into typed subtasks"]
    TR --> R{"routing table"}
    R -->|"search"| S["scout"]
    R -->|"analysis"| A["analyst"]
    R -->|"implementation"| W["coder (isolated worktree)"]
    S --> V{"verify flag set?"}
    A --> V
    V -->|"yes"| J["judge"]
    V -->|"no — waived"| U["unverified (waiver stated)"]
    W --> JI["judge + engine checks (see Verification)"]
    J --> G{"planner: gap check"}
    JI --> G
    U --> G
    G -->|"new subtasks"| R
    G -->|"none — exhaustive"| SY["synthesist: final report"]
    SY --> REP[".orchestra/runs/runId/"]
    REP --> L["lesson candidates for you to approve"]
```

- **Triage** gets two attempts. If both fail, the run aborts rather than execute a bad plan.
- **Dependencies:** a subtask only starts after its prerequisites are confirmed (or deliberately waived). A failed or missing prerequisite blocks it. Dependents receive their prerequisites' output, capped at 4,000 characters each, with waived results marked `UNVERIFIED`.
- **Rounds:** after each round the planner checks for gaps. Defaults: at most 2 rounds; the run stops early if the token budget falls below 50k.
- **Results** land in one of four buckets: `confirmed`, `unverified`, `refuted`, `blocked`. The report keeps them separate and states what wasn't covered.

### Bug-hunt engine

- Six lenses run in parallel by default: correctness, security, silent failures, resource leaks, test integrity, duplication.
- Every new finding gets **two judges**: one tries to refute it, one tries to reproduce it.
  - Both say it holds → `confirmed`. Both refute → listed in `refutedTrail`. Split, malformed, or a judge died → `suspected`.
- Stops after two rounds in a row that find nothing new (`exhaustive: true`), or after 4 rounds, or below a 60k token budget. A lens that crashed makes its round inconclusive, and it's reported in `coverage.failedLenses`.
- Up to 30 findings are verified per round; the rest are reported as `suspected`.
- Approved `refuted:` lessons are passed to every finder and judge, so a claim already disproven in your repo isn't raised again.

### Inline mode

The same routing table and verification rules, run by the session itself through the Agent tool. There's no deterministic loop, cached resume, or budget floor — the report says so when a run used inline mode.

---

## Verification

### Code changes

```mermaid
flowchart TD
    CO["coder: change in an isolated worktree"] --> PS{"placeholder scan of the coder's report"}
    PS -->|"TODO / not implemented / skipped test"| REF["refuted"]
    PS -->|"clean"| JG["judge: run gates via run-gates.mjs, run placeholder-scan.mjs, report truth / artifact / wiring"]
    JG -->|"judge refutes"| REF
    JG -->|"judge died, verdict malformed, or no triad"| UNV["unverified"]
    JG -->|"judge passes it"| EC{"engine checks the verdict"}
    EC -->|"any gate exit ≠ 0"| REF
    EC -->|"any triad check ≠ pass"| REF
    EC -->|"gate evidence missing, null, or empty"| UNV
    EC -->|"all gates exit 0, all checks pass"| CONF["confirmed"]
    REF -->|"rework ≤ 2 (maxRework)"| CO
```

Step by step:

1. **Placeholder scan.** Before spending a judge, the engine scans the coder's report for stub markers (`TODO`, `FIXME`, "not implemented", skipped tests, stub throws). Any hit refutes.
2. **The judge** runs in the coder's worktree. It runs every configured gate through [`scripts/run-gates.mjs`](plugins/orchestra/scripts/run-gates.mjs), which prints each gate's exit code, and runs [`scripts/placeholder-scan.mjs`](plugins/orchestra/scripts/placeholder-scan.mjs) over changed and untracked files. Its verdict has three checks:
   - **truth** — the claimed behavior holds, shown by quoted output
   - **artifact** — the claimed files exist with real content
   - **wiring** — the change is actually connected (imported, called, registered)
3. **The engine checks the verdict**, not just the judge's word:
   - the judge refutes → `refuted`
   - any gate with a non-zero exit → `refuted`, even if the judge passed it
   - any of the three checks not `pass` → `refuted`
   - a configured gate missing from the evidence, a gate that couldn't run, or no gate evidence at all → `unverified`
   - a missing triad, a malformed verdict, or a dead judge → `unverified`
   - only all-pass with every gate at exit 0 → `confirmed`
4. **Rework.** A refuted change goes back to a coder with the judge's reason, the gate exit codes, and the previous report. The new attempt starts from the previous diff in a fresh worktree. After 2 reworks (`maxRework`; `0` turns it off), or when the budget runs low, it stays refuted. `unverified` results are never retried.

> **Pre-existing failures:** in engine mode, *any* non-zero gate exit refutes — the engine doesn't compare against a baseline. If a gate already fails before the run, fix it or leave it out of `gates`, or every change will be refuted.

### Other results

- Search and analysis results get one judge, told to prove the result is a false positive and to refute when uncertain.
- Triage may mark a subtask as not needing verification. Its result is always reported `unverified` with the waiver stated.

### Rules the orchestrating model follows

These are instructions in the `conduct` skill and `init` command, not engine code:

- **Baseline:** run each gate once before work starts and record what already fails, so pre-existing failures aren't claimed or hidden.
- **Arm check:** in a disposable copy, feed each gate a known-bad input (a failing test, a type error, a lint violation) and expect it to fail. The result is cached as `gatesValidated` in `.orchestra/config.json`. A gate that stays green is reported as unarmed, and results that rely only on it are reported as `unverified`.
- **No gates:** if no gate can run, the report says so and caps code changes at `unverified`.

### Known limits

- Workflow engines can't run processes, so gate exit codes are relayed by the judge agent rather than observed by the engine. `run-gates.mjs` makes them mechanical to copy, and the engine won't confirm without them.
- The engines haven't yet run end-to-end in a live session — see the status note at the top.

---

## Write safety

A `PreToolUse` hook ([`hooks/scripts/write-safety.mjs`](plugins/orchestra/hooks/scripts/write-safety.mjs)) checks every Bash, Write, Edit, and NotebookEdit call made by orchestra's own agents. It never touches your own session or other plugins' agents.

| Rule | Applies to | Blocks |
|---|---|---|
| No landing changes | all orchestra agents | `git commit`, `push`, `merge`, `pull`, `rebase`, `cherry-pick`, `revert`, `am`, the plumbing behind commits (`commit-tree`, `update-ref`, `fast-import`, `symbolic-ref` writes), and `gh pr merge` |
| Read-only tiers | scout, analyst, planner, judge, synthesist | Write/Edit/NotebookEdit, file redirects, `rm`/`mv`/`cp`/`tee` and similar, `sed -i`, and git commands that change the repo |
| Guardrails are off-limits | all orchestra agents | Writing `.orchestra/*.json` or `.orchestra/lessons*.md`, by file tools or Bash (`.orchestra/runs/` stays writable) |

- **Fails closed:** if the hook can't read its input or hits an error, it asks you instead of allowing the call.
- **Opting out:** set `{"enforcement": {"blockGitWrites": false}}` in `.orchestra/config.json` and **commit it**. Inside a git repo the hook reads only the committed `HEAD` copy, so an agent can't switch it off by editing its working tree. If `.orchestra/` is gitignored, use `git add -f .orchestra/config.json`. Only the first rule is affected.
- **Limits:** Bash detection is a heuristic deny-list (splits commands and unwraps `sh -c`-style wrappers), not a real shell parser.

`"disableAllHooks": true` in a `settings.json` disables this hook along with every other one.

---

## Repo setup and configuration

`/orchestra:init` inventories the repo, shows one plan as a table (`create` / `exists — skip` / `update — diff shown`), and runs only the rows you approve. It never overwrites a file the plan didn't show. In a non-interactive session it writes the plan to `.orchestra/init-pending.md` and does nothing else.

What it can set up:

- `.orchestra/runs/`, `.orchestra/lessons.md`, `.orchestra/lessons-rejected.md`
- `.orchestra/config.json` (see below)
- a `.orchestra/` line in `.gitignore` — recommended unless the team wants to share run history and lessons
- a short "orchestra" section in `CLAUDE.md` or `AGENTS.md`
- installs for other CLIs it detects in the repo (Codex, Cursor, Antigravity, Pi, OpenCode)

### `.orchestra/config.json`

| Key | What it holds |
|---|---|
| `gates` | Gate commands found in `package.json` scripts, a Makefile, or CI config. In monorepos, both the root gate and per-package gates, so a scoped run can use the cheaper one. |
| `gatesValidated` | Arm-check result per gate: `"armed"` or `"unarmed"` |
| `seedTools` | Whether `knip` and `jscpd` are available. Quality and cleanup runs use them for recon; orchestra never installs them. |
| `worktreeSetup` | Command that prepares a fresh worktree before gates can run, e.g. `pnpm install --frozen-lockfile && pnpm codegen`. Empty for self-contained repos. Without it, gates in a worktree that needs it can't run, and results cap at `unverified`. |
| `sourceOfTruth` | When both `CLAUDE.md` and `AGENTS.md` exist and one overrides the other, which one wins |
| `enforcement.blockGitWrites` | `true` by default. See [Write safety](#write-safety). |
| `review.lanes` | Optional. Overrides which paths `review-pr` puts in each lane. |

### Write mode

`/orchestra:conduct implement <change>`:

- **Design first.** For anything bigger than a one-file change, the run starts with a design step. If `superpowers:brainstorming` is installed, it's used (its spec and plan land where that skill puts them, under your repo's docs/superpowers folder); otherwise orchestra drafts a short brief for your approval and saves `spec.md` and `plan.md` in the run directory.
- **Then the plan is executed** through coders in isolated worktrees, verified as described above.
- **You get** each worktree path, a diff summary, and the judge's evidence. Nothing is committed.

Each run writes `report.md` and per-subtask results to `.orchestra/runs/<runId>/`. The five most recent reports are read as context by the next run.

---

## Lessons

At the end of a run, orchestra drafts lesson candidates. Nothing is recorded without you: each candidate is shown with its evidence, and you approve, edit, or reject it.

There are five types:

| Type | Records |
|---|---|
| `routing:` | A subtask was sent to the wrong tier |
| `refuted:` | A claim was disproven — don't raise it again. May end with `— dont-retry-unless: <condition>`. |
| `repo-quirk:` | A fact about the repo learned the hard way |
| `pattern:` | A composed workflow shape that worked or failed |
| `deviation:` | An approved departure from `CLAUDE.md`/`AGENTS.md`. Since `lessons.md` isn't those files, update them too if the change is permanent. |

- Approved → `.orchestra/lessons.md`. Rejected → `.orchestra/lessons-rejected.md`, so they're never proposed again.
- In a non-interactive session, candidates go to `.orchestra/runs/<runId>/lessons-pending.md`. They're never read as context and never promoted automatically.
- Lessons inform planning only. They can't skip a verification or overrule fresh evidence.
- Past ~200 entries, orchestra proposes a compaction through the same approval flow.

---

## Other CLIs

Only Claude Code has a Workflow tool, so only Claude Code gets the engines and compose mode. The other adapters carry the agents and rules at whatever level each CLI supports.

| CLI | What you get | Write safety |
|---|---|---|
| **Claude Code** | Everything: engines, compose mode, all skills, lessons | Hook, on by default |
| **OpenCode** | Per-agent model routing, inline orchestration, `/conduct` | Per-agent permissions, on by default |
| **Cursor** | Native plugin: agents, skills, `/conduct` | Opt-in hook snippet |
| **Codex** | Native plugin (skills only); agents, profiles, and `AGENTS.md` as a manual add-on | Opt-in execpolicy rules file |
| **Antigravity** | Native plugin (skill + rules); no per-tier agents yet | Opt-in settings deny-list |
| **Pi** | Extension with `/conduct` and model pinning; runs sequentially, no subagents | Guard during `/conduct` runs |

Most to least capable: Claude Code > OpenCode > Cursor / Codex > Antigravity > Pi. Install steps and details: [`docs/install.md`](docs/install.md) and each adapter's README under `plugins/orchestra/adapters/`.

---

## Conformance

Self-assessed against the [Orchestrated Coding spec](https://github.com/vnovick/orchestrated-coding) v0.2: **L1 (Orchestrated), L2-ready.** Merge authority stays with you by design. The assessment is recorded in the spec repo's [IMPLEMENTATIONS.md](https://github.com/vnovick/orchestrated-coding/blob/main/IMPLEMENTATIONS.md).

| Requirement | Where it lives |
|---|---|
| Isolation | Coder writes run with `isolation: 'worktree'` (engines and agent definition); `conduct` skill §0 step 6 |
| Gates | Judge agent + engine verdict checks; baseline and arm check in the `conduct` skill and `init` |
| Handoffs | `.orchestra/runs/` reports, read back as `priorRuns`; prerequisite outputs passed to dependents |
| Dependency fail-safe | The conductor's scheduler blocks a subtask whose prerequisite failed or is missing |

Caveat: triage can waive verification for subtasks that don't matter to the result. Those are always reported `unverified`, so the L1 claim is that nothing is ever reported `confirmed` without a judge or gate — not that every subtask is verified. An opt-in auto-land mode (the L2 path) is on the roadmap, not shipped.

---

## Development

```
pnpm install
pnpm test        # vitest
pnpm typecheck   # tsc over tests/**/*.mjs
```

- **Engines** ([`conductor.js`](plugins/orchestra/workflows/conductor.js), [`bug-hunt.js`](plugins/orchestra/workflows/bug-hunt.js)) are plain JavaScript for the Workflow runtime: no imports, no filesystem, no `Date.now()` or `Math.random()`. They're tested through a stubbed runtime in [`tests/harness.mjs`](tests/harness.mjs), not against a live model, and are excluded from the type check (their top-level `return` isn't valid ESM).
- **The routing table is copied** in the `routing-doctrine` skill and both engines, because engines must be self-contained. `tests/skills.test.mjs` fails if they drift.
- **The placeholder patterns are copied** in `conductor.js` and `placeholder-scan.mjs`, between `PLACEHOLDER_PATTERNS_SYNC` markers.
- **`SOUL.md` is generated** from the agents' frontmatter by `scripts/generate-soul.mjs`; don't edit it by hand.

**Forking instead of installing:** copy `plugins/orchestra/` into your repo's `.claude/`. The copy is yours and won't receive updates.

See [`CONTRIBUTING.md`](CONTRIBUTING.md) for the dev loop and [`CHANGELOG.md`](CHANGELOG.md) for release history.

---

## Troubleshooting

**The engine won't start, or the run fell back to inline mode.**
Check that Dynamic Workflows is enabled in `/config` (Claude Code v2.1.154+). Or pass `--no-workflows` to use inline mode on purpose.

**Every code change comes back `unverified`.**
orchestra found no gate it could run. Add `test`/`typecheck`/`lint` scripts, or list them under `gates` in `.orchestra/config.json`. In a monorepo, also set `worktreeSetup` so gates can run in a fresh worktree.

**Every code change comes back `refuted`.**
A gate probably fails before the run starts. Engines refute on any non-zero exit, so fix the gate or remove it from `gates`.

**A gate is reported "unarmed".**
It stayed green on known-bad input, so it's checking the wrong thing (wrong script, wrong test path). Fix the gate, then re-run `/orchestra:init`.

**The hook isn't blocking `git commit`.**
Check that the plugin is enabled, that hooks aren't disabled (`"disableAllHooks": true`), and that the *committed* config doesn't opt out: `git show HEAD:.orchestra/config.json`. The working-tree copy is ignored inside a git repo.

**`/orchestra:conduct` doesn't show up.**
It's a skill, not a command. Describe the task in plain words ("conduct a run to…") and it triggers.

**Runs cost too much.**
Use `--no-workflows`, or give a narrower task.

**Uninstalling.**
Run `/plugin` and disable or uninstall `orchestra` (or remove it from a shared `.claude/settings.json`), then restart. `.orchestra/` (run history, lessons) is left in place — delete it if you don't want it. For other CLIs, remove the adapter files and any write-safety snippet you added; each adapter README lists its removal step.

---

MIT licensed — see [`LICENSE`](LICENSE).

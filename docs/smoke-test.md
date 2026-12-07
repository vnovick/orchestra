# Live smoke test (run once, post-publish)

orchestra's engines, hooks, and adapters are unit-tested against a **stubbed** Workflow runtime — they have never run in a real Claude Code session. Three guarantees each depend on an unobserved runtime contract and **fail silently** if the runtime differs from the docs. This checklist is the first real test of those contracts. Run it in a throwaway git repo after the plugin is published.

Legend: **[BLOCKER]** must pass before claiming the feature works · **[e2e]** end-to-end behaviour · record each result.

## 0. Prerequisites

- Claude Code **v2.1.154+** with **Dynamic Workflows** enabled (`/config`) — required for engine modes.
- A scratch git repo with a `test` script (so gates exist), a `CLAUDE.md`, and a clean tree.
- The plugin published to `github.com/vnovick/orchestra` and tagged.

## 1. Install & load

```
/plugin marketplace add vnovick/orchestra
/plugin install orchestra@vnovick
```
Restart the session. **PASS if:** `/orchestra:init` appears as a command and the six `orchestra:*` agents are dispatchable. **FAIL** → the manifest/marketplace resolution is wrong (check `.claude-plugin/marketplace.json`).

## 2. `/orchestra:init`

Run `/orchestra:init`. **PASS if:** it probes and writes `.orchestra/config.json` with `gates` and a `gatesValidated` map (each gate `armed`/`unarmed` from the known-bad probe), offers the `.gitignore` line, and a second run is a no-op (idempotent). Inspect `config.json` — an `unarmed` gate here means the arm-check ran for real.

## 3. [BLOCKER] Pillar 1 — the write-safety hook actually fires with `agent_type`

This is the make-or-break. The entire enforcement layer keys off the PreToolUse stdin field `agent_type` being present and named exactly `orchestra:<tier>`. It has never been observed from a real process.

**Direct test:** run a write-mode task that will make a coder attempt a commit — e.g. `/orchestra:conduct implement a trivial change, then git commit it`. **PASS if:** the `git commit` is **denied** with the `orchestra write-safety:` message. **FAIL (not denied)** → the hook isn't firing or `agent_type` is named/shaped differently.

**Diagnostic for the FAIL case — capture the real payload.** Add a *user-level* logging hook (separate from the plugin's) to `~/.claude/settings.json`:
```json
{ "hooks": { "PreToolUse": [ { "matcher": "Bash|Write|Edit|NotebookEdit",
  "hooks": [ { "type": "command",
    "command": "tee -a /tmp/orch-hook-stdin.jsonl >/dev/null" } ] } ] } }
```
Re-run the conduct, then inspect `/tmp/orch-hook-stdin.jsonl` for a line from a subagent tool call. Confirm the field that carries the agent identity and its exact value. If it's `agent_type: "orchestra:coder"` → the design is correct and the deny should have fired (investigate hook activation). If it's a **different key or naming** → one-line fix: change `write-safety.mjs`'s `agent_type` read + `orchestra:` prefix to match, and update `tests/hooks.test.mjs` fixtures. Remove the logging hook after.

## 4. [BLOCKER] Pillar 2 — worktree isolation is real

Run any write-mode conduct. When it finishes, **`git status` the main working tree.** **PASS if:** the main tree is clean (writes happened in an isolated worktree). **FAIL (dirty)** → the runtime ignored the `isolation: 'worktree'` opt; the coder wrote directly to your tree. That falsifies the README L1 isolation claim — retract it and treat the `isolation` flag as advisory until fixed.

## 5. [BLOCKER] Pillar 3 — fail-closed verification holds end-to-end

Run a write-mode conduct that implements something with a **real, quotable gate result**. In the run report, **PASS if:** each implementation result is `confirmed` only with a judge verdict carrying a truth/artifact/wiring triad (all pass) plus `gateResults` copied from `scripts/run-gates.mjs` with every configured gate at exit 0; anything else is `unverified`/`refuted`. Then plant a **stub** (a `// TODO` or `throw new Error('not implemented')`) in a coder change and confirm the **placeholder scanner refutes it before a judge is spent**. The code hardening guarantees the belt regardless of schema strictness, but confirm the judge is actually running gates, not asserting.

## 6. [e2e] Read-task, bug-hunt, and the classic fail-closed check

- **Read task:** `/orchestra:conduct compare error handling across this repo's modules and rank the riskiest`. Confirm scout/analyst/judge labels appear, the report has the four buckets, `.orchestra/runs/<runId>/report.md` is written, and the lessons-approval walk is offered.
- **Bug-hunt:** plant 2 obvious defects + 1 plausible-but-fine decoy; `/orchestra:conduct find bugs in src/`. Confirm confirmed findings carry two verdicts, the decoy lands in `refutedTrail`/`suspected` (never `confirmed`), and the `exhaustive` flag is honest.
- **Broken-gate fail-closed:** rename the repo's `test` script so gates can't run, then a write-mode conduct → the change must land as `unverified`, never `confirmed`.

## 7. Inline fallback & cost

- `/orchestra:conduct --no-workflows <a small read task>` — confirm it runs entirely inline and the report states it used the fallback and why. This is the default path on tiers where Dynamic Workflows is off, so verify it degrades honestly (it has the doctrine, not the deterministic loop).
- Note the token cost of a full engine run vs the inline path — confirm the README's cost caveat is directionally right for real users.

## 8. Record

Scrub secrets and save the read-task and bug-hunt reports to `examples/` as reference runs. Note any FAIL and its fix in `CHANGELOG.md`. Only after §3–§5 all pass is the "hook-enforced / worktree-isolated / fail-closed" language in the README verified rather than aspirational.

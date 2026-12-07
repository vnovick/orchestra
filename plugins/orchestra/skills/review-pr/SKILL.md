---
name: review-pr
description: "Use when asked to review a pull request, a branch, or a diff — 'review this PR', 'is this safe to merge', 'second opinion on this change'. An independent, read-only, fail-closed review: sort the change into a lane by what it touches, check that the checks themselves weren't changed, enumerate the blast radius, re-derive every claim with evidence, and report only findings that survived refutation."
---

# Review PR

A review is a verifier, not a second author. The reviewer is never the producer of what it reviews, never edits it, and never trusts the PR description, the author's report, or another bot's LGTM. An AI approval is an opinion; the gates are the check.

## 0. Pin the starting point (read-only contract)

Before anything else record `git rev-parse HEAD`, `git status --porcelain`, and the remote branch head (`git ls-remote origin <branch>`). Re-check all three before you report. If any moved — a commit, a reset, a pull, a push, an edited tracked file — the review has tampered with its own subject: the verdict is **block**, with that reason first. A throwaway probe test is allowed only if it is deleted and the tree is clean again before you report.

## 1. Pick the lane — the most sensitive file decides

Classify every changed path (`git diff --name-only <base>...HEAD`). The highest lane any file hits is the lane for the whole PR.

| Lane | Paths (defaults; if `.orchestra/config.json` has a `review.lanes` map, it overrides these) | What it takes to land |
|---|---|---|
| **auto** | application code and its tests | gates green + this review approves |
| **second-opinion** | lockfiles, dependency manifests, tool/runtime versions, generated code, vendored code | a *different* model or a person checks out the branch and **runs** it — the bug is rarely in the diff |
| **human** | CI/workflow files, deploy/infra, auth and permissions, migrations, gate config (test/lint/coverage thresholds), agent policy files (hooks, `.claude/`, AGENTS.md/CLAUDE.md), and the lane config itself | a person approves; this review can only recommend |

Classify by **path and content, never by a name heuristic** — a function that sends customer email without "Email" in its name still sends email. Unsure which lane → the higher one.

## 2. Check the checks

Agents asked to make CI green will change what "green" means. Before reading the logic, diff the gate surface and flag each of these as **block (human lane)**:
`continue-on-error`, `|| true`, `allow_failure`, a removed or renamed required job, skipped / `.only` / xfail tests, lowered coverage or lint thresholds, widened ignore lists, a test whose assertion was loosened to match new output, a gate command swapped for a cheaper one. The PR may change *what* CI checks. Never *how*.

## 3. Enumerate the blast radius before judging

For every boundary the diff touches — exported symbols, public routes and payload shapes, config keys, schemas shared across languages, interfaces with several implementations — grep every call site and every consumer and write the list down. The list is the proof the analysis happened. A removed/renamed/narrowed public surface is a **breaking change**: stop, report it with who breaks, a migration path, and at least two non-breaking alternatives (alias, accept-both, add-alongside). Never wave a breaking change through as a nit.

## 4. Re-derive every claim

Apply `verify-before-done` to the PR's own claims:
- **Baseline on the merge base**, then the head. Pre-existing failures are not the PR's; new ones are.
- **Each new test must fail on the merge base and pass on the head.** A new test that passes on base proves nothing about this change.
- **Per-criterion evidence** for what the PR says it does (linked issue / description), each with a `Verified by:` line — command plus quoted output.
- Gate exit codes quoted, never read through a pipe.
If a gate cannot run here, say so: that part of the review is `unverified`, and an unverified review cannot approve.

## 5. Findings survive refutation, or they don't ship

A reviewer's first pass is recon, not a claim. Before reporting a finding, try to prove it false: read the current file (not a memory of it), grep for the guard you think is missing, run the path. For a broad defect sweep of the diff, use the bug-hunt engine with `scope` set to the files in `git diff --name-only <base>...HEAD` — only `confirmed` findings are findings; `suspected` are labeled as such; refuted ones are listed in one line each so nobody re-raises them. Check `.orchestra/lessons.md` `refuted:` entries first — a claim already disproven here is not re-litigated.

## 6. Verdict

```
Verdict: approve | block | needs-human
Lane: auto | second-opinion | human   (deciding file: <path>)
Reasons:
- <reason, with evidence>
Comments:
- <file>:<line> — <finding>  [confirmed | suspected]
Verified by:
- <command> → <quoted output>
Unverified: <what could not be checked, and why — or "nothing">
Refuted (not issues): <one line each>
```

Rules: any `block` from any reviewer blocks (quorum is **any-block**, not majority). `human` lane always ends `needs-human` at best. An empty evidence section cannot approve.

## Never

NEVER commit, push, or merge, and never post review comments to the hosting service unless the user explicitly asks in this session — posting is outward-facing. The human lands every change.

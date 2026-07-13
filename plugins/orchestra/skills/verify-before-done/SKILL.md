---
name: verify-before-done
description: "Use before claiming any work is complete, fixed, passing, or ready — or when reviewing such a claim. Enforces evidence-before-assertion: quoted command output, a pre-change baseline, and anchored checks. Works standalone or as the verification contract inside orchestra runs."
---

# Verify Before Done

Never claim "done / fixed / passing / ready" from inference. Only from evidence: a command you ran plus its quoted output.

## The contract

1. **Baseline first.** Before changing anything, run the repo's gates (tests, typecheck, lint — discover them from package.json scripts, a Makefile, CI config, or the repo's docs) and record what already fails. Pre-existing failures are not yours to claim or to hide; without a baseline you cannot tell.
2. **Evidence per claim.** Each completion claim carries a `Verified by:` line — the exact command and the relevant quoted output. "Tests pass" without a quoted run is an assertion, not a verification.
3. **Anchor the check to the change.** A green full suite proves "nothing regressed", not "the new behavior works". Run the specific test / exercise the specific path that covers the change, by name.
4. **Beware the pipe trap.** `some-command | tail` reports the LAST command's exit code. Check the real status (`set -o pipefail`, or check `${PIPESTATUS[0]}`) before reading green.
5. **Absence claims need positive evidence.** "There is no X" requires the search you ran (`grep -rn … → no matches`), not the memory of not seeing it.
6. **Fail closed.** If a gate cannot run, the claim is "unverified", never "probably fine". Say so explicitly.
7. **A gate that can never fail is not a gate.** Before trusting a green gate you have not seen fail, validate it against a known-bad input (a deliberately failing test, a deliberate type error) and confirm it exits non-zero. An unvalidated gate's green is weaker evidence; an unarmed gate's green is no evidence at all.
8. **Verify the triad, not just the suite.** "Done" claims decompose into truth (behavior holds, quoted), artifact (files exist, non-trivial), and wiring (the change is connected — imported/called/registered). A green suite with an orphaned file is not done. Run the placeholder scanner (`scripts/placeholder-scan.mjs` in orchestra installs) over changed files — TODO/not-implemented/skipped-test markers in "finished" work are self-reported gaps.

## Reviewing someone else's "done"

Re-derive, don't trust: run the gates yourself, re-run the named checks, and diff claimed scope against the actual diff. Unsurfaced extras or missing pieces fail the review.

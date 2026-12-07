---
name: goal-loop
description: "Use for planning, auditing, analysis, or remediation where a confident first pass is likely to hide gaps — 'keep going until there are no gaps', 'harden this plan', 'adversarial self-review', 'rounds'. Grounded Round 0, every load-bearing claim run rather than restated, completeness proved where units are countable, and termination only when a whole round finds nothing new."
---

# Goal Loop

An adversarial, self-correcting loop for work where confident-but-wrong is expensive. Produce a grounded deliverable, then spend each later round attacking **your own previous round** — running the claims it leans on instead of restating them — and stop only when a full round turns up nothing new.

**Not for:** a mechanical edit, or work a single command already settles.

## Round 0 — ground it

Build the first deliverable from evidence gathered out of the repo, never from memory. Every number traces to a source: a grep count, a file listing, command output. "Roughly" does not ground a figure.

## Each later round — attack the previous round

1. **Label gaps stably** — G1, G2, … Reuse a label when a later round deepens the same gap.
2. For each gap: state it, state the fix, **apply** the fix to the deliverable, log it.
3. **Run every load-bearing claim.** Anything the deliverable rests on is confirmed or falsified by a real command before it ships. This step is the whole loop.
4. **Keep the falsification trail inline.** When you rule a candidate out, record the command that killed it, so no later round retries it. Durable ones become `refuted:` lesson candidates.
5. **Prove completeness where units are countable.** "All 47 rows fall into exactly one of 4 buckets; the buckets sum to 47; none appears twice" catches omissions *and* double-counting in one falsifiable check.

## Termination

- A round that changed the deliverable **requires another round**. You cannot declare done on the round you last edited.
- Stop only when a full round finds **zero** new gaps.
- End with a table: `Round | Outcome | Gaps found`.

## Mechanizing a round

For repo-wide defect discovery, delegate a round's hunt to the bug-hunt engine (via `orchestra:conduct`). Map its result: `confirmed` → findings with evidence; `suspected` → open items, explicitly **not** evidence; `refutedTrail` → the falsification trail verbatim. `exhaustive: true` (two dry rounds inside the engine) counts as one clean round — it does not shortcut the rule above; `exhaustive: false` is an open coverage gap and is logged as one.

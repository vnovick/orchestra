# Contributing

## Dev loop

```
pnpm install && pnpm test
pnpm typecheck
```

`pnpm test` runs the full vitest suite (`tests/`). `pnpm typecheck` runs the JSDoc-based
type check scoped to `tests/**/*.mjs` (`jsconfig.json`) — the engines are deliberately
excluded from typecheck (see below) and validated through the test harness instead.

## The hard sync constraint

The routing table (subtask class → agent → model/effort, plus `implementation` →
`worktree` isolation) is duplicated by necessity across three files:

- `plugins/orchestra/skills/routing-doctrine/SKILL.md`
- `plugins/orchestra/workflows/conductor.js`
- `plugins/orchestra/workflows/bug-hunt.js`

Engines must stay self-contained (no imports), so this cannot be deduplicated into a
shared module. **If you change the routing table, change all three in the same
commit.** `tests/skills.test.mjs` asserts all three stay in sync and will fail the
build if they drift apart.

## Engines are Workflow-runtime JS, not ordinary Node

`conductor.js` and `bug-hunt.js` run inside the Claude Code Workflow tool's sandboxed
runtime, not Node. That means:

- No `import`/`require`, no `fs`, no network access.
- No `Date.now()` or `Math.random()` — the runtime is expected to be deterministic.
- A top-level `return` is used to short-circuit — this is illegal in ordinary ESM,
  which is why the engines are excluded from `tsc` (`jsconfig.json`) and instead
  exercised through the stubbed harness in `tests/harness.mjs`.

Keep new engine code inside these constraints, and add/extend harness coverage in
`tests/harness.mjs` rather than reaching for a live model in tests.

## Before opening a PR

Run the plugin validator in strict mode:

```
claude plugin validate ./plugins/orchestra --strict
```

Also make sure `pnpm test` and `pnpm typecheck` are clean, and that any routing-table
change touched all three files listed above in one commit.

## Commit style

Short, imperative subject lines (`fix: …`, `feat: …`, `chore: …`); explain the *why*
in the body when it isn't obvious from the diff.

## License

By contributing, you agree that your contributions are licensed under the project's
MIT license (see `LICENSE`).

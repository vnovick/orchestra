# orchestra for OpenCode

OpenCode gets **real routing** (per-agent model pinning) and inline orchestration — but no deterministic engines or composed workflows (OpenCode has no Workflow-tool equivalent). Ceiling: see the [fleet order](../../../../README.md#other-clis) in the root README — OpenCode sits second, just below Claude Code: real per-agent model pinning + inline orchestration, no engine equivalent.

Install: copy `agent/` and `command/` into your repo's `.opencode/` (or `~/.config/opencode/` for global use). Models default to Anthropic ids — repoint the `model:` lines at any provider you have configured, including local OpenAI-compatible endpoints. There is no effort parameter in OpenCode; the adapter approximates tiers with temperature + role prose.

## Permission model

OpenCode's `tools:` frontmatter key is deprecated in favor of `permission:`, and — critically —
`tools: {write: false, edit: false}` does **not** restrict `bash`, which defaults to allow. A
read-only agent with only `tools:` set could still run arbitrary shell writes with no prompt.
The five read-only tiers (scout, analyst, planner, judge, synthesist) now carry:

```yaml
permission:
  edit: deny
  bash:
    "*": ask
    "git commit*": deny
    "git push*": deny
    "git merge*": deny
```

`edit: deny` blocks the `edit`/`write`/`patch` tools outright. `bash`'s catch-all `"*"` is `ask`,
not `deny`: these agents still need to run read commands (grep, tests, gate checks) and OpenCode
has no read-only shell sandbox to fall back on, so every shell command is gated behind human
approval by default. The three git-write subcommands are carved out as a hard `deny` on top of
that — orchestra's read-only tiers can never land a commit/push/merge even if a human rubber-stamps
an `ask` prompt without reading it closely. If you trust your environment and want these tiers to
run bash unattended, relax the `"*": ask` line to `"*": allow` yourself — at your own risk, since
the git-write denies stay in force regardless (removing them is a separate, deliberate choice).

Pattern spelling matters here. OpenCode's permission docs state bash patterns match the parsed
command string using simple wildcards (`*` = zero or more of any character, `?` = exactly one),
with **rules evaluated by pattern match and the *last* matching rule winning** — the docs
themselves recommend "put the catch-all `*` rule first, and more specific rules after it" so the
specific rule is the one declared last. That is why `"*"` is listed *before* the three git denies
above, not after: with the catch-all declared last instead, it would be evaluated as the final
match for every command — including `git commit -m x` — and silently override the deny. The docs'
own illustrative example also spells the pattern with a space, `"git commit *"`; per the
wildcard-matching rules that only matches commit invocations *with* arguments, since `*` there
requires the literal space to already be present in the target string, and a bare `git commit`
(no trailing space, no args) never matches it — the docs' own "Tip" callout says as much for
`grep`/`git status`. This adapter instead uses `"git commit*"` (no space), which — because `*`
matches zero-or-more — matches both the bare subcommand and the with-arguments form.

`coder.md` gets a `permission:` block too now (previously none): `bash: {"*": allow, "git
commit*": deny, "git push*": deny, "git merge*": deny}`. Full bash access (matching its role as
the only write-capable tier) but the three git-write subcommands are still hard-denied at the
OpenCode permission layer, not just asked of the model's prose instructions — closing the gap
where a previous no-`permission:`-block coder relied entirely on `coder.md`'s "NEVER run git
commit/push/merge" sentence being obeyed.

## Models (current as of 2026-07)

- scout: `anthropic/claude-haiku-4-5`
- analyst, coder: `anthropic/claude-sonnet-5`
- planner, judge, synthesist: `anthropic/claude-opus-4-8`

(There is no `claude-haiku-5` in the current model registry, so scout stays on haiku-4-5.)

Usage: `/conduct <task>`, or @-mention the agents directly (@planner, @judge, …).

# orchestra for Google Antigravity

**Status: native plugin (skills + rules), with agents pending an unpublished format.**
The prior blocker — unverifiable plugin/manifest docs — is resolved: the user supplied the
official docs content from **https://antigravity.google/docs/cli/using** (verified
2026-07-07), which documents plugins as namespaced bundles staged under
`~/.gemini/antigravity-cli/plugins/<plugin_name>/` and auto-discovered by the Antigravity
Agent. This adapter now ships a real bundle per that layout, plus the same
`AGENTS.md`-doctrine fallback used by the Codex adapter for surfaces that don't load
plugins.

Ceiling: see the [fleet order](../../../../README.md#other-clis) in the root README —
Antigravity sits **below Cursor / Codex and above Pi**: a native plugin (skills + rules),
with agents/ deferred pending an unpublished format. It moves up from last place now that its
skill and doctrine-rule layers are verifiably native; it stays below Cursor/Codex only
because the docs don't publish a subagent-definition file format, so per-tier agents remain
manual.

## What ships

```
plugins/orchestra/adapters/antigravity/
├── plugin.json                    # required marker file (minimal — see below)
├── skills/conduct/SKILL.md        # native Antigravity skill: the conduct doctrine
├── rules/orchestra-doctrine.md     # always-on doctrine rule (inferred format — see below)
├── AGENTS.md                      # no-plugin fallback (manual routing, same shape as Codex's)
└── README.md                      # this file
```

No `agents/` directory. The docs describe subagents as "asynchronous, parallel," spawned and
scoped by the main agent ("The main agent decides what tools and permissions subagents get,
including whether they can use MCP tools and if they can write files") — but they do not
publish a subagent *definition file* format (unlike Codex's `agents/*.toml` or Cursor's
`agents/*.md`). Shipping a guessed `agents/` schema would violate this project's rule against
inventing unverified formats, so it's deferred; `skills/conduct/SKILL.md` carries the routing
discipline manually instead until that format is published.

### `plugin.json` — deliberately minimal

The docs describe `plugin.json` only as "Required marker file" — no schema is published (field
names, required vs. optional, types). Rather than invent one, this ships the smallest
plausible marker:

```json
{ "name": "orchestra", "description": "..." }
```

If Antigravity's loader expects additional fields, this marker will still satisfy "a
`plugin.json` file exists" and can be extended once the schema is documented — extending a
minimal file is safe; guessing a wrong schema is not.

### `skills/conduct/SKILL.md` — verified format

Skill format (YAML frontmatter, mandatory `description` as the semantic trigger, optional
`name` defaulting to the directory name) was verified in the prior task via the official
Google Codelab
([codelabs.developers.google.com/getting-started-with-antigravity-skills](https://codelabs.developers.google.com/getting-started-with-antigravity-skills)),
corroborated by independent third-party write-ups. See "Research trail" below for the full
history. This skill condenses orchestra's doctrine: typed decomposition, tier discipline via
effort phases, fail-closed verification, four-bucket synthesis, and the never-commit
contract.

### `rules/orchestra-doctrine.md` — inferred format, flagged as such

The docs list `rules/` in the plugin layout but do not specify a file format for it. This
ships the doctrine core (tier table, verification contract, write safety) as plain Markdown
by inference — consistent with every other doctrine file in this repo's adapters, and
low-risk because an unrecognized Markdown file simply goes unread rather than breaking
anything. This is a judgment call, not a verified fact: if you'd rather not carry even that
small inferred-format risk, delete `rules/` and rely on `skills/conduct/SKILL.md` alone,
which carries the same content in the verified skill format. The file itself repeats this
caveat inline.

## Install

Copy the bundle into Antigravity's plugin staging directory:

```sh
mkdir -p ~/.gemini/antigravity-cli/plugins/orchestra
cp -r plugins/orchestra/adapters/antigravity/plugin.json \
      plugins/orchestra/adapters/antigravity/skills \
      plugins/orchestra/adapters/antigravity/rules \
      ~/.gemini/antigravity-cli/plugins/orchestra/
```

The Antigravity Agent auto-discovers staged plugins; the skill becomes reachable via the
`/skills` panel once discovered. No restart procedure is documented in the source material,
so if it doesn't appear immediately, check whatever reload affordance your Antigravity build
exposes.

### No-plugin fallback

If your Antigravity surface doesn't load plugins (or you'd rather not stage one globally),
fall back to the doctrine file directly, same as the Codex adapter's manual path:

```sh
cat plugins/orchestra/adapters/antigravity/AGENTS.md >> AGENTS.md
```

## Recommended permissions posture (suggestions, not defaults)

The docs describe a permissions engine in `~/.gemini/antigravity-cli/settings.json` using
`action(target)` rules across allow/ask/deny lists, with precedence **Deny > Ask > Allow**,
plus a `"enableTerminalSandbox": true` toggle. For running orchestra-style conducted tasks,
consider (adapt to your own risk tolerance — these are illustrative, not prescriptive):

```jsonc
{
  "allow": [
    "command(git status)",
    "command(git diff)",
    "command(git log)"
  ],
  "ask": [
    "write_file(*)"     // outside the workspace / for anything not on the working branch
  ],
  "deny": ["command(git commit)", "command(git push)", "command(git merge)", "command(git pull)"],
  "enableTerminalSandbox": true
}
```

Keep `write_file` under `ask` for anything outside the workspace, and keep every
commit/push/merge command under `ask` (or `deny`) regardless — orchestra never commits on its
own (see below), and the permissions engine is a second, independent gate enforcing the same
boundary at the harness level.

### Enforcement (opt-in): hard `deny` for git writes

The `deny` list above (documented anchored token-prefix matching, per the same
`action(target)` rule syntax as `allow`/`ask`) is a stronger, **opt-in, session-wide**
posture than the `ask` suggestion it replaced: `command(git commit)`, `command(git push)`,
`command(git merge)`, and `command(git pull)` (pull is fetch+merge) under `deny` refuse those
commands outright, for **any** command
Antigravity's agent runs in that session — not scoped to orchestra's own doctrine. Precedence
is Deny > Ask > Allow per the docs, so this wins over any looser rule elsewhere in the same
settings file. Add these four lines to your own
`~/.gemini/antigravity-cli/settings.json` to opt in; remove them to opt out. Same
session-wide warning as the Codex execpolicy file and the Cursor hooks snippet: this is a
suggestion you paste into your own settings, not something this adapter installs for you.

## What's native vs. pending

- **Native today:** `plugin.json` marker, `skills/conduct/SKILL.md` (verified format),
  `rules/orchestra-doctrine.md` (inferred format, flagged).
- **Pending:** `agents/` per-tier subagent definitions — format unpublished by the docs.
  Until Google documents it, tier routing inside this plugin stays manual (apply the tier
  table in `skills/conduct/SKILL.md` by hand, or spawn ad hoc subagents scoped per the main
  agent's own tool/permission decision, per the docs).

## Ceiling caveat

This adapter now ships real native packaging (skill + rule), so it is no longer the lowest
ceiling in the fleet — but it still sits below Cursor and Codex, which have verified,
installable per-tier subagent formats. Antigravity's docs confirm subagents exist and are
spawned with main-agent-controlled tools/permissions, but no file-based definition format for
them is published. Re-run the agents/ research once Google documents that schema.

## Never-commit contract

Same as every other orchestra adapter: work on a branch, never merge your own work — the
human lands every change.

## Research trail (historical note)

The original research pass (2026-07-07, doctrine-only ship) attempted direct WebFetch,
reader-proxy fetches, WebSearch, and a browser tool against JS-rendered docs pages and got
contradictory or unverifiable plugin-manifest schemas — full details preserved in this file's
git history (see the commit that introduced doctrine-only status). That pass did verify the
Skill format via the official Codelab, which is why `skills/conduct/SKILL.md` could ship
immediately once packaging was otherwise unblocked. This upgrade was unblocked by the user
directly supplying the docs content from antigravity.google/docs/cli/using, which the earlier
pass couldn't render.

**Source: https://antigravity.google/docs/cli/using — verified 2026-07-07.**

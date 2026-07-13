# orchestra for Codex CLI

Codex CLI now has a real plugin system (skills/apps/MCP servers bundled + installed via a
marketplace source) alongside native subagents and skills, so this adapter ships two layers:
a **plugin** (a condensed `conduct` skill, installable through Codex's plugin machinery) and
a **no-plugin fallback** (six TOML subagent definitions, three reasoning-effort profiles, and
an `AGENTS.md` manual-routing discipline) for anyone who hasn't installed the plugin. Ceiling:
see the [fleet order](../../../../README.md#other-clis) in the root README — Codex sits at the
**Cursor / Codex** tier: plugin skill + native subagents + doctrine, no deterministic workflow
engine (see caveat below).

## What ships

- `.codex-plugin/plugin.json` — the plugin manifest (`name`, `version`, `description`,
  `skills: "./skills/"`), per the schema documented at
  [developers.openai.com/codex/plugins/build](https://developers.openai.com/codex/plugins/build):
  manifest lives at `.codex-plugin/plugin.json`, everything else (`skills/`, `hooks/`,
  `assets/`, `.mcp.json`, `.app.json`) stays at the plugin root, not inside `.codex-plugin/`.
- `skills/conduct/SKILL.md` — the plugin's skill: orchestra's `conduct` doctrine (decompose
  with high effort → route per tier table → judge-verify fail-closed → synthesize; never
  commit/push/merge) condensed for Codex, which has no deterministic Workflow engine. Per
  [developers.openai.com/codex/plugins](https://developers.openai.com/codex/plugins), "a
  plugin can contain" skills, apps, and MCP servers — **not** native subagent declarations,
  which is why `agents/*.toml` ships as a separate, manually-installed layer below rather than
  inside the plugin.
- `agents/*.toml` — native Codex subagent definitions for scout, analyst, coder, planner,
  judge, synthesist (no-plugin fallback). Each carries `model`, `model_reasoning_effort`,
  `sandbox_mode`, and a `developer_instructions` string condensed from the matching plugin
  agent's role prose (`plugins/orchestra/agents/*.md`, the single source of truth for role
  text).
- `profiles/*.config.toml` — standalone reasoning-effort profiles (`scout`, `analyst`,
  `judge`) for solo sessions where you switch effort per work phase instead of delegating
  (no-plugin fallback). Codex CLI v0.134.0+ rejects `[profiles.name]` inline tables inside
  `config.toml`; profiles are now separate files with top-level keys.
- `AGENTS.md` — the manual-routing fallback discipline: tiering table, verification
  contract, write safety. Use it when you haven't installed the plugin or the native agents,
  or as the house rules the plugin skill, native agents, and profiles all operate under.

## Install via plugin (recommended)

Add this repo as a marketplace source, then install the adapter directory as a plugin:

```sh
codex plugin marketplace add vnovick/orchestra --ref main
```

This registers a repo marketplace whose entry points at a `git-subdir` source
(`{"source": "git-subdir", "url": "https://github.com/vnovick/orchestra.git", "path": "./plugins/orchestra/adapters/codex", "ref": "main"}`,
per the marketplace schema documented on the Build page above). Once installed, Codex stores
the on/off state in `~/.codex/config.toml`:

```toml
[plugins."orchestra-codex@vnovick/orchestra"]
enabled = true
```

Set `enabled = false` (and restart Codex) to keep it installed but turn it off — same pattern
Codex documents for its own curated plugins.

## No-plugin fallback (today's default if you skip the plugin)

Native subagents (per-tier delegation):

```sh
mkdir -p ~/.codex/agents   # or .codex/agents for project scope
cp plugins/orchestra/adapters/codex/agents/*.toml ~/.codex/agents/
```

Profiles (solo effort-switching):

```sh
cp plugins/orchestra/adapters/codex/profiles/*.config.toml ~/.codex/
```

Doctrine (fallback / house rules):

```sh
cat plugins/orchestra/adapters/codex/AGENTS.md >> AGENTS.md   # or ~/.codex/AGENTS.md for global use
```

## Usage

- Plugin: invoke the `conduct` skill (Codex loads it automatically when the task matches, or
  ask directly — "use the conduct skill").
- Delegate to a tier agent (fallback): `/agent scout` (or ask Codex in natural language to
  spawn the `analyst`/`coder`/`planner`/`judge`/`synthesist` agent for a subtask).
- Switch reasoning effort for a solo session (fallback): `codex --profile scout|analyst|judge`.
- Everything else (routing table, verification contract, write safety) lives in `AGENTS.md`
  and applies whether you're running the plugin skill, delegating to native agents, or
  working solo. Write safety is absolute either way: never commit, push, or merge — the
  human lands every change.

AGENTS.md precedence still applies as documented by Codex: project `AGENTS.md` overrides
`~/.codex/AGENTS.md`, which overrides Codex's own defaults — keep the doctrine at whichever
scope you want it to win.

## Enforcement (opt-in)

Everything above is doctrine (prose the agent is expected to follow); Codex also ships a
real, mechanical enforcement layer you can opt into: `rules/orchestra.rules`, an
[execpolicy](https://developers.openai.com/codex/execpolicy) rules file that forbids `git
commit`, `git push`, and `git merge` outright.

- **What it does:** three `prefix_rule(...)` entries, each with `decision = "forbidden"`,
  matching the token-prefixes `["git", "commit"]`, `["git", "push"]`, `["git", "merge"]`.
  Codex's execpolicy engine checks every shell command it's about to run against installed
  rules before executing it — a forbidden match is refused at the harness level, not just
  discouraged in prose.
- **Session-wide warning:** this is **not** scoped to orchestra's own subagents the way the
  Claude Code hook is. Once installed, it blocks `git commit`/`push`/`merge` for **any**
  Codex session reading that rules file — including you, typing at the top-level prompt.
  Install it only if you want that session-wide floor.
- **Install:** `cp plugins/orchestra/adapters/codex/rules/orchestra.rules
  ~/.codex/rules/orchestra.rules` (global) or `<repo>/.codex/rules/orchestra.rules`
  (project-scoped).
- **Remove to opt out:** delete the copied file. There is no separate config flag — the
  rules file's presence is the on/off switch.
- **Test it:**
  ```sh
  codex execpolicy check --pretty --rules ~/.codex/rules/orchestra.rules -- git commit -m x
  ```
  should report the command as forbidden with the justification string above.

## Ceiling caveat

Codex has no deterministic Workflow-script equivalent — no scripted/declarative pipeline with
fixed steps and typed handoffs like Claude Code's Workflow tool. Its "Workflows" docs page
describes prompting patterns for interactive sessions, not a pipeline engine. The plugin's
`conduct` skill and the native subagents both give you real per-tier delegation, but composing
them into a repeatable, unattended multi-step run still has to be driven manually (this
session, or scripted externally via `codex exec` / the OpenAI Agents SDK, which is out of
scope for this adapter). The plugin schema itself has no subagent-declaration field either
(plugins ship skills/apps/MCP servers only), which is why `agents/*.toml` stays a parallel,
manually-installed layer rather than something the plugin can bundle.

Model ids current as of 2026-07: `gpt-5.5` (default/recommended for reasoning workloads),
`gpt-5.4` (lower cost), `gpt-5.4-mini` (lowest cost/latency, does not support `xhigh` effort).
`gpt-5.3-codex` is deprecated — do not use it in new configs.

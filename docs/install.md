# Install orchestra by harness

One section per supported harness. Each links to its adapter's README for the full detail
(research trail, ceiling caveat, permissions notes) — this page only has the commands.

## Claude Code (primary)

```
/plugin marketplace add vnovick/orchestra
/plugin install orchestra@vnovick
```

The second command is `plugin@marketplace` (the `orchestra` plugin from the `vnovick` marketplace); it installs
*and* enables the plugin non-interactively — no manual enable step, just restart or reload your
session to pick it up. Optionally run `/orchestra:init` in your repo to scaffold
`.orchestra/` (run history, `lessons.md`) and cache probed seed tools and gate commands to
`.orchestra/config.json` — init is state, not code, so skills/agents/commands are available
globally the moment the plugin is enabled, with no per-repo install required.

For a team, vendor the install by committing `.claude/settings.json` with the marketplace and
plugin entries so every teammate gets it on `git pull` without re-running the commands above.

The engine modes (`conductor`, `bug-hunt`) need Dynamic Workflows — Claude Code v2.1.154+,
enabled in `/config` on plans where it's off by default. Pass `--no-workflows` to run inline
via the Agent tool instead; see the root README's Usage section for detail.

**Enforcement:** on by default — `plugins/orchestra/hooks/hooks.json` +
`hooks/scripts/write-safety.mjs` deny `git commit`/`push`/`merge` from orchestra's own
agents; opt out per repo via `.orchestra/config.json`'s `enforcement.blockGitWrites: false`
— read from the committed `HEAD` copy, not the working tree (`git add -f` it if `.orchestra/` is
gitignored).

## Cursor

Cursor has a native plugin system; this repo doubles as a Cursor marketplace via
`.cursor-plugin/marketplace.json` at the repo root.

```
Cursor → Settings → Plugins → Add marketplace → https://github.com/vnovick/orchestra
```

Cursor discovers the marketplace manifest automatically and lists the `orchestra-cursor` entry
(source: `./plugins/orchestra/adapters/cursor`) for install — six tier agents, four skills
(`conduct`, `routing-doctrine`, `verify-before-done`, `analyze`), and a `/conduct` command.
No deterministic workflow engine; agent model pinning is manual since the Cursor agent
frontmatter schema has no `model` field (see the adapter README for the suggested-model
workaround). Manual/no-marketplace fallback: copy `agents/`, `skills/`, `commands/` from
`plugins/orchestra/adapters/cursor/` into your project's `.cursor/`.
Detail: `plugins/orchestra/adapters/cursor/README.md`.

**Enforcement:** opt-in — copy `plugins/orchestra/adapters/cursor/hooks-snippet/hooks.json`
into `<project>/.cursor/hooks.json` for a session-wide `git commit`/`push`/`merge` deny.

## Codex

Codex CLI has a plugin system (skills/apps/MCP servers via a marketplace source):

```sh
codex plugin marketplace add vnovick/orchestra --ref main
```

This registers a `git-subdir` marketplace source pointed at
`plugins/orchestra/adapters/codex`. Once installed, Codex tracks on/off state in
`~/.codex/config.toml`:

```toml
[plugins."orchestra-codex@vnovick/orchestra"]
enabled = true
```

**No-plugin fallback** (native subagents + doctrine, since the Codex plugin schema can't
declare subagents):

```sh
mkdir -p ~/.codex/agents
cp plugins/orchestra/adapters/codex/agents/*.toml ~/.codex/agents/
cp plugins/orchestra/adapters/codex/profiles/*.config.toml ~/.codex/
cat plugins/orchestra/adapters/codex/AGENTS.md >> AGENTS.md   # or ~/.codex/AGENTS.md globally
```

AGENTS.md precedence: project overrides `~/.codex/AGENTS.md`, which overrides Codex's own
defaults. Detail: `plugins/orchestra/adapters/codex/README.md`.

**Enforcement:** opt-in — copy `plugins/orchestra/adapters/codex/rules/orchestra.rules` to
`~/.codex/rules/orchestra.rules` for a session-wide execpolicy `forbidden` on `git
commit`/`push`/`merge`.

## OpenCode

No plugin/marketplace mechanism yet — copy the adapter's agent and command directories
straight into OpenCode's config tree:

```sh
mkdir -p .opencode
cp -r plugins/orchestra/adapters/opencode/agent .opencode/
cp -r plugins/orchestra/adapters/opencode/command .opencode/
```

Use `~/.config/opencode/` instead of `.opencode/` for a global (rather than per-repo) install.
Models default to Anthropic ids in each agent's frontmatter — repoint `model:` at any
provider you have configured. **Permission note:** OpenCode's `tools:` key doesn't restrict
`bash` (it defaults to allow); the five read-only tiers ship `permission: { edit: deny, bash:
ask }` so shell commands are gated behind approval rather than silently allowed — relax
`bash: ask` to `allow` only if you trust the environment. Usage: `/conduct <task>`, or
@-mention a tier agent directly. Detail: `plugins/orchestra/adapters/opencode/README.md`.

**Enforcement:** on by default in the shipped agent files — each tier's `permission:` block
carries a hard `deny` on `git commit*`/`git push*`/`git merge*`.

## Antigravity

Copy the bundle into Antigravity's plugin staging directory:

```sh
mkdir -p ~/.gemini/antigravity-cli/plugins/orchestra
cp -r plugins/orchestra/adapters/antigravity/plugin.json \
      plugins/orchestra/adapters/antigravity/skills \
      plugins/orchestra/adapters/antigravity/rules \
      ~/.gemini/antigravity-cli/plugins/orchestra/
```

The Antigravity Agent auto-discovers staged plugins; the skill surfaces via the `/skills`
panel. No `agents/` subagent layer ships — the definition-file format is unpublished by
Google's docs, so per-tier routing stays manual (apply the tier table in
`skills/conduct/SKILL.md` by hand). **No-plugin fallback:**

```sh
cat plugins/orchestra/adapters/antigravity/AGENTS.md >> AGENTS.md
```

Detail: `plugins/orchestra/adapters/antigravity/README.md`.

**Enforcement:** opt-in — add `"deny": ["command(git commit)", "command(git push)",
"command(git merge)"]` to `~/.gemini/antigravity-cli/settings.json` (see the adapter README
for the full permissions posture).

## Pi

Add a package reference to `~/.pi/agent/settings.json` (global) or `.pi/settings.json`
(project):

```json
{ "packages": ["git:github.com/vnovick/orchestra@main"] }
```

or `pi install git:github.com/vnovick/orchestra@main` (`-l` for project scope). This resolves
the root `package.json`'s `pi` manifest, which declares both the extension
(`pi.extensions`: the `conduct` command + `orchestra_set_tier` model-pinning tool) and the two
harness-agnostic doctrine skills (`pi.skills`: `routing-doctrine`, `verify-before-done`,
reachable as `/skill:routing-doctrine` / `/skill:verify-before-done`). `conduct` and
`analyze` are deliberately not exposed to Pi — their content assumes Claude Code mechanics
(Workflow tool, engines, `AskUserQuestion`) that don't exist there; the extension's own
`/conduct` command carries a Pi-appropriate version of that doctrine instead.

**Single-file copy** (simplest, no package resolution): copy just the extension —

```sh
mkdir -p .pi/extensions
cp plugins/orchestra/adapters/pi/orchestra.ts .pi/extensions/orchestra.ts
```

(this path gets the extension only, not the two skills — use the package reference above for
both). Detail: `plugins/orchestra/adapters/pi/README.md`.

**Enforcement:** on by default in the extension — a run-scoped `tool_call` guard
(`orchestra.ts`) blocks `git commit`/`push`/`merge` bash calls for the duration of a
`/conduct` run; it watches agent tool calls only, not your own manual shell commands.

## Capability ceiling by harness

| CLI | Ceiling |
|---|---|
| Claude Code | Full: deterministic engines (conductor, bug-hunt) + compose mode + human-approved lessons |
| Cursor | Native plugin (agents, skills, commands via this repo's Cursor marketplace, `plugins/orchestra/adapters/cursor/`) — no deterministic workflow engine |
| Codex | Native plugin (skills, `plugins/orchestra/adapters/codex/.codex-plugin/`) + agents/profiles/`AGENTS.md` as no-plugin fallback (Codex plugins can't declare subagents) — no deterministic workflow engine |
| OpenCode | Real per-agent model routing + inline orchestration + doctrine (`plugins/orchestra/adapters/opencode/`) — no engine equivalent |
| Pi | Native single-file extension (`conduct` command + real model pinning via `pi.setModel`, `plugins/orchestra/adapters/pi/`) — sequential, doctrine-driven; no subagent dispatch |
| Antigravity | Native plugin (skills + rules, `plugins/orchestra/adapters/antigravity/`) + `AGENTS.md` as no-plugin fallback — agents/ subagent format pending (unpublished by docs) |

# orchestra for Cursor

Cursor has a real plugin system (skills/rules/agents/commands bundled and installed via a
marketplace source), so this adapter ships orchestra as a native Cursor plugin: six agents
(the tier roster), four skills (`conduct`, `routing-doctrine`, `verify-before-done`,
`analyze`), and a `conduct` command. Ceiling: see the [fleet order](../../../../README.md#other-clis)
in the root README — Cursor sits at the **Cursor / Codex** tier: native agents + skills + doctrine,
but **no deterministic engines**, so orchestration here is entirely model-driven.

## What ships

- `.cursor-plugin/plugin.json` — the plugin manifest (`name` required; `version`,
  `description`, `author`, `license`, `repository`, `homepage`, `keywords` optional), per
  [cursor.com/docs/reference/plugins](https://cursor.com/docs/reference/plugins): "The
  `.cursor-plugin/plugin.json` manifest requires only one field: `name`." Component
  directories (`agents/`, `skills/`, `commands/`) are left to automatic folder-based
  discovery rather than declared explicitly in the manifest, since this adapter's layout
  already matches the documented defaults.
- `agents/*.md` — the six tier agents (scout, analyst, coder, planner, judge, synthesist),
  each with Cursor-format frontmatter and body prose copied **verbatim** from
  `plugins/orchestra/agents/*.md` (the single source of truth for role text; verified
  byte-identical below the frontmatter).
- `skills/{conduct,routing-doctrine,verify-before-done,analyze}/SKILL.md` — the four
  doctrine skills. `verify-before-done` is engine-agnostic and ships **verbatim**
  (identical to `plugins/orchestra/skills/verify-before-done/SKILL.md`). `routing-doctrine`
  keeps the routing table and "why" rationale verbatim, with only the Claude-Code-specific
  engine-file sync note swapped for a Cursor-appropriate one (Cursor has no
  `workflows/conductor.js`/`workflows/bug-hunt.js` equivalent to keep in sync). `analyze`
  keeps its six-dimension audit structure verbatim, with `.claude/` references generalized
  to "this repo's Cursor plugin components" and `AskUserQuestion` reworded to plain-language
  asking (Cursor has no structured ask-tool). `conduct` is condensed like the Codex adapter's
  (Run setup + decompose + route + verify + synthesize + learn), since it is the one skill
  that inherently depends on a deterministic Workflow/Agent-tool mechanism Cursor doesn't
  have.
- `commands/conduct.md` — a `/conduct` command that runs the same inline procedure, for users
  who prefer a command over invoking the skill by description match.
- `.cursor-plugin/marketplace.json` — the marketplace manifest at the schema-correct location for Cursor discovery.

## Research (Step 1, quoted)

Fetched [cursor.com/docs/reference/plugins](https://cursor.com/docs/reference/plugins)
(rendered page, decoded from its embedded RSC payload) and
[raw.githubusercontent.com/cursor/plugins/main/README.md](https://raw.githubusercontent.com/cursor/plugins/main/README.md).

**Plugin manifest — required/optional fields.** Docs: "The `.cursor-plugin/plugin.json`
manifest requires only one field: `name`: Plugin identifier. Lowercase, kebab-case
(alphanumerics, hyphens, and periods). Must start and end with an alphanumeric character.
Examples: `my-plugin`, `prompts.chat`." Optional fields table: `description`, `version`
(e.g. `1.0.0`), `author` (object: `name`, `email`), `homepage`, `repository`, `license`,
`keywords` (array), `logo`, `rules`, `agents`, `skills`, `commands` (string or array of
paths — explicit path overrides), `hooks` (string or object), `mcpServers` (string, object,
or array).

**Component directories (automatic discovery).** Docs, "Component discovery" table: Skills
→ `skills/`, "Each subdirectory containing a `SKILL.md` file"; Rules → `rules/`, "All `.md`,
`.mdc`, or `.markdown` files"; Agents → `agents/`, "All `.md`, `.mdc`, or `.markdown` files";
Commands → `commands/`, "All `.md`, `.mdc`, `.markdown`, or `.txt` extensions"; Hooks →
`hooks/hooks.json`; MCP servers → `mcp.json`.

**Agent file format / model pinning.** Docs, "Agents format": "Agents are markdown files
defining custom agent behaviors and prompts... Agents require YAML frontmatter with
metadata:" followed by an example with only `name` and `description`, and the "Agent
frontmatter fields" table lists exactly two rows: `name` (string, "Agent identifier
(lowercase, kebab-case)") and `description` (string, "Brief description of the agent's
purpose"). **No `model` field is documented anywhere in the plugin agent schema** — model
pinning is not supported at the plugin-manifest level. This adapter documents the
approximation: each agent's `description` carries a `Suggested model: <id>` note (quoted
YAML string, since it contains `: `), per the routing table in `routing-doctrine`
(`claude-haiku-4-5` for scout; `claude-sonnet-5` for analyst/coder; `claude-opus-4-8` for
planner/judge/synthesist) — current Anthropic model ids as of 2026-07, same ids the OpenCode
adapter uses. There is likewise no `tools`/`permission`/`isolation` field in the agent
schema (unlike Claude Code's `tools:`/`isolation:` or OpenCode's `permission:`); read-only
discipline and worktree isolation for `coder` are prose-only in this adapter, same as the
underlying repo-rule limitation Cursor's own docs describe for rules (`alwaysApply`/`globs`
only — no execution sandboxing declared in frontmatter).

**Skill/rule/command frontmatter.** Skills ("Skill frontmatter fields"): `name`,
`description` — identical shape to Claude Code's `SKILL.md`, which is why this adapter's
doctrine content ports with unchanged frontmatter. Rules ("Rule frontmatter fields"):
`description`, `alwaysApply` (boolean), `globs` (string or array) — no `name` field; rules
are `.mdc` files, not used by this adapter since orchestra's doctrine is prose-agent
guidance, not linting-style rules. Commands ("Command frontmatter fields"): `name`,
`description`.

**Marketplace manifest schema and location.** Docs, "Multi-plugin repositories": "Place it
at `.cursor-plugin/marketplace.json` in the repository root." Marketplace manifest fields:
`name` (required), `owner` (required object: `name` required, `email` optional), `plugins`
(required array, "max 500"), `metadata` (optional object: `description`, `version`,
`pluginRoot` — "prefix path for all plugin sources"). Plugin entry fields include `name`
(required), `source` (required, "string or object" — "Path to plugin directory, or object
with `path` and options"), plus optional `description`/`version`. The official
`cursor/plugins` monorepo README states its own convention: "Each plugin is a standalone
directory at the repository root with its own `.cursor-plugin/plugin.json` manifest" — but
that is a stylistic choice for Cursor's own curated-plugins repo, not a schema requirement;
the docs' `source` field is generically "Path to plugin directory" with no root-only
restriction.

**Nested vs. root plugin directory — decision: NESTED.** Docs, "How resolution works": "For
a marketplace entry with `"source": "my-plugin"`: 1. The parser looks for
`my-plugin/.cursor-plugin/plugin.json` 2. If found, the per-plugin manifest is merged with
the marketplace entry... 3. Component discovery runs within the `my-plugin/` directory..."
— `source` is resolved as an arbitrary relative path, not constrained to a single path
segment or repo root. This adapter therefore lives at the preferred nested path,
`plugins/orchestra/adapters/cursor/`, matching the Codex and OpenCode adapters' layout in
this repo; the marketplace entry's `source` is
`"./plugins/orchestra/adapters/cursor"`.

**Marketplace manifest location.** The marketplace manifest is placed at
`.cursor-plugin/marketplace.json` (repo root), per the Cursor plugin schema documented
above. Cursor's plugin manager discovers it automatically at this location.

## Install

Add this repo as a Cursor plugin marketplace, then install the `orchestra-cursor` plugin entry
(source: `./plugins/orchestra/adapters/cursor`):

```
Cursor → Settings → Plugins → Add marketplace → https://github.com/vnovick/orchestra
```

Cursor discovers `.cursor-plugin/marketplace.json` at the repo root automatically and lists
the `orchestra-cursor` entry for install. Installing pulls in the six agents, four skills, and the
`conduct` command from `plugins/orchestra/adapters/cursor/`.

Manual / no-marketplace install: copy `agents/`, `skills/`, and `commands/` from this
directory into your project's `.cursor/` (or Cursor's global config location) yourself.

## Usage

- Invoke the `conduct` skill by description match ("orchestrate this task...") or run the
  `/conduct` command.
- Delegate to a tier agent directly by name (`scout`, `analyst`, `coder`, `planner`,
  `judge`, `synthesist`) for a single subtask.
- Read `routing-doctrine` for the full tiering table and rationale; `verify-before-done` for
  the evidence-before-assertion contract; `analyze` to audit this repo's own agentic setup.
- Since agent frontmatter has no `model` field, select each agent's suggested model manually
  in Cursor's agent model picker (ids are in each agent's `description` and in
  `routing-doctrine`).

## Enforcement (opt-in)

`hooks-snippet/hooks.json` is a real, mechanical enforcement layer — not part of the
installable plugin above (see "Not auto-discovered" below), and not referenced anywhere in
`.cursor-plugin/plugin.json`. Copy it in yourself if you want it.

**Stdin/output verified against [cursor.com/docs/hooks](https://cursor.com/docs/hooks)
(2026-07-07).** `beforeShellExecution` hooks receive **JSON on stdin**, not a raw command
line — quoting the fetched docs: input is `{"command": "<full terminal command>", "cwd":
"<current working directory>", "sandbox": false}` plus base fields
(`conversation_id`, `generation_id`, `model`, `hook_event_name`, `cursor_version`,
`workspace_roots`, `user_email`, `transcript_path`). The required stdout shape is `{"permission":
"allow" | "deny" | "ask", "user_message": "...", "agent_message": "..."}` (`user_message`/
`agent_message` optional; `permission` is the field the client reads). `hooks.json` itself
lives at `<project>/.cursor/hooks.json` (or `~/.cursor/hooks.json` globally), shape `{"version":
1, "hooks": {"beforeShellExecution": [{"command": "...", "matcher": "<regex>", "timeout":
<seconds>}]}}`; `matcher` is "matched against the full command string" using regex, not
against the JSON payload.

An earlier sketch of this snippet read a raw line from stdin (`read line; case "$line" in
...`), which is wrong against the verified shape above — stdin is a JSON object, and reading
one line would also miss multi-line JSON payloads. The shipped command instead slurps all of
stdin (`input="$(cat)"`), then substring-matches the whole JSON blob rather than parsing out
just the `command` field:

```sh
sh -c 'input="$(cat)"; case "$input" in *"git commit"*|*"git push"*|*"git merge"*) printf %s "{\"permission\":\"deny\"}";; *) printf %s "{\"permission\":\"allow\"}";; esac'
```

This was chosen over a separate script-file reference because the docs' own example
(`"command": "./hooks/approve-network.sh"`) doesn't specify what a relative path resolves
against (project root vs. `.cursor/` vs. the plugin directory) — an inline command sidesteps
that ambiguity entirely. Verified end-to-end by piping realistic stdin through the exact
command extracted from this file: `git commit -m x` and `git push origin main` each produced
`{"permission":"deny"}`; `git status` and an unrelated multi-line `{"command": "npm
test", ...}` payload each produced `{"permission":"allow"}`.

**Coarse by design.** This substring-matches the *entire* raw JSON body, not just the parsed
`command` field — a git-write phrase appearing anywhere else in the payload (e.g. inside
`transcript_path`) would also match. That's an accepted, documented trade-off for a small
opt-in snippet with no JSON-parsing dependency, not a claim of precise argument parsing.

**Not auto-discovered.** `.cursor-plugin/plugin.json` (read above) declares only `name`; it
has no `hooks` key. Per the Research section's component-discovery table, Cursor's own
automatic hook discovery only looks for `hooks/hooks.json` at the plugin root — this
directory is deliberately named `hooks-snippet/` (not `hooks/`) so installing the
`orchestra` plugin never silently pulls this in. Verified by inspecting both files: no
reference from one to the other, and the directory name doesn't match the documented
discovery convention.

**Session-wide warning, same as Codex's execpolicy file:** once copied into
`.cursor/hooks.json`, this blocks `git commit`/`push`/`merge` for **any** shell command
Cursor's agent runs in that project — not scoped to orchestra's own agents. **Install:**
copy this file's contents into `<project>/.cursor/hooks.json` (merge the
`beforeShellExecution` array if you already have hooks configured there). **Remove to opt
out:** delete the entry (or the whole file).

## Ceiling caveat

Cursor has no deterministic Workflow-script equivalent — no scripted/declarative pipeline
with fixed steps and typed handoffs like Claude Code's Workflow tool, and no subagent-level
model pinning at the plugin-manifest layer (confirmed above: the agent frontmatter schema is
`name`/`description` only). This adapter's skills and agents give you real per-tier
delegation and doctrine, but composing them into a repeatable, unattended multi-step run —
and enforcing which model each tier actually uses — still has to be driven manually: you
dispatch the agents yourself, in the order `conduct` describes, and you pick each agent's
model by hand since the plugin schema cannot pin it. No deterministic engines ship in this
adapter; orchestration is entirely model-driven, same ceiling position as the Codex adapter.

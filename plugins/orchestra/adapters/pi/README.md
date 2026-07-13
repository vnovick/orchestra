# orchestra for Pi

Pi has a real extension system (TypeScript, loaded via `jiti`, no compile step) with native
command registration and native model pinning, but **no subagent/Task-tool dispatch** — there is
no API to run an isolated second session on a different model in parallel. Ceiling: see the
[fleet order](../../../../README.md#other-clis) in the root README — Pi is last: a single command
plus a model-pinning tool, sequential only. The one running session switches its own model
between phases; it never forks into independent tiered agents.

## What you get

Installing this repo as a Pi **package** (Option A below) gives you two things, declared via
the `pi` key in the repo's root `package.json`. (Option B — the single-file copy — gets the
extension only: a bare file copy never resolves the package manifest, so the skills don't load.)

- **The extension** (`pi.extensions`): the `conduct` command plus the `orchestra_set_tier`
  model-pinning tool — see "What ships" below.
- **Two doctrine skills** (`pi.skills`): `./plugins/orchestra/skills/routing-doctrine` and
  `./plugins/orchestra/skills/verify-before-done`, reachable as `/skill:routing-doctrine` and
  `/skill:verify-before-done` once Pi discovers the package. These are orchestra's
  harness-agnostic doctrine — the routing table/tiering rationale and the fail-closed
  verification contract — with no Claude-Code-specific mechanics in their prose.

**Deliberately not exposed to Pi:** `conduct` and `analyze`, the other two skills in
`plugins/orchestra/skills/`. Both are heavy with Claude-Code-only mechanics (the Workflow
tool, the conductor/bug-hunt engines, `AskUserQuestion`) that don't exist in Pi and would
mislead a Pi session reading them as if they were actionable instructions. The orchestration
doctrine those skills carry is instead delivered to Pi through the extension's own `/conduct`
command (see "What ships"), condensed for what Pi can actually do (sequential model pinning,
no subagent dispatch) rather than copied verbatim.

## What ships

- `orchestra.ts` — a single-file extension, no build step, no npm dependencies. Its default
  export factory registers:
  - `orchestra_set_tier` — a tool the agent itself can call mid-conversation to pin the active
    model to one of orchestra's six routing tiers (scout/analyst/coder/planner/judge/synthesist),
    via `ctx.modelRegistry.find(provider, id)` + `pi.setModel(model)`.
  - `conduct` — a command whose handler injects the inline orchestration doctrine as a user
    message (`ctx.sendUserMessage`, "Always triggers a turn" per the docs): decompose into typed
    subtasks with explicit dependencies (ambiguous dependency = blocked, not a guess); route each
    phase through `orchestra_set_tier` before working it; verify fail-closed (no gate, a dead
    gate, or an uncertain verdict is "unverified", never rounded up); synthesize into confirmed /
    unverified / refuted / blocked, strictly separated; never commit, push, or merge — the human
    lands every change.
  - A **run-scoped `tool_call` guard** — see "Run-scoped write-safety guard" below.

## Run-scoped write-safety guard

The doctrine prompt above tells the agent never to commit, push, or merge — but a prompt is
words, not enforcement. The extension backs it with one real mechanical check, active only for
the duration of a conducted run:

- `/conduct` sets a module-scoped `conductActive = true` flag before injecting the doctrine
  prompt.
- A `pi.on("tool_call", ...)` handler runs before every tool executes. While `conductActive` is
  true, it inspects any `bash` tool call's `event.input.command`, splits it on `;`, `&&`, `||`,
  `|` into segments (same idea as `plugins/orchestra/hooks/scripts/write-safety.mjs`'s
  `segments()`), and for each segment finds the git subcommand — skipping leading env-assignments
  and `-C`/`-c` flag pairs — mirroring that file's `gitSubcommand()`. If the subcommand is
  `commit`, `push`, or `merge`, the handler returns `{ block: true, reason: "..." }`, which per
  the docs is the only way a `tool_call` handler can block execution.
- A `pi.on("input", ...)` handler ends the window: any user-sourced turn (`event.source !==
  "extension"` — i.e. not the doctrine prompt's own `sendUserMessage` injection round-tripping
  back through this same event) resets `conductActive = false`. In practice: the guard is active
  from `/conduct` until your next prompt.

**This is a doctrine reminder, not a security boundary.** Pi extensions run with the user's full
system permissions (per the docs' own warning), and this check is a deliberately smaller port of
`write-safety.mjs`'s subcommand parsing — it does not unwrap `$(...)`, backticks, `sh -c '...'`,
or `command`/`exec`/`env`/`eval` wrapper prefixes the way that file's `allSegments()` /
`normalizeHead()` do for Claude Code's mechanically-enforced `PreToolUse` hook. Its job is to
catch an ordinary conducted run drifting into "just land it," not to defeat someone deliberately
trying to route around it.

The guard only watches the `tool_call` event — i.e. only bash commands the *agent* runs. A
human typing `!git commit` at their own prompt (Pi's user-initiated bash path, not a tool
call the agent issued) is deliberately untouched: the doctrine is "the human lands every
change," so a human landing a change themselves is the contract working as intended, not a
gap to close.

- A one-line addition to the repo's root `package.json` (`"pi": { "extensions": [...] }`) so a
  `git:` package install of this repo actually discovers the adapter file (see Install below —
  without this, `git:` would clone the whole repo but auto-discovery would find nothing, since
  the file lives several directories deep and the repo root has no `extensions/` convention
  directory).

## Research (Step 1, quoted)

Fetched `https://pi.dev/docs/latest/extensions` and `https://pi.dev/docs/latest/packages`
directly (curl, static HTML — not the WebFetch tool's summarizer, to avoid quoting a paraphrase)
on 2026-07-07 (full extraction and line numbers are logged in this adapter's git history);
key quotes:

**Re-verified 2026-07-07 for the run-scoped guard** (same doc page, `curl`'d again — the
`/extensions` URL 404s with a trailing slash but 200s without one):

- **`tool_call`.** "Fired after `tool_execution_start`, before the tool executes. Can block. ...
  Return values from `tool_call` only control blocking via `{ block: true, reason?: string }`."
  Docs' own quick-start example: `pi.on("tool_call", async (event, ctx) => { if (event.toolName
  === "bash" && event.input.command?.includes("rm -rf")) { ... return { block: true, reason:
  "Blocked by user" }; } });`. The typed form uses the exported `isToolCallEventType("bash",
  event)` helper, narrowing `event.input` to `{ command: string; timeout?: number }`.
- **`input`.** "Fired when user input is received, after extension commands are checked but
  before skill and template expansion." Fields: `event.text`, `event.images`, `event.source`
  (`"interactive" | "rpc" | "extension"`), `event.streamingBehavior`. Results: `"continue"` —
  "pass through unchanged (default if handler returns nothing)"; `"transform"`; `"handled"`. The
  docs' own example uses `event.source === "extension"` specifically to "skip processing for
  extension-injected messages" — i.e. an extension's own `sendUserMessage` call round-trips back
  through this same `input` event, tagged with that source.

**Factory signature.** "An extension exports a default factory function that receives
`ExtensionAPI`. The factory can be synchronous or asynchronous," e.g. `export default function
(pi: ExtensionAPI) { ... }`.

**`registerCommand`.** `pi.registerCommand(name, options)` where `options` includes
`description`, `handler: async (args, ctx) => {...}`, and optional
`getArgumentCompletions(prefix)`. Docs example: `pi.registerCommand("hello", { description: "Say
hello", handler: async (args, ctx) => { ctx.ui.notify(...) } })`. "If multiple extensions
register the same command name, pi keeps them all and assigns numeric invocation suffixes."

**Injecting a prompt.** The handler does not return a value to the conversation; it calls
`ctx.sendUserMessage(content, options?)`: "Send a user message to the agent... this sends an
actual user message that appears as if typed by the user. Always triggers a turn." (For custom,
non-user messages there's a separate `pi.sendMessage()`/`ctx.sendMessage()` with
`deliverAs: "steer" | "followUp" | "nextTurn"` — not what this adapter uses, since we want the
doctrine to read as the user's own instruction.)

**Model selection — genuinely supported.** `pi.setModel(model)`: "Set the current model. Returns
`false` if no API key is available for the model," resolved via
`ctx.modelRegistry.find("anthropic", "claude-sonnet-4-5")` in the docs' own example. The
`model_select` event fires "when the model changes via `/model` command, model cycling (Ctrl+P),
or session restore," with `event.model`, `event.previousModel`, `event.source`. There is,
however, **no subagent-dispatch API** anywhere in the reference (`ExtensionAPI` methods list has
no "spawn session on model X" primitive) — `pi.setModel()` changes the *one* active session's
model, so tiering in this adapter is sequential (the running turn switches itself between
phases), never parallel isolated agents like Claude Code's Task tool or OpenCode's per-agent
`model:` frontmatter.

**`settings.json` reference forms.** Two different arrays, per `extensions.md`: `"extensions":
["/path/to/local/extension.ts", "/path/to/local/extension/dir"]` for local file/directory paths,
loaded directly. Per `packages.md`, `"packages": ["npm:@foo/bar@1.0.0", "git:github.com/user/
repo@v1"]` for whole-package installs — `git:` accepts `git:github.com/user/repo@v1`,
`git:git@github.com:user/repo@v1`, or protocol URLs (`https://`, `ssh://`) without the prefix.
Local paths: "If the path is a file, it loads as a single extension. If it is a directory, pi
loads resources using package rules." Git/npm packages resolve resources via a `pi` key in
`package.json` (`"pi": { "extensions": ["./path"] }`, "Paths are relative to the package root")
or, absent that manifest, convention directories (`extensions/`, `skills/`, ...) at the package
root — this is why a bare `git:github.com/vnovick/orchestra` install needs the root
`package.json` manifest entry this task added; without it, auto-discovery would find nothing that
deep in the tree.

**Single-file vs. package layout.** "Extension Styles": *Single file* — "simplest, for small
extensions," `~/.pi/agent/extensions/my-extension.ts`; *Directory with `index.ts`* — for
multi-file extensions; *Package with dependencies* — directory with `package.json` +
`node_modules/` after `npm install`. This adapter is deliberately the first style — single file,
zero dependencies (only the two documented-as-bundled imports, `@earendil-works/pi-coding-agent`
types and `@earendil-works/pi-ai`'s `StringEnum`, plus `typebox` for tool parameters — all three
listed in the docs' "Available Imports" table as resolved by Pi's runtime, not repo npm deps).

## Install

**Option A — `git:` package reference** (whole-repo install; relies on the root `package.json`
`pi.extensions` entry added by this task). Add to `~/.pi/agent/settings.json` (global) or
`.pi/settings.json` (project):

```json
{
  "packages": ["git:github.com/vnovick/orchestra@main"]
}
```

or run `pi install git:github.com/vnovick/orchestra@main` (`-l` for project scope). This clones
the repo, finds the root `package.json`'s `pi.extensions` entry, and loads
`plugins/orchestra/adapters/pi/orchestra.ts` as a single extension.

**Option B — copy to `.pi/extensions/`** (simplest, no package resolution to reason about): copy
the file directly —

```sh
mkdir -p .pi/extensions
cp plugins/orchestra/adapters/pi/orchestra.ts .pi/extensions/orchestra.ts
```

Project-local `.pi/extensions/*.ts` entries auto-load once the project is trusted (per the docs'
Extension Locations table). For global use, copy to `~/.pi/agent/extensions/` instead.

Try either without installing first via `pi -e ./plugins/orchestra/adapters/pi/orchestra.ts` or
`pi -e git:github.com/vnovick/orchestra`.

## Usage

- `/conduct <task>` — injects the orchestration doctrine as your next user message and starts the
  run in this session.
- The agent calls `orchestra_set_tier` (a normal tool call, visible in the transcript) at the
  start of each phase to pin the model for that phase; if no API key is configured for a tier's
  model, the tool reports that plainly and the run continues on the current model rather than
  silently claiming a switch happened.

## What's native vs. doctrine

- **Native:** command registration (`registerCommand`), the model switch itself
  (`ctx.modelRegistry.find` + `pi.setModel`, exposed as the `orchestra_set_tier` tool so the
  *agent* — not just the extension — can trigger it mid-run), the `model_select` event if you
  want to observe switches from other extensions, and — as of this task — the run-scoped
  `tool_call` guard that mechanically blocks `git commit`/`push`/`merge` bash calls while a
  conducted run is active (see "Run-scoped write-safety guard" above). That guard is real
  enforcement, not prompt text, though it is deliberately narrower in scope than
  `write-safety.mjs`'s hook (see the caveat there).
- **Doctrine (prompt text only):** the decomposition shape, the routing table's tier
  assignments, the fail-closed verification contract, and the confirmed/unverified/refuted/
  blocked separation. Pi has no gate/verify primitive and no subagent isolation to enforce any of
  this mechanically — the injected prompt is the only enforcement, same as it is for a human
  reading a style guide.

## Ceiling caveat

Pi's extension API gives real command registration and real (if sequential) model pinning, which
is more native leverage than Codex or Cursor currently expose — but it has no equivalent of
Claude Code's Task tool or Workflow engine: there is no way for this extension to launch a second,
isolated session on a different model and get its result back into the current run. Every "tier"
in this adapter is the same one conversation switching its own model in turn, not six agents
running in parallel with independent context. Composing a deterministic, repeatable, unattended
multi-phase pipeline (wave scheduling, cached resume, a budget floor) is out of reach for a Pi
extension today; this adapter's job is honest sequential doctrine plus a real model-pin tool, not
a claim of parallel orchestration.

**API pending re-verification:** none — Step 1's research above was fetched directly from
`pi.dev` (not reconstructed from memory or an unreachable-docs fallback); re-verify only if this
adapter stops working against a future Pi release.

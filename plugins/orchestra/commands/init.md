---
description: "Structure-aware orchestra setup: inventories the repo's existing state and harnesses, presents one extraction/scaffold plan for approval, then executes exactly that plan. Creates .orchestra/ state, probes + arm-checks gates, and offers native adapter installs per detected harness. Idempotent; never overwrites without the plan having shown it."
disable-model-invocation: true
---

Initialize orchestra in the current repo: inventory first, plan second, execute only what the human approved.

## 1. Inventory (read-only — touch nothing yet)

- Orchestra state: existing `.orchestra/` contents; `.orchestra/config.json` if present.
- Repo harness: `.claude/` (agents, skills, commands, settings), CLAUDE.md / AGENTS.md, gate commands (package.json scripts, Makefile, CI config), seed tools (knip / jscpd config or devDependency).
- Monorepo / workspace shape: `pnpm-workspace.yaml`, `turbo.json`, `nx.json`, `lerna.json`, or a `workspaces` field — record it. In a workspace, root gates usually fan out across packages (`turbo test`, `nx test`), and a fresh checkout has no `node_modules` / generated files. Detect a **hydration need** — `node_modules` gitignored + a lockfile present (`pnpm-lock.yaml`/`package-lock.json`/`yarn.lock`), plus any codegen the gates depend on (e.g. a generated-types directory that is gitignored, a `*:codegen`/`prebuild` script) — and note the command that would hydrate a fresh worktree.
- Source of truth: if BOTH CLAUDE.md and AGENTS.md exist, note whether either declares precedence over the other (e.g. "read AGENTS.md first," "this file corrects drift in …") — that ordering matters because orchestra agents conform to these files and must not follow a stale one the primary overrides.
- Harness detection — record which of these this repo/team actually uses: Claude Code (always — you are running in it), Codex (`.codex/` directory or Codex-flavored AGENTS.md conventions), Cursor (`.cursor/` directory), Antigravity (its project config directory), Pi (`.pi/` directory or a `pi` section in settings.json), OpenCode (`.opencode/` directory).
- Other agent tooling & worktree collision: note any agent-config dirs orchestra doesn't natively adapt (e.g. `.agents/`, `.aider/`) so they aren't silently ignored, and any pre-existing git-worktree workflow (`.worktrees/`, `.claire/`, or `git worktree list` showing trees you didn't create) — orchestra's write isolation also creates worktrees, so flag the coexistence rather than colliding with it.

## 2. Plan (present once, approve once)

Present ONE table: each item → action → destination → status (`create` | `exists — skip` | `collision — namespaced orchestra-<name>` | `update — diff shown`). Rows:

1. `.orchestra/runs/`, `.orchestra/lessons.md` (header: `# orchestra lessons — human-approved routing/refuted/repo-quirk/pattern/deviation entries. Edit freely; orchestra appends only with approval.`), `.orchestra/lessons-rejected.md` (header: `# rejected lesson candidates — kept so they are never re-proposed`). Never overwrite existing files.
2. `.orchestra/config.json` — probe results: `gates` (quote what you found and where; in a monorepo, record both the root fan-out gate and, when relevant, per-package gates so a scoped run can pick the cheaper one), `seedTools` (`{ "knip": true|false, "jscpd": true|false }`), optional `worktreeSetup` (the hydration command a fresh write-worktree needs before gates can run — proposed from the workspace/lockfile/codegen inventory, e.g. `"pnpm install --frozen-lockfile && pnpm codegen"`; omit or `""` for self-contained repos), optional `sourceOfTruth` (`{ "primary": "CLAUDE.md" | "AGENTS.md", "secondary": …, "note": "<how they relate / known drift>" }` when both exist and precedence matters), and the gate arm-check: for each gate, validate it can fail — in a DISPOSABLE copy (temp dir or scratch worktree, never the user's working tree), introduce a known-bad change matched to the gate (a test asserting `1 === 2`; a deliberate type error; a lint violation), run the gate, expect NON-ZERO exit, then clean up. **If a `worktreeSetup` is needed, run it in the disposable copy before the gate** so the arm-check tests your bad input, not missing dependencies; a gate that can't run even after setup is recorded `unarmed` with that reason, not silently. Record `"gatesValidated": { "<command>": "armed" | "unarmed" }`. If `config.json` exists, show a diff and mark the row `update — diff shown`.
3. `.gitignore` `.orchestra/` entry, and a short "## orchestra" section in CLAUDE.md or AGENTS.md pointing at `/orchestra:conduct` and `.orchestra/lessons.md` — each its own excludable row.
4. Enforcement config: `config.json` also carries `"enforcement": { "blockGitWrites": true }` (the plugin's write-safety hook denies `git commit/push/merge` from orchestra agents by default; set `false` here to disable for this repo). The hook reads this flag from the **committed** `HEAD:.orchestra/config.json` only — a working-tree edit cannot disable it — so if the user opts out, tell them the change must be committed (`git add -f .orchestra/config.json` when `.orchestra/` is gitignored). Surface the current value in the plan.
5. Per DETECTED harness only (never install unprompted; each row excludable):
   - **Codex:** enable the orchestra Codex plugin from this repo as a marketplace source; fallback rows copy `plugins/orchestra/adapters/codex/agents/*.toml` → `~/.codex/agents/` and the profile files → `~/.codex/`.
   - **Cursor:** point at this repo's Cursor marketplace (`.cursor-plugin/marketplace.json`) for plugin install — no file copying.
   - **Antigravity:** install per its plugin mechanism as documented in `plugins/orchestra/adapters/antigravity/README.md`.
   - **Pi:** add the extension reference to Pi settings (`git:` form), or copy the single extension file from `plugins/orchestra/adapters/pi/` into `.pi/extensions/` as fallback.
   - **OpenCode:** copy `plugins/orchestra/adapters/opencode/{agent,command}/` into `.opencode/` (file copy is OpenCode's mechanism).

Name collisions in any shared space (`.claude/`, `.opencode/`, `.pi/extensions/`) are resolved by namespacing the incoming file `orchestra-<name>` — shown in the plan, never silent.

Ask for approval of the whole plan at once (AskUserQuestion when interactive); the human may exclude rows or adjust names. Execute ONLY the approved rows.

**Non-interactive session:** write the full plan to `.orchestra/init-pending.md`, execute NOTHING, and say so in your report. Pending plans are never auto-executed.

## 3. Execute + report

Apply approved rows exactly. Report per row: created / skipped (existed) / namespaced / updated, plus the probe and arm-check results. Re-running init later must produce a no-op plan when nothing changed (idempotent).

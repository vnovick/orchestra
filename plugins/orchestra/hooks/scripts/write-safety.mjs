#!/usr/bin/env node
// orchestra write-safety hook (PreToolUse). Denies contract-violating tool
// calls from orchestra's own agents; calls without an orchestra agent_type
// (the user's session, other plugins' agents) are never touched.
//
// Fail-closed contract (ported from itervox's `cmd/itervox/hook_cmd.go`: "a
// failure to decide is an ask, never a silent allow"): Claude Code treats a
// crashing hook as NON-blocking, so an uncaught exception here would silently
// disable every rule below. Unreadable stdin and any thrown error therefore
// emit permissionDecision "ask" — the human decides, the call never sails
// through unexamined.
import { readFileSync, existsSync, realpathSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { dirname, join, resolve, basename } from 'node:path'

const READ_ONLY = new Set([
  'orchestra:scout', 'orchestra:analyst', 'orchestra:planner',
  'orchestra:judge', 'orchestra:synthesist',
])
const FILE_TOOLS = new Set(['Write', 'Edit', 'NotebookEdit'])
// pull = fetch+merge. commit-tree/update-ref/fast-import are the plumbing
// behind `git commit`: `git update-ref HEAD $(git commit-tree ...)` lands a
// commit without ever saying "commit", so the porcelain-only set was a bypass.
// symbolic-ref is handled separately (its one-arg form is a read).
// cherry-pick, revert, am and rebase also create commits, so they are
// commits too, not just mutations.
const GIT_WRITE = new Set(['commit', 'push', 'merge', 'pull', 'commit-tree', 'update-ref', 'fast-import', 'cherry-pick', 'revert', 'am', 'rebase'])
const GIT_MUTATING = new Set([
  'add', 'apply', 'checkout', 'restore', 'stash', 'clean', 'reset',
  'rm', 'mv', 'cherry-pick', 'revert', 'rebase', 'am', 'worktree', 'switch',
])
// Deliberately NOT in GIT_MUTATING: `branch` and `tag`. Bare `git branch` /
// `git tag` are read-only LISTING commands that scouts/analysts legitimately
// run, and this string-naive parser cannot reliably tell the list forms from
// the write forms (`git branch -D x`, `git tag v1.0`). Blanket-denying them
// would false-positive on routine recon, so they stay out; `switch` is
// unambiguous (always a working-tree write) and is included.
const MUTATING_HEADS = new Set([
  'rm', 'mv', 'cp', 'mkdir', 'touch', 'tee', 'dd', 'truncate',
  'chmod', 'chown', 'ln', 'rsync', 'install',
])

function ask(reason) {
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'ask',
      permissionDecisionReason: `orchestra write-safety could not decide (${reason}) — asking instead of allowing (fail-closed).`,
    },
  }))
  process.exit(0)
}

function deny(reason) {
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: reason,
    },
  }))
  process.exit(0)
}

// Is the opt-out ({"enforcement":{"blockGitWrites":false}}) in force?
// Rules come from the COMMITTED config, not the working tree (itervox referee:
// "rules come from the base ref"): a coder owns its worktree, so a
// working-tree .orchestra/config.json is agent-writable and cannot be allowed
// to switch its own guard off. Inside a git repo we read HEAD's copy via
// `git show`; any failure there (no HEAD, file not committed, git missing or
// slow, unparseable JSON) → enforce. Only outside any git repo (no .git at or
// above cwd) do we fall back to the legacy working-tree walk. Any error at
// all → enforce.
function blockGitWritesEnabled(cwd) {
  try {
    const start = cwd || process.cwd()
    if (insideGitRepo(start)) {
      let committed
      try {
        committed = execFileSync('git', ['-C', start, 'show', 'HEAD:.orchestra/config.json'], {
          encoding: 'utf8', timeout: 2000, stdio: ['ignore', 'pipe', 'ignore'],
        })
      } catch { return true } // not committed / no HEAD / git unavailable → enforce
      return JSON.parse(committed)?.enforcement?.blockGitWrites !== false
    }
    return workingTreeWalkEnabled(start)
  } catch { return true }
}

// A .git entry (dir, or the gitfile of a linked worktree) at or above cwd.
// Checked on the filesystem rather than via `git rev-parse` so a broken or
// unreachable git cannot masquerade as "not a repo" and reopen the
// working-tree path.
function insideGitRepo(start) {
  let dir = start
  for (let i = 0; i < 64; i++) {
    if (existsSync(join(dir, '.git'))) return true
    const parent = dirname(dir)
    if (parent === dir) return false
    dir = parent
  }
  return true // implausibly deep → assume repo (committed-config path, fail-closed)
}

// Legacy (non-git) path: walk up from cwd for .orchestra/config.json;
// absent/unreadable = enforce.
function workingTreeWalkEnabled(start) {
  let dir = start
  for (let i = 0; i < 64; i++) {
    const p = join(dir, '.orchestra', 'config.json')
    if (existsSync(p)) {
      try {
        const cfg = JSON.parse(readFileSync(p, 'utf8'))
        if (cfg?.enforcement?.blockGitWrites === false) return false
      } catch { /* unreadable → fail closed */ }
      return true
    }
    const parent = dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  return true
}

// String-naive segment split; fail-closed is acceptable for enforcement.
// Splits on newlines (bare multi-line commands), ;, &&, ||, |, and a single &
// (background/sequencing separator) — note hasFileRedirect runs on the raw,
// unsplit command string, so this does not affect fd-dup handling (2>&1).
const segments = (command) => command.split(/\r?\n|;|&&|\|\||\||&/).map((s) => s.trim()).filter(Boolean)

// Strip evasion prefixes before head-token parsing: backslash-escaping of a
// word char (\git → git), shell builtin/wrapper prefixes
// (command/builtin/exec/env/eval), and leading subshell/brace-group markers
// ("(", "{") so `(git commit -m x)` and `{ git commit -m x; }` heads parse as
// "git" rather than "(git" / "{". Stripped repeatedly so "command exec git"
// fully unwraps to "git" and nested wrappers like "({ git commit -m x; })"
// also unwrap.
function normalizeHead(segment) {
  let s = segment.replace(/\\(?=\w)/g, '')
  for (;;) {
    let stripped = s.replace(/^\s*(?:command|builtin|exec|env|eval)\s+/, '')
    stripped = stripped.replace(/^\s*[({]+\s*/, '')
    if (stripped === s) break
    s = stripped
  }
  return s
}

// One level of $( ... ) nesting; deeper nesting is caught because the
// extracted content is re-queued and re-scanned by allSegments().
const DOLLAR_PAREN_RE = /\$\(((?:[^()]|\([^()]*\))*)\)/g
const BACKTICK_RE = /`([^`]*)`/g
// sh|bash|zsh|dash -c '<str>' / -c "<str>" — captures the quoted script body.
// The flag token may bundle other short flags with -c (e.g. -lc, -eu c),
// so match any dash-prefixed token that ends in "c" rather than a bare -c.
//
// The quoted body is matched as two LINEAR alternatives (double-quoted with
// backslash-escapes, single-quoted with no escapes) rather than a single
// backreference-based pattern like (['"])((?:\.|(?!\1)[\s\S])*)\1. The
// backreference form is exponential on unterminated input (e.g. `sh -c "` +
// many backslashes with no closing quote): (?!\1)[\s\S] and \\. both match a
// plain backslash, so the engine has an ambiguous number of ways to partition
// a run of backslashes and backtracks over all of them once the trailing \1
// fails to match. Splitting per quote character removes the ambiguity (each
// alternative's grammar is unambiguous on its own), so this cannot blow up.
const SHELL_C_RE = /\b(?:sh|bash|zsh|dash)\b\s+(?:-\S+\s+)*-[a-zA-Z]*c\s+(?:"((?:\\.|[^"\\])*)"|'([^']*)')/g
// eval '<str>' / eval "<str>" — captures the quoted script body, same idea
// as SHELL_C_RE since `eval "git push"` is another string-wrapped command.
const EVAL_RE = /\beval\s+(?:"((?:\\.|[^"\\])*)"|'([^']*)')/g

const unescapeQuotes = (s) => s.replace(/\\(["'\\])/g, '$1')

// Pull additional command strings out of substitution/wrapper syntax so they
// get analyzed by the same rules as a top-level segment.
function extractNested(segment) {
  const found = []
  for (const m of segment.matchAll(DOLLAR_PAREN_RE)) found.push(m[1])
  for (const m of segment.matchAll(BACKTICK_RE)) found.push(m[1])
  for (const m of segment.matchAll(SHELL_C_RE)) found.push(unescapeQuotes(m[1] ?? m[2]))
  for (const m of segment.matchAll(EVAL_RE)) found.push(unescapeQuotes(m[1] ?? m[2]))
  return found
}

// Original segments plus everything reachable through wrapper/substitution
// expansion, each normalized for head-token parsing. Fail-closed: this only
// ever ADDS segments to analyze, never removes coverage. Also returns every
// raw nested string pulled out along the way (across all recursion levels,
// since the queue re-runs extractNested on re-segmented nested content) so
// callers can run redirect detection against wrapper bodies too — not just
// the top-level command string, which stripQuoted would blank out.
function allSegments(command) {
  const out = []
  const nested = []
  const queue = segments(command)
  const seen = new Set()
  while (queue.length) {
    const raw = queue.shift()
    if (seen.has(raw)) continue
    seen.add(raw)
    out.push(normalizeHead(raw))
    for (const n of extractNested(raw)) {
      nested.push(n)
      for (const s of segments(n)) queue.push(s)
    }
  }
  return { segs: out, nested }
}

function tokensAfterEnvAssignments(segment) {
  const tokens = segment.split(/\s+/)
  let i = 0
  while (i < tokens.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[i])) i++
  return tokens.slice(i)
}

function gitSubcommand(segment) {
  const tokens = tokensAfterEnvAssignments(segment)
  if (tokens[0] !== 'git') return null
  let i = 1
  while (i < tokens.length) {
    const t = tokens[i]
    // Global options that take a SEPARATE argument — skipping only the flag
    // would read its argument as the subcommand (`git --git-dir /x commit`
    // parsed as subcommand "/x" was a bypass).
    if (t === '-C' || t === '-c' || GIT_ARG_OPTS.has(t)) { i += 2; continue }
    if (t.startsWith('-')) { i++; continue }
    return t
  }
  return null
}
const GIT_ARG_OPTS = new Set(['--git-dir', '--work-tree', '--namespace', '--super-prefix', '--config-env', '--exec-path'])

// `git symbolic-ref HEAD` reads; `git symbolic-ref HEAD refs/heads/x` and
// `-d/--delete` write a ref. Deny only the write forms so recon stays usable.
function isSymbolicRefWrite(segment) {
  if (gitSubcommand(segment) !== 'symbolic-ref') return false
  const tokens = tokensAfterEnvAssignments(segment)
  const after = tokens.slice(tokens.indexOf('symbolic-ref') + 1)
  if (after.some((t) => t === '-d' || t === '--delete')) return true
  // -m takes an argument (reflog message); skip it so it isn't counted as a ref.
  const positional = []
  for (let i = 0; i < after.length; i++) {
    if (after[i] === '-m') { i++; continue }
    if (!after[i].startsWith('-')) positional.push(after[i])
  }
  return positional.length >= 2
}

const headCommand = (segment) => tokensAfterEnvAssignments(segment)[0] ?? null

// `gh pr merge` lands a PR — the same contract violation as `git merge`. Only
// the merge subcommand is denied: view/list/diff/checks are read-only and
// `gh pr create` merely proposes (the human still lands it), so every other
// gh subcommand stays allowed. Flags between/after the words are skipped, and
// so are the ARGUMENTS of the repo-selecting flags (`-R o/r`, `--repo o/r`) —
// otherwise `gh -R o/r pr merge` reads "o/r" as the first word and slips past.
// `--repo=o/r` / `-Ro/r` are single tokens and already skipped as flags.
const GH_ARG_FLAGS = new Set(['-R', '--repo', '--hostname'])
function isGhPrMerge(segment) {
  const tokens = tokensAfterEnvAssignments(segment)
  if (tokens[0] !== 'gh') return false
  const words = []
  for (let i = 1; i < tokens.length; i++) {
    const t = tokens[i]
    if (GH_ARG_FLAGS.has(t)) { i++; continue }
    if (t.startsWith('-')) continue
    words.push(t)
  }
  return words[0] === 'pr' && words[1] === 'merge'
}

// Naive, non-nested quoted-span removal — for redirect detection ONLY. The
// wrapper-expansion pass above needs the quoted content intact, so it always
// runs on the unstripped command string, never on this stripped form.
const stripQuoted = (s) => s.replace(/"[^"]*"/g, '').replace(/'[^']*'/g, '')

// A redirect that writes a file: >, >>, &> — excluding fd dups (2>&1, >&2)
// and /dev/null sinks (>/dev/null, 2>/dev/null, &>/dev/null, >>/dev/null).
// Quoted text (e.g. grep "=>", awk '$1 > 2') is stripped first so a literal
// ">" inside a string isn't mistaken for shell redirection.
function hasFileRedirect(command) {
  let s = stripQuoted(command)
  s = s.replace(/\d*>&\d+/g, '')
  s = s.replace(/&?\d*>{1,2}\s*\/dev\/null/g, '')
  return />/.test(s)
}

// Agent-protected paths under .orchestra/: lessons files (Rule 3 — only the
// orchestrator appends, post-approval) and top-level .orchestra/*.json policy
// files (Rule 4 — config.json holds enforcement.blockGitWrites and gate
// settings; an agent writing it could switch its own guard off; policy lives
// in the human lane, as in itervox's referee). Deliberately NOT
// .orchestra/runs/** — reports and subtask results there are legitimate agent
// output; `[^\\/]` keeps the match to files directly under .orchestra/.
const PROTECTED_FILE_RE = /\.orchestra[\\/]+(?:lessons[^\\/]*\.md|[^\\/]+\.json)$/i
// A file tool's target as the filesystem will see it: resolved against the
// session cwd (so `.orchestra/./config.json` and `.orchestra/runs/../x.json`
// normalize), with the parent's symlinks resolved when it exists. Matched
// case-insensitively, since macOS and Windows filesystems usually are.
function resolvedTarget(target, cwd) {
  const abs = resolve(typeof cwd === 'string' && cwd ? cwd : '/', target.replace(/\\/g, '/'))
  try { return join(realpathSync(dirname(abs)), basename(abs)) } catch { return abs }
}
const PROTECTED_RE = /\.orchestra[\\/]+(?:lessons[^\\/\s'"]*\.md|[^\\/\s'"]+\.json)/
const PROTECTED_WRITE_HEADS = new Set(['tee', 'cp', 'mv', 'dd', 'install', 'rsync', 'ln', 'truncate'])
// A redirect whose TARGET is a protected file — `> f`, `>> f`, `2> f`, with an
// optional quote and an optional leading path (`>> /repo/.orchestra/lessons.md`
// — the old pattern required the target to START with `.orchestra`, so an
// absolute path was a bypass for writer tiers). Anchored on the redirect so a
// protected path merely quoted in content (a report citing
// `.orchestra/lessons.md` while redirecting to runs/report.md) is not a write.
const REDIRECT_TO_PROTECTED = /[0-9&]*>>?\s*['"]?(?:[^\s'";|&<>]*[\\/])?\.orchestra[\\/]+(?:lessons[^\\/\s'"]*\.md|[^\\/\s'"]+\.json)/
const protectedReason = (agentType, what) =>
  `orchestra write-safety: ${agentType} may not modify ${what} — lessons and .orchestra/*.json policy files change only through the human (main session); an agent must never edit its own guardrails.`

function main() {
  let input
  // Unreadable/unparseable stdin: we cannot even tell whose call this is, so we
  // cannot decide — ask (previously exit(0) = allow-everything).
  try { input = JSON.parse(readFileSync(0, 'utf8')) } catch (e) { ask(`unreadable hook input: ${e?.message ?? e}`) }

  const agentType = typeof input?.agent_type === 'string' ? input.agent_type : ''
  if (!agentType.startsWith('orchestra:')) process.exit(0)

  const tool = input.tool_name ?? ''
  const toolInput = input.tool_input ?? {}

  if (FILE_TOOLS.has(tool)) {
    const target = String(toolInput.file_path ?? toolInput.notebook_path ?? '')
    // Rules 3 + 4 — lessons and policy-file integrity for ANY orchestra agent.
    if (PROTECTED_FILE_RE.test(target) || PROTECTED_FILE_RE.test(resolvedTarget(target, input.cwd))) deny(protectedReason(agentType, target))
    // Rule 2a — read-only tiers never edit files.
    if (READ_ONLY.has(agentType)) {
      deny(`orchestra write-safety: ${agentType} is a read-only tier and may not use ${tool}. Report proposed changes in your output instead.`)
    }
    process.exit(0)
  }

  if (tool !== 'Bash') process.exit(0)
  const command = String(toolInput.command ?? '')
  const { segs, nested } = allSegments(command)

  // Rules 3 + 4 (Bash) — protected-file integrity for ANY orchestra agent. The
  // FILE_TOOLS branch above covers Write/Edit/NotebookEdit; this closes the
  // shell route (`echo x >> .orchestra/lessons.md`, tee/cp/mv/dd heads,
  // sed/perl -i). Fail-closed within a segment: a writing head plus any
  // unquoted protected path in that segment denies, even if the path is the
  // copy SOURCE (`cp .orchestra/config.json /tmp`) — cheap false positive,
  // reads via cat/grep stay allowed.
  for (const seg of segs) {
    const head = headCommand(seg)
    // A mutating head acting on an UNQUOTED protected path argument;
    // quote-stripped so a quoted mention isn't a target.
    const headWritesProtected = PROTECTED_RE.test(stripQuoted(seg)) && (
      (head !== null && PROTECTED_WRITE_HEADS.has(head))
      || ((head === 'sed' || head === 'perl') && /(^|\s)(-\w*i\w*|--in-place)\b/.test(seg))
    )
    if (REDIRECT_TO_PROTECTED.test(seg) || headWritesProtected) {
      deny(protectedReason(agentType, 'a lessons or .orchestra/*.json policy file via Bash'))
    }
  }

  // Rule 1 — never commit/push/merge/pull (incl. the plumbing that does the
  // same), and never `gh pr merge` (config-gated via the COMMITTED config,
  // default enforce).
  const optOut = '(Repo opt-out, read from the committed HEAD copy only: .orchestra/config.json {"enforcement":{"blockGitWrites":false}}.)'
  for (const seg of segs) {
    const sub = gitSubcommand(seg)
    const symWrite = isSymbolicRefWrite(seg)
    if ((sub && GIT_WRITE.has(sub)) || symWrite) {
      if (blockGitWritesEnabled(input.cwd)) {
        deny(`orchestra write-safety: ${agentType} may not run "git ${sub}" — orchestra never commits, pushes, or merges; the human lands every change. ${optOut}`)
      }
    }
    if (isGhPrMerge(seg) && blockGitWritesEnabled(input.cwd)) {
      deny(`orchestra write-safety: ${agentType} may not run "gh pr merge" — orchestra never commits, pushes, or merges; the human lands every change. ${optOut}`)
    }
  }

  // Rule 2b — read-only tiers: bash write-syntax deny-list (heuristic, fail-closed).
  if (READ_ONLY.has(agentType)) {
    // Check the top-level command AND every wrapper body pulled out by
    // extractNested (e.g. `sh -c "sort data > out.txt"` — stripQuoted would
    // blank out a quoted redirect at the top level, so the extracted body,
    // which no longer has its wrapping quotes, must be checked too).
    if (hasFileRedirect(command) || nested.some((n) => hasFileRedirect(n))) {
      deny(`orchestra write-safety: ${agentType} is read-only — file redirection writes files. Pipe output or use /dev/null instead.`)
    }
    for (const seg of segs) {
      const head = headCommand(seg)
      if (head && MUTATING_HEADS.has(head)) {
        deny(`orchestra write-safety: ${agentType} is read-only — "${head}" mutates the filesystem.`)
      }
      if ((head === 'sed' || head === 'perl') && /(^|\s)(-\w*i\w*|--in-place)\b/.test(seg)) {
        deny(`orchestra write-safety: ${agentType} is read-only — in-place editing (${head} -i) mutates files.`)
      }
      const sub = gitSubcommand(seg)
      // Rule 2b is unconditional (unlike Rule 1's config-gated opt-out), so it
      // must also cover Rule 1's write subcommands — a read-only tier can
      // never git-write, regardless of blockGitWrites.
      if ((sub && (GIT_WRITE.has(sub) || GIT_MUTATING.has(sub))) || isSymbolicRefWrite(seg)) {
        deny(`orchestra write-safety: ${agentType} is read-only — "git ${sub}" mutates the repository.`)
      }
    }
  }
  process.exit(0)
}

// Any uncaught error anywhere above → ask, never a crash (which Claude Code
// would treat as non-blocking, i.e. allow). process.exit() inside main does
// not throw, so deny/allow exits are unaffected.
try {
  main()
} catch (e) {
  ask(`internal error: ${e?.message ?? e}`)
}

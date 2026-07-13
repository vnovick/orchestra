#!/usr/bin/env node
// orchestra write-safety hook (PreToolUse). Denies contract-violating tool
// calls from orchestra's own agents; calls without an orchestra agent_type
// (the user's session, other plugins' agents) are never touched.
import { readFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'

const READ_ONLY = new Set([
  'orchestra:scout', 'orchestra:analyst', 'orchestra:planner',
  'orchestra:judge', 'orchestra:synthesist',
])
const FILE_TOOLS = new Set(['Write', 'Edit', 'NotebookEdit'])
const GIT_WRITE = new Set(['commit', 'push', 'merge', 'pull']) // pull = fetch+merge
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

// Walk up from cwd for .orchestra/config.json; absent/unreadable = enforce.
function blockGitWritesEnabled(cwd) {
  let dir = cwd || process.cwd()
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
    if (t === '-C' || t === '-c') { i += 2; continue }
    if (t.startsWith('-')) { i++; continue }
    return t
  }
  return null
}

const headCommand = (segment) => tokensAfterEnvAssignments(segment)[0] ?? null

// `gh pr merge` lands a PR — the same contract violation as `git merge`. Only
// the merge subcommand is denied: view/list/diff/checks are read-only and
// `gh pr create` merely proposes (the human still lands it), so every other
// gh subcommand stays allowed. Flags between/after the words are skipped, but
// a flag ARGUMENT (e.g. `gh --repo foo pr merge`) defeats this naive filter —
// acceptable for a string-naive, fail-closed-where-cheap parser.
function isGhPrMerge(segment) {
  const tokens = tokensAfterEnvAssignments(segment)
  if (tokens[0] !== 'gh') return false
  const words = tokens.slice(1).filter((t) => !t.startsWith('-'))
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

let input
try { input = JSON.parse(readFileSync(0, 'utf8')) } catch { process.exit(0) }

const agentType = typeof input?.agent_type === 'string' ? input.agent_type : ''
if (!agentType.startsWith('orchestra:')) process.exit(0)

const tool = input.tool_name ?? ''
const toolInput = input.tool_input ?? {}

if (FILE_TOOLS.has(tool)) {
  const target = String(toolInput.file_path ?? toolInput.notebook_path ?? '')
  // Rule 3 — lessons integrity: only the orchestrator appends, post-approval.
  if (/\.orchestra[\\/]+lessons[^\\/]*\.md$/.test(target)) {
    deny(`orchestra write-safety: ${agentType} may not modify ${target} — lessons change only through the human-approval flow in the main session.`)
  }
  // Rule 2a — read-only tiers never edit files.
  if (READ_ONLY.has(agentType)) {
    deny(`orchestra write-safety: ${agentType} is a read-only tier and may not use ${tool}. Report proposed changes in your output instead.`)
  }
  process.exit(0)
}

if (tool !== 'Bash') process.exit(0)
const command = String(toolInput.command ?? '')
const { segs, nested } = allSegments(command)

// Rule 3 (Bash) — lessons integrity for ANY orchestra agent. The FILE_TOOLS
// branch above covers Write/Edit/NotebookEdit; this closes the shell route
// (`echo x >> .orchestra/lessons.md`, tee/cp/mv/dd heads, sed/perl -i).
// Deliberately targeted to lessons paths only — .orchestra/runs/** writes
// (reports, subtask results) are legitimate agent output and stay allowed.
// Fail-closed within a segment: any redirect in a segment that names a
// lessons path denies, even if the redirect target might be elsewhere.
const LESSONS_RE = /\.orchestra[\\/]+lessons[^\\/]*\.md/
const LESSONS_WRITE_HEADS = new Set(['tee', 'cp', 'mv', 'dd'])
// A redirect whose TARGET is a lessons file — `> lessons`, `>> lessons`,
// `2> lessons`, or with a quoted target `>> "…lessons.md"`. Anchored on the
// redirect so a lessons path merely quoted in content (e.g. a report that
// cites `.orchestra/lessons.md` while redirecting to runs/report.md) is not
// mistaken for a write to it. Quoting the redirect target does not evade.
const REDIRECT_TO_LESSONS = /[0-9&]*>>?\s*['"]?\.orchestra[\\/]+lessons[^\\/\s'"]*\.md/
for (const seg of segs) {
  const head = headCommand(seg)
  // A mutating head acting on an UNQUOTED lessons path argument (tee/cp/mv/dd,
  // or in-place sed/perl); quote-stripped so a quoted mention isn't a target.
  const headWritesLessons = LESSONS_RE.test(stripQuoted(seg)) && (
    (head !== null && LESSONS_WRITE_HEADS.has(head))
    || ((head === 'sed' || head === 'perl') && /(^|\s)(-\w*i\w*|--in-place)\b/.test(seg))
  )
  if (REDIRECT_TO_LESSONS.test(seg) || headWritesLessons) {
    deny(`orchestra write-safety: ${agentType} may not write to a lessons file via Bash — lessons change only through the human-approval flow in the main session.`)
  }
}

// Rule 1 — never commit/push/merge/pull, and never `gh pr merge`
// (config-gated, default enforce).
for (const seg of segs) {
  const sub = gitSubcommand(seg)
  if (sub && GIT_WRITE.has(sub)) {
    if (blockGitWritesEnabled(input.cwd)) {
      deny(`orchestra write-safety: ${agentType} may not run "git ${sub}" — orchestra never commits, pushes, or merges; the human lands every change. (Repo opt-out: .orchestra/config.json {"enforcement":{"blockGitWrites":false}}.)`)
    }
  }
  if (isGhPrMerge(seg) && blockGitWritesEnabled(input.cwd)) {
    deny(`orchestra write-safety: ${agentType} may not run "gh pr merge" — orchestra never commits, pushes, or merges; the human lands every change. (Repo opt-out: .orchestra/config.json {"enforcement":{"blockGitWrites":false}}.)`)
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
    // must also cover Rule 1's three write subcommands (commit/push/merge) —
    // a read-only tier can never git-write, regardless of blockGitWrites.
    if (sub && (GIT_WRITE.has(sub) || GIT_MUTATING.has(sub))) {
      deny(`orchestra write-safety: ${agentType} is read-only — "git ${sub}" mutates the repository.`)
    }
  }
}
process.exit(0)

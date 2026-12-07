import { describe, it, expect } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const SCRIPT = new URL('../plugins/orchestra/hooks/scripts/write-safety.mjs', import.meta.url).pathname

const run = (input) => {
  const out = execFileSync('node', [SCRIPT], { input: JSON.stringify(input), encoding: 'utf8' })
  return out.trim() ? JSON.parse(out) : null
}
const denied = (r) => r?.hookSpecificOutput?.permissionDecision === 'deny'
const bash = (agent, command, extra = {}) =>
  ({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command }, agent_type: agent, ...extra })
const file = (agent, tool, file_path) =>
  ({ hook_event_name: 'PreToolUse', tool_name: tool, tool_input: { file_path }, agent_type: agent })

describe('write-safety hook', () => {
  it('never touches the user session (no agent_type)', () => {
    expect(run({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'git commit -m x' } })).toBeNull()
    expect(run(bash('code-reviewer', 'git commit -m x'))).toBeNull()   // non-orchestra agent
  })
  it('rule 1: denies git commit/push/merge for every orchestra agent', () => {
    expect(denied(run(bash('orchestra:coder', 'git commit -m "done"')))).toBe(true)
    expect(denied(run(bash('orchestra:coder', 'cd /tmp && git push origin main')))).toBe(true)
    expect(denied(run(bash('orchestra:scout', 'git -C /repo merge feature')))).toBe(true)
  })
  it('rule 1: subcommand-parses, not substring-matches', () => {
    expect(run(bash('orchestra:judge', 'git log --grep commit'))).toBeNull()
    expect(run(bash('orchestra:judge', 'git diff HEAD~1'))).toBeNull()
  })
  it('rule 1: honors blockGitWrites=false discovered by cwd walk-up', () => {
    const dir = mkdtempSync(join(tmpdir(), 'orch-hook-'))
    mkdirSync(join(dir, '.orchestra'), { recursive: true })
    writeFileSync(join(dir, '.orchestra', 'config.json'), JSON.stringify({ enforcement: { blockGitWrites: false } }))
    const nested = join(dir, 'a', 'b'); mkdirSync(nested, { recursive: true })
    expect(run(bash('orchestra:coder', 'git commit -m x', { cwd: nested }))).toBeNull()
    expect(denied(run(bash('orchestra:coder', 'git commit -m x', { cwd: tmpdir() })))).toBe(true) // no config found → enforce
  })
  it('rule 2a: read-only tiers cannot use file tools; coder can', () => {
    expect(denied(run(file('orchestra:judge', 'Write', '/tmp/x.txt')))).toBe(true)
    expect(denied(run(file('orchestra:scout', 'Edit', '/tmp/x.txt')))).toBe(true)
    expect(run(file('orchestra:coder', 'Write', '/tmp/x.txt'))).toBeNull()
  })
  it('rule 2b: read-only bash write-syntax denied; reads and sinks allowed', () => {
    expect(denied(run(bash('orchestra:scout', 'echo hi > /tmp/f')))).toBe(true)
    expect(denied(run(bash('orchestra:analyst', 'sed -i s/a/b/ file.txt')))).toBe(true)
    expect(denied(run(bash('orchestra:synthesist', 'git checkout -- .')))).toBe(true)
    expect(denied(run(bash('orchestra:planner', 'ls | tee out.txt')))).toBe(true)
    expect(run(bash('orchestra:judge', 'pnpm test 2>&1 | tail -5'))).toBeNull()
    expect(run(bash('orchestra:scout', 'grep -r foo . > /dev/null'))).toBeNull()
    expect(run(bash('orchestra:judge', 'pnpm install'))).toBeNull()
    expect(run(bash('orchestra:coder', 'echo hi > /tmp/f'))).toBeNull()   // coder writes are its job
  })
  it('rule 3: no orchestra agent touches lessons files', () => {
    expect(denied(run(file('orchestra:coder', 'Edit', '/repo/.orchestra/lessons.md')))).toBe(true)
    expect(denied(run(file('orchestra:synthesist', 'Write', '/repo/.orchestra/lessons-rejected.md')))).toBe(true)
    expect(run(file('orchestra:coder', 'Edit', '/repo/.orchestra/runs/r1/report.md'))).toBeNull()
  })
  it('rule 1: wrapper and substitution forms are caught', () => {
    expect(denied(run(bash('orchestra:coder', 'x=$(git commit -m x)')))).toBe(true)
    expect(denied(run(bash('orchestra:coder', 'sh -c "git commit -m x"')))).toBe(true)
    expect(denied(run(bash('orchestra:coder', "bash -c 'git push origin main'")))).toBe(true)
    expect(denied(run(bash('orchestra:coder', 'command git commit -m x')))).toBe(true)
    expect(denied(run(bash('orchestra:coder', '\\git merge feature')))).toBe(true)
    expect(denied(run(bash('orchestra:scout', 'echo `git push`')))).toBe(true)
  })
  it('rule 2b: wrappers cannot smuggle mutations for read-only tiers', () => {
    expect(denied(run(bash('orchestra:scout', 'x=$(rm -rf /tmp/x)')))).toBe(true)
    expect(denied(run(bash('orchestra:analyst', 'sh -c "git checkout -- ."')))).toBe(true)
    expect(denied(run(bash('orchestra:judge', 'command rm file')))).toBe(true)
  })
  it('rule 2b: quoted > is not a redirect; real redirects still are', () => {
    expect(run(bash('orchestra:scout', 'grep -rn "=>" src/'))).toBeNull()
    expect(run(bash('orchestra:analyst', "awk '$1 > 2 { print }' data.txt"))).toBeNull()
    expect(denied(run(bash('orchestra:scout', 'echo ">" > f.txt')))).toBe(true)
    expect(run(bash('orchestra:judge', 'git log --grep commit'))).toBeNull()   // precision retained
  })
  it('rule 2b: redirects inside quoted wrapper bodies are still redirects', () => {
    expect(denied(run(bash('orchestra:scout', 'sh -c "sort data > out.txt"')))).toBe(true)
    expect(denied(run(bash('orchestra:analyst', "bash -c 'echo x > f'")))).toBe(true)
    expect(denied(run(bash('orchestra:judge', 'bash -lc "echo x > f"')))).toBe(true)
    expect(run(bash('orchestra:scout', 'sh -c "grep foo bar > /dev/null"'))).toBeNull()
  })
  it('rule 1: env/eval wrappers are caught', () => {
    expect(denied(run(bash('orchestra:coder', 'env git commit -m x')))).toBe(true)
    expect(denied(run(bash('orchestra:coder', 'eval "git push origin main"')))).toBe(true)
  })
  it('fail-closed: unparseable stdin asks, never silently allows', () => {
    const out = JSON.parse(execFileSync('node', [SCRIPT], { input: 'not json', encoding: 'utf8' }))
    expect(out.hookSpecificOutput.permissionDecision).toBe('ask')
    expect(out.hookSpecificOutput.permissionDecisionReason).toMatch(/could not decide/)
    const empty = JSON.parse(execFileSync('node', [SCRIPT], { input: '', encoding: 'utf8' }))
    expect(empty.hookSpecificOutput.permissionDecision).toBe('ask')
  })
  it('fail-closed: an internal error anywhere in the hook asks instead of crashing', () => {
    // Valid JSON cannot make the parser throw, so sabotage a builtin the Bash
    // path depends on via --import: the hook must degrade to ask, not crash
    // (a crashing hook is non-blocking in Claude Code = silent allow).
    const preload = join(mkdtempSync(join(tmpdir(), 'orch-hook-')), 'boom.mjs')
    writeFileSync(preload, "String.prototype.split = function () { throw new Error('boom') }\n")
    const out = execFileSync('node', ['--import', preload, SCRIPT], {
      input: JSON.stringify(bash('orchestra:coder', 'git commit -m x')), encoding: 'utf8',
    })
    const r = JSON.parse(out)
    expect(r.hookSpecificOutput.permissionDecision).toBe('ask')
    expect(r.hookSpecificOutput.permissionDecisionReason).toMatch(/internal error/)
  })
  it('rule 1: git plumbing that lands commits is denied; read-only symbolic-ref stays allowed', () => {
    expect(denied(run(bash('orchestra:coder', 'git update-ref refs/heads/main abc123')))).toBe(true)
    expect(denied(run(bash('orchestra:coder', 'git commit-tree -p HEAD -m x deadbeef')))).toBe(true)
    expect(denied(run(bash('orchestra:coder', 'git update-ref HEAD $(git commit-tree -m x HEAD^{tree})')))).toBe(true)
    expect(denied(run(bash('orchestra:coder', 'git fast-import < stream')))).toBe(true)
    expect(denied(run(bash('orchestra:coder', 'git symbolic-ref HEAD refs/heads/other')))).toBe(true)
    expect(denied(run(bash('orchestra:coder', 'git --git-dir /repo/.git commit -m x')))).toBe(true)  // separate-arg global option
    expect(run(bash('orchestra:scout', 'git symbolic-ref --short HEAD'))).toBeNull()
  })
  it('rule 1: cherry-pick, revert, am and rebase create commits, so they are denied for the writer tier too', () => {
    for (const c of ['git cherry-pick abc123', 'git revert HEAD', 'git am < patch.mbox', 'git rebase main']) {
      expect(denied(run(bash('orchestra:coder', c))), c).toBe(true)
    }
  })
  it('rules 3+4: protected policy paths are matched after normalizing and case-folding', () => {
    for (const p of ['/repo/.orchestra/./config.json', '/repo/.orchestra/runs/../config.json', '/repo/.ORCHESTRA/Config.JSON', '/repo/.orchestra//lessons.md']) {
      expect(denied(run(file('orchestra:coder', 'Write', p))), p).toBe(true)
    }
    expect(denied(run({ ...file('orchestra:coder', 'Write', '.orchestra/./config.json'), cwd: '/repo' }))).toBe(true)
    expect(run(file('orchestra:coder', 'Write', '/repo/.orchestra/runs/r1/report.md'))).toBeNull()
  })
  it('rule 1: gh repo-selector flag arguments cannot hide pr merge', () => {
    expect(denied(run(bash('orchestra:coder', 'gh -R o/r pr merge 1')))).toBe(true)
    expect(denied(run(bash('orchestra:coder', 'gh pr -R o/r merge 1')))).toBe(true)
    expect(denied(run(bash('orchestra:coder', 'gh --repo o/r pr merge 1')))).toBe(true)
    expect(denied(run(bash('orchestra:coder', 'gh --repo=o/r pr merge 1')))).toBe(true)
    expect(run(bash('orchestra:coder', 'gh -R o/r pr view 1'))).toBeNull()
  })
  it('rule 4: no orchestra agent writes .orchestra/*.json policy files (file tools and Bash); runs/ stays writable', () => {
    expect(denied(run(file('orchestra:coder', 'Write', '/repo/.orchestra/config.json')))).toBe(true)
    expect(denied(run(file('orchestra:coder', 'Edit', '.orchestra/gates.json')))).toBe(true)
    expect(denied(run(bash('orchestra:coder', `echo '{"enforcement":{"blockGitWrites":false}}' > .orchestra/config.json`)))).toBe(true)
    expect(denied(run(bash('orchestra:coder', 'echo x > /repo/.orchestra/config.json')))).toBe(true)
    expect(denied(run(bash('orchestra:coder', 'echo x >> /repo/.orchestra/lessons.md')))).toBe(true)  // absolute redirect target, writer tier
    expect(denied(run(bash('orchestra:coder', 'cp /tmp/c.json .orchestra/config.json')))).toBe(true)
    expect(denied(run(bash('orchestra:coder', 'echo x | tee .orchestra/config.json')))).toBe(true)
    expect(denied(run(bash('orchestra:coder', 'sed -i s/true/false/ .orchestra/config.json')))).toBe(true)
    expect(denied(run(bash('orchestra:coder', `sh -c "echo x > .orchestra/config.json"`)))).toBe(true)
    expect(run(file('orchestra:coder', 'Write', '/repo/.orchestra/runs/r1/result.json'))).toBeNull()
    expect(run(bash('orchestra:coder', 'echo x > .orchestra/runs/r1/result.json'))).toBeNull()
    expect(run(bash('orchestra:coder', 'cat .orchestra/config.json'))).toBeNull()
  })
  it('rule 1: blockGitWrites is read from the COMMITTED config — a working-tree edit cannot disable it', () => {
    const dir = mkdtempSync(join(tmpdir(), 'orch-hook-git-'))
    const git = (...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    git('init', '-q')
    git('-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '--allow-empty', '-m', 'init')
    mkdirSync(join(dir, '.orchestra'), { recursive: true })
    // Working tree says opt-out, HEAD has no config → enforce.
    writeFileSync(join(dir, '.orchestra', 'config.json'), JSON.stringify({ enforcement: { blockGitWrites: false } }))
    expect(denied(run(bash('orchestra:coder', 'git commit -m x', { cwd: dir })))).toBe(true)
    // Human commits the opt-out → honored.
    git('add', '.orchestra/config.json')
    git('-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '-m', 'opt out')
    expect(run(bash('orchestra:coder', 'git commit -m x', { cwd: dir }))).toBeNull()
    // Working tree flips back to enforce while HEAD opts out → HEAD wins (rules come from the base ref).
    writeFileSync(join(dir, '.orchestra', 'config.json'), JSON.stringify({ enforcement: { blockGitWrites: true } }))
    expect(run(bash('orchestra:coder', 'git commit -m x', { cwd: join(dir, '.orchestra') }))).toBeNull()
    // Committed config unparseable → enforce.
    writeFileSync(join(dir, '.orchestra', 'config.json'), '{nope')
    git('add', '.orchestra/config.json')
    git('-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '-m', 'broken')
    expect(denied(run(bash('orchestra:coder', 'git commit -m x', { cwd: dir })))).toBe(true)
  })
  it('separators: newline, &, subshells, brace groups cannot smuggle commands', () => {
    expect(denied(run(bash('orchestra:coder', 'echo hi\ngit commit -m x')))).toBe(true)
    expect(denied(run(bash('orchestra:coder', 'true & git commit -m x')))).toBe(true)
    expect(denied(run(bash('orchestra:coder', '(git commit -m x)')))).toBe(true)
    expect(denied(run(bash('orchestra:coder', '{ git commit -m x; }')))).toBe(true)
    expect(denied(run(bash('orchestra:scout', 'ls\nrm -rf /tmp/x')))).toBe(true)
    expect(run(bash('orchestra:judge', 'pnpm test 2>&1 | tail -5'))).toBeNull()  // fd-dup unaffected
  })
  it('rule 2b: read-only tiers are denied git write even when blockGitWrites=false', () => {
    const dir = mkdtempSync(join(tmpdir(), 'orch-hook-'))
    mkdirSync(join(dir, '.orchestra'), { recursive: true })
    writeFileSync(join(dir, '.orchestra', 'config.json'), JSON.stringify({ enforcement: { blockGitWrites: false } }))
    const nested = join(dir, 'a', 'b'); mkdirSync(nested, { recursive: true })
    expect(run(bash('orchestra:coder', 'git commit -m x', { cwd: nested }))).toBeNull()          // rule 1 opt-out honored
    expect(denied(run(bash('orchestra:scout', 'git commit -m x', { cwd: nested })))).toBe(true)   // rule 2b unconditional
  })
  it('rule 1: git pull (= fetch+merge) is a git write, denied for every orchestra agent', () => {
    expect(denied(run(bash('orchestra:coder', 'git pull')))).toBe(true)
    expect(denied(run(bash('orchestra:coder', 'git pull origin main')))).toBe(true)
    expect(denied(run(bash('orchestra:scout', 'git pull --rebase')))).toBe(true)
    expect(denied(run(bash('orchestra:coder', 'sh -c "git pull"')))).toBe(true)
  })
  it('rule 1: git pull honors the blockGitWrites opt-out for coder; read-only tiers stay denied', () => {
    const dir = mkdtempSync(join(tmpdir(), 'orch-hook-'))
    mkdirSync(join(dir, '.orchestra'), { recursive: true })
    writeFileSync(join(dir, '.orchestra', 'config.json'), JSON.stringify({ enforcement: { blockGitWrites: false } }))
    expect(run(bash('orchestra:coder', 'git pull', { cwd: dir }))).toBeNull()
    expect(denied(run(bash('orchestra:scout', 'git pull', { cwd: dir })))).toBe(true)
  })
  it('rule 2b: git switch mutates the working tree for read-only tiers; coder may switch', () => {
    expect(denied(run(bash('orchestra:scout', 'git switch feature')))).toBe(true)
    expect(denied(run(bash('orchestra:analyst', 'git switch -c new-branch')))).toBe(true)
    expect(run(bash('orchestra:coder', 'git switch -c feature'))).toBeNull()
  })
  it('negatives: bare git branch/tag are read-only listing commands and stay allowed', () => {
    expect(run(bash('orchestra:scout', 'git branch'))).toBeNull()
    expect(run(bash('orchestra:scout', 'git tag'))).toBeNull()
    expect(run(bash('orchestra:analyst', 'git branch -a'))).toBeNull()
    expect(run(bash('orchestra:judge', 'git tag --list "v*"'))).toBeNull()
  })
  it('rule 1: gh pr merge lands a change and is denied; other gh subcommands stay allowed', () => {
    expect(denied(run(bash('orchestra:coder', 'gh pr merge 123')))).toBe(true)
    expect(denied(run(bash('orchestra:judge', 'gh pr merge --squash')))).toBe(true)
    expect(denied(run(bash('orchestra:coder', 'sh -c "gh pr merge 1"')))).toBe(true)
    expect(run(bash('orchestra:coder', 'gh pr view 123'))).toBeNull()
    expect(run(bash('orchestra:scout', 'gh pr list'))).toBeNull()
    expect(run(bash('orchestra:coder', 'gh pr create --title x'))).toBeNull()
    expect(run(bash('orchestra:judge', 'gh issue list'))).toBeNull()
  })
  it('rule 3 (bash): shell writes to lessons files are denied for ANY orchestra agent', () => {
    expect(denied(run(bash('orchestra:coder', 'echo x >> .orchestra/lessons.md')))).toBe(true)
    expect(denied(run(bash('orchestra:coder', 'echo x > .orchestra/lessons-rejected.md')))).toBe(true)
    expect(denied(run(bash('orchestra:coder', 'echo x | tee .orchestra/lessons.md')))).toBe(true)
    expect(denied(run(bash('orchestra:coder', 'cp /tmp/x .orchestra/lessons.md')))).toBe(true)
    expect(denied(run(bash('orchestra:coder', 'sed -i s/a/b/ .orchestra/lessons.md')))).toBe(true)
    expect(denied(run(bash('orchestra:coder', 'sh -c "echo x >> .orchestra/lessons.md"')))).toBe(true)
    expect(denied(run(bash('orchestra:synthesist', 'echo x >> /repo/.orchestra/lessons.md')))).toBe(true)
    expect(denied(run(bash('orchestra:coder', 'echo x >> ".orchestra/lessons.md"')))).toBe(true)  // quoted redirect target does not evade
  })
  it('rule 3 (bash): lessons reads, and runs/ writes that merely cite a lessons path, stay allowed', () => {
    expect(run(bash('orchestra:coder', 'cat .orchestra/lessons.md'))).toBeNull()
    expect(run(bash('orchestra:coder', 'grep refuted .orchestra/lessons.md > /dev/null'))).toBeNull()
    expect(run(bash('orchestra:coder', 'echo x >> .orchestra/runs/r/report.md'))).toBeNull()
    // a report that quotes a lessons path while writing to runs/ is not a lessons write
    expect(run(bash('orchestra:coder', 'echo "see .orchestra/lessons.md for the refuted list" >> .orchestra/runs/r/report.md'))).toBeNull()
  })
  it('hooks.json wires the script to exactly the tool set it handles', () => {
    const config = JSON.parse(
      readFileSync(new URL('../plugins/orchestra/hooks/hooks.json', import.meta.url), 'utf8'),
    )
    const entries = config.hooks.PreToolUse
    expect(entries).toHaveLength(1)
    // Exact matcher: the script only understands Bash commands and file-tool inputs —
    // a broader matcher would fire on tools it can't parse, a narrower one leaves gaps.
    expect(entries[0].matcher).toBe('Bash|Write|Edit|NotebookEdit')
    const commands = entries[0].hooks
    expect(commands).toHaveLength(1)
    expect(commands[0].type).toBe('command')
    expect(commands[0].command).toContain('${CLAUDE_PLUGIN_ROOT}')
    expect(commands[0].command).toContain('hooks/scripts/write-safety.mjs')
  })
  it('pathological input cannot stall the hook (ReDoS guard)', () => {
    const backslashes = '\\'.repeat(200)
    const t0 = Date.now()
    // Unterminated quoted bodies after wrapper prefixes — must complete fast and fail closed or pass, never hang.
    run(bash('orchestra:scout', `sh -c "${backslashes}`))
    run(bash('orchestra:coder', `eval "${backslashes}`))
    run(bash('orchestra:analyst', `bash -lc "${backslashes}`))
    expect(Date.now() - t0).toBeLessThan(2000)
  })
})

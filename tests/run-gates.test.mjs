import { describe, it, expect } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const SCRIPT = new URL('../plugins/orchestra/scripts/run-gates.mjs', import.meta.url).pathname

const run = (args, cwd) => {
  try {
    const stdout = execFileSync('node', [SCRIPT, ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    return { code: 0, out: JSON.parse(stdout) }
  } catch (e) {
    return { code: e.status, out: JSON.parse(e.stdout) }
  }
}

describe('run-gates script (exit-code evidence for the judge)', () => {
  it('all gates exit 0 → exit 0, exit codes and output tails reported', () => {
    const { code, out } = run(['echo first', 'node -e "console.log(42)"'])
    expect(code).toBe(0)
    expect(out.gates).toEqual([
      { command: 'echo first', exitCode: 0, tail: 'first' },
      { command: 'node -e "console.log(42)"', exitCode: 0, tail: '42' },
    ])
  })
  it('a failing gate → exit 1 with its real exit code; later gates still run', () => {
    const { code, out } = run(['node -e "process.exit(3)"', 'echo after'])
    expect(code).toBe(1)
    expect(out.gates.map((g) => g.exitCode)).toEqual([3, 0])
  })
  it('a command that does not exist is a non-zero exit, never a pass', () => {
    const { code, out } = run(['definitely-not-a-real-command-xyz'])
    expect(code).toBe(1)
    expect(out.gates[0].exitCode).not.toBe(0)
  })
  it('a gate killed by timeout has exitCode null (could not run ≠ pass)', () => {
    const { code, out } = run(['--timeout', '0.3', 'node -e "setTimeout(() => {}, 10000)"'])
    expect(code).toBe(1)
    expect(out.gates[0].exitCode).toBeNull()
    expect(out.gates[0].tail).toMatch(/run-gates/)
  })
  it('zero gates is inconclusive: exit 2 with an explicit error, not a green', () => {
    const { code, out } = run([])
    expect(code).toBe(2)
    expect(out.gates).toEqual([])
    expect(out.error).toMatch(/inconclusive, not a pass/)
  })
  it('reads gates from a JSON file and keeps only the last 20 lines of output', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gates-'))
    const f = join(dir, 'gates.json')
    writeFileSync(f, JSON.stringify({ gates: ['node -e "for (let i = 1; i <= 50; i++) console.log(i)"'] }))
    const { code, out } = run(['--file', f])
    expect(code).toBe(0)
    const lines = out.gates[0].tail.split('\n')
    expect(lines).toHaveLength(20)
    expect(lines[0]).toBe('31')
    expect(lines[19]).toBe('50')
  })
  it('an unusable gates file is exit 2, not a crash or a pass', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gates-'))
    const f = join(dir, 'gates.json')
    writeFileSync(f, '{"gates": [1, 2]}')
    const { code, out } = run(['--file', f])
    expect(code).toBe(2)
    expect(out.error).toMatch(/bad arguments/)
  })
})

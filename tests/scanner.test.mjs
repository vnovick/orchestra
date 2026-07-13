import { describe, it, expect } from 'vitest'
import { execFileSync } from 'node:child_process'
import { readFile, writeFile, mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const SCRIPT = new URL('../plugins/orchestra/scripts/placeholder-scan.mjs', import.meta.url).pathname
const ENGINE = new URL('../plugins/orchestra/workflows/conductor.js', import.meta.url).pathname

const run = (args, cwd) => {
  try {
    const stdout = execFileSync('node', [SCRIPT, ...args], { cwd, encoding: 'utf8' })
    return { code: 0, out: JSON.parse(stdout) }
  } catch (e) {
    return { code: e.status, out: JSON.parse(e.stdout) }
  }
}

describe('placeholder-scan script', () => {
  it('finds markers in explicit files and exits 1', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'scan-'))
    await writeFile(join(dir, 'a.js'), 'function f() {\n  // TODO: implement\n}\n')
    await writeFile(join(dir, 'b.test.js'), 'it.skip("flaky", () => {})\n')
    const { code, out } = run([join(dir, 'a.js'), join(dir, 'b.test.js')], dir)
    expect(code).toBe(1)
    expect(out.findings).toHaveLength(2)
    expect(out.findings[0]).toMatchObject({ file: expect.stringContaining('a.js'), pattern: 'todo-marker', line: 2 })
    expect(out.findings[1].pattern).toBe('skipped-test')
  })
  it('clean files exit 0 with empty findings', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'scan-'))
    await writeFile(join(dir, 'ok.js'), 'export const x = 1\n')
    const { code, out } = run([join(dir, 'ok.js')], dir)
    expect(code).toBe(0)
    expect(out.findings).toEqual([])
  })
  it('missing files are reported, not crashed on', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'scan-'))
    const { code, out } = run([join(dir, 'ghost.js')], dir)
    expect(code).toBe(0)
    expect(out.findings).toEqual([])
    expect(out.skipped).toHaveLength(1)
  })
  it('no-args mode in a non-git directory exits 2 with an explicit error (scanned-nothing is not clean)', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'scan-'))
    const { code, out } = run([], dir)
    expect(code).toBe(2)
    expect(out.error).toMatch(/no targets/)
    expect(out.findings).toBeUndefined()
  })
})

describe('pattern sync guard', () => {
  it('engine and script carry byte-identical PLACEHOLDER_PATTERNS blocks', async () => {
    const block = (src) => {
      const m = src.match(/\/\/ PLACEHOLDER_PATTERNS_SYNC_START\n([\s\S]*?)\/\/ PLACEHOLDER_PATTERNS_SYNC_END/)
      if (!m) throw new Error('sync markers missing')
      return m[1]
    }
    const engine = block(await readFile(ENGINE, 'utf8'))
    const script = block(await readFile(SCRIPT, 'utf8'))
    expect(script).toBe(engine)
  })
})

describe('sync-block self-match exclusion', () => {
  it('ignores pattern-definition lines between the sync markers, but still catches a real marker outside the block', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'scan-'))
    const fixture = [
      '// PLACEHOLDER_PATTERNS_SYNC_START',
      "const PLACEHOLDER_PATTERNS = [",
      "  ['todo-marker', /\\b(?:TODO|FIXME|XXX|HACK)\\b/],",
      "  ['not-implemented', /not[ _-]?implemented/i],",
      ']',
      '// PLACEHOLDER_PATTERNS_SYNC_END',
      '// TODO: this one is real and outside the block',
      '',
    ].join('\n')
    await writeFile(join(dir, 'fixture.js'), fixture)
    const { code, out } = run([join(dir, 'fixture.js')], dir)
    expect(code).toBe(1)
    expect(out.findings).toHaveLength(1)
    expect(out.findings[0]).toMatchObject({ pattern: 'todo-marker', line: 7 })
  })

  it('scanning the repo\'s own conductor.js (which carries the pattern-def block) yields zero findings', async () => {
    const { code, out } = run([ENGINE], process.cwd())
    expect(code).toBe(0)
    expect(out.findings).toEqual([])
  })
})

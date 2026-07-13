import { describe, it, expect } from 'vitest'
import { execFileSync } from 'node:child_process'
import { readFile, writeFile, copyFile, mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const SCRIPT = new URL('../plugins/orchestra/scripts/generate-soul.mjs', import.meta.url).pathname
const SOUL = new URL('../plugins/orchestra/SOUL.md', import.meta.url)

describe('SOUL.md', () => {
  it('names every tier persona and states the thesis', async () => {
    const soul = await readFile(SOUL, 'utf8')
    for (const name of ['Recon', 'Trace', 'Forge', 'Atlas', 'Crucible', 'Ledger']) {
      expect(soul).toContain(name)
    }
    expect(soul).toMatch(/sheet music/)
  })
  it('is byte-identical to the generator output (drift guard)', async () => {
    const generated = execFileSync('node', [SCRIPT, '--check'], { encoding: 'utf8' })
    const committed = await readFile(SOUL, 'utf8')
    expect(generated).toBe(committed)
  })
  it('throws a clear named error on a malformed agent instead of rendering undefined', async () => {
    const TIERS = ['scout', 'analyst', 'coder', 'planner', 'judge', 'synthesist']
    const realAgents = new URL('../plugins/orchestra/agents/', import.meta.url).pathname
    const attempt = (dir) => {
      try { execFileSync('node', [SCRIPT, '--check', dir], { encoding: 'utf8' }); return null } catch (e) { return e }
    }
    // Case 1: no frontmatter at all — must name the file, not crash on m[1].
    const dir1 = await mkdtemp(join(tmpdir(), 'soul-'))
    for (const t of TIERS) await copyFile(join(realAgents, `${t}.md`), join(dir1, `${t}.md`))
    await writeFile(join(dir1, 'scout.md'), 'just a body, no frontmatter\n')
    const err1 = attempt(dir1)
    expect(err1).not.toBeNull()
    expect(String(err1.stderr)).toMatch(/no frontmatter/)
    expect(String(err1.stderr)).toMatch(/scout\.md/)
    // Case 2: frontmatter present but persona fields missing — no literal "undefined" in SOUL.md.
    const dir2 = await mkdtemp(join(tmpdir(), 'soul-'))
    for (const t of TIERS) await copyFile(join(realAgents, `${t}.md`), join(dir2, `${t}.md`))
    await writeFile(join(dir2, 'judge.md'), '---\nmodel: claude-opus-4-8\neffort: high\n---\nbody\n')
    const err2 = attempt(dir2)
    expect(err2).not.toBeNull()
    expect(String(err2.stderr)).toMatch(/persona_name/)
    expect(String(err2.stderr)).toMatch(/judge\.md/)
  })
})

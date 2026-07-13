import { describe, it, expect } from 'vitest'
import { readFile } from 'node:fs/promises'

const read = (p) => readFile(new URL(`../${p}`, import.meta.url), 'utf8')

// Agent and skill bodies are hand-copied byte-identically across
// harness-specific frontmatters (plugin ↔ opencode ↔ cursor). This guards
// against silent drift the same way tests/soul.test.mjs guards SOUL.md —
// convention-only sync has already failed once (judge triad drift).
const body = (src) => {
  const lines = src.split('\n')
  if (lines[0] !== '---') throw new Error('frontmatter missing opening ---')
  const closeIdx = lines.slice(1).findIndex((l) => l === '---')
  if (closeIdx === -1) throw new Error('frontmatter missing closing ---')
  return lines.slice(1 + closeIdx + 1).join('\n')
}

const AGENTS = ['scout', 'analyst', 'coder', 'planner', 'judge', 'synthesist']

describe('adapter body sync', () => {
  for (const name of AGENTS) {
    it(`${name}: plugin, opencode, and cursor agent bodies are byte-identical`, async () => {
      const claude = body(await read(`plugins/orchestra/agents/${name}.md`))
      const opencode = body(await read(`plugins/orchestra/adapters/opencode/agent/${name}.md`))
      const cursor = body(await read(`plugins/orchestra/adapters/cursor/agents/${name}.md`))
      expect(opencode).toBe(claude)
      expect(cursor).toBe(claude)
    })
  }

  it('verify-before-done: plugin and cursor skill bodies are byte-identical', async () => {
    const claude = body(await read('plugins/orchestra/skills/verify-before-done/SKILL.md'))
    const cursor = body(await read('plugins/orchestra/adapters/cursor/skills/verify-before-done/SKILL.md'))
    expect(cursor).toBe(claude)
  })
})

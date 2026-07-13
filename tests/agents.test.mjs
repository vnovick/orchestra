import { describe, it, expect } from 'vitest'
import { readFile } from 'node:fs/promises'

const TIERS = {
  scout:      { model: 'haiku',  effort: 'low',    writes: false, persona: 'Recon' },
  analyst:    { model: 'sonnet', effort: 'medium', writes: false, persona: 'Trace' },
  coder:      { model: 'sonnet', effort: 'medium', writes: true,  persona: 'Forge' },
  planner:    { model: 'opus',   effort: 'high',   writes: false, persona: 'Atlas' },
  judge:      { model: 'opus',   effort: 'high',   writes: false, persona: 'Crucible' },
  synthesist: { model: 'opus',   effort: 'high',   writes: false, persona: 'Ledger' },
}

function frontmatter(src) {
  const m = src.match(/^---\n([\s\S]*?)\n---\n/)
  if (!m) throw new Error('no frontmatter')
  const out = {}
  for (const line of m[1].split('\n')) {
    const i = line.indexOf(':')
    if (i > 0) out[line.slice(0, i).trim()] = line.slice(i + 1).trim()
  }
  return { fm: out, body: src.slice(m[0].length) }
}

describe.each(Object.entries(TIERS))('agent %s', (name, tier) => {
  it('pins the right model/effort and tool surface', async () => {
    const src = await readFile(new URL(`../plugins/orchestra/agents/${name}.md`, import.meta.url), 'utf8')
    const { fm, body } = frontmatter(src)
    expect(fm.name).toBe(name)
    expect(fm.model).toBe(tier.model)
    expect(fm.effort).toBe(tier.effort)
    expect(fm.description.length).toBeGreaterThan(40)
    if (tier.writes) {
      expect(fm.tools ?? '').toBe('')                       // coder inherits all tools
    } else {
      expect(fm.tools).toMatch(/^Read, Grep, Glob, Bash$/)  // read-only surface
    }
    expect(body).toMatch(/source of truth/i)                // F1 clause present in every agent
    expect(fm.persona_name).toBe(tier.persona)
    expect((fm.persona_traits ?? '').length).toBeGreaterThan(0)
    expect((fm.persona_voice ?? '').length).toBeGreaterThan(0)
  })
})

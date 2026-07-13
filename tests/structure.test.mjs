import { describe, it, expect } from 'vitest'
import { readFile, access } from 'node:fs/promises'

const read = (p) => readFile(new URL(`../${p}`, import.meta.url), 'utf8')
const exists = (p) => access(new URL(`../${p}`, import.meta.url)).then(() => true, () => false)

describe('repo structure', () => {
  it('marketplace manifest points at the plugin dir', async () => {
    const m = JSON.parse(await read('.claude-plugin/marketplace.json'))
    expect(m.name).toBe('orchestra')
    expect(m.plugins[0].source).toBe('./plugins/orchestra')
  })
  it('plugin manifest is valid', async () => {
    const p = JSON.parse(await read('plugins/orchestra/.claude-plugin/plugin.json'))
    expect(p.name).toBe('orchestra')
    expect(p.version).toMatch(/^\d+\.\d+\.\d+$/)
  })
  it('component directories exist', async () => {
    for (const d of ['plugins/orchestra/skills', 'plugins/orchestra/commands',
                     'plugins/orchestra/agents', 'plugins/orchestra/workflows']) {
      expect(await exists(d), d).toBe(true)
    }
  })
})

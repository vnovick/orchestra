import { describe, it, expect } from 'vitest'
import { readFile, access } from 'node:fs/promises'

const read = (p) => readFile(new URL(`../${p}`, import.meta.url), 'utf8')
const exists = (p) => access(new URL(`../${p}`, import.meta.url)).then(() => true, () => false)

describe('adapters', () => {
  it('codex adapter ships plugin packaging plus a no-plugin fallback', async () => {
    const readme = await read('plugins/orchestra/adapters/codex/README.md')
    expect(readme).toMatch(/plugin/i)
    expect(readme).toMatch(/fallback/i)
    expect(readme).toMatch(/never commit|human lands/i)
    const scout = await read('plugins/orchestra/adapters/codex/agents/scout.toml')
    expect(scout.length).toBeGreaterThan(0)
    const rules = await read('plugins/orchestra/adapters/codex/rules/orchestra.rules')
    expect(rules).toMatch(/forbidden/)
    expect(rules).toMatch(/"git", "commit"/)
    expect(rules).toMatch(/"git", "pull"/)
  })

  it('cursor adapter ships a valid plugin manifest and the repo doubles as a Cursor marketplace', async () => {
    const manifest = JSON.parse(await read('plugins/orchestra/adapters/cursor/.cursor-plugin/plugin.json'))
    expect(typeof manifest.name).toBe('string')
    expect(manifest.name.length).toBeGreaterThan(0)
    const marketplace = JSON.parse(await read('.cursor-plugin/marketplace.json'))
    // Exact entry name: docs tell users to install this entry, so a rename here must fail loudly.
    expect(marketplace.plugins.map((p) => p.name)).toContain('orchestra-cursor')
    expect(marketplace.plugins.find((p) => p.name === 'orchestra-cursor').source)
      .toBe('./plugins/orchestra/adapters/cursor')
    const readme = await read('plugins/orchestra/adapters/cursor/README.md')
    expect(readme).toMatch(/ceiling|no deterministic engines/i)
    const snippet = JSON.parse(await read('plugins/orchestra/adapters/cursor/hooks-snippet/hooks.json'))
    expect(JSON.stringify(snippet)).toMatch(/beforeShellExecution/)
    expect(JSON.stringify(snippet)).toMatch(/git pull/)
  })

  it('pi adapter is a single-file extension registering conduct with the write-safety contract, including a run-scoped tool_call guard', async () => {
    const src = await read('plugins/orchestra/adapters/pi/orchestra.ts')
    expect(src).toMatch(/registerCommand/)
    expect(src).toMatch(/conduct/)
    expect(src).toMatch(/never commit/i)
    expect(src).toMatch(/tool_call/)
    expect(src).toMatch(/block: true/)
    expect(src).toMatch(/conductActive/)
    expect(src).toMatch(/"pull"/)          // git pull is a git write
    expect(src).toMatch(/isGhPrMerge/)     // gh pr merge lands a change

    const readme = await read('plugins/orchestra/adapters/pi/README.md')
    expect(readme).toMatch(/git:|\.pi\/extensions\//)
    expect(readme).toMatch(/run-scoped/i)
  })

  it('pi package manifest exposes only the two harness-agnostic doctrine skills', async () => {
    const pkg = JSON.parse(await read('package.json'))
    expect(Array.isArray(pkg.pi.skills)).toBe(true)
    expect(pkg.pi.skills.some((p) => /routing-doctrine/.test(p))).toBe(true)
    expect(pkg.pi.skills.some((p) => /verify-before-done/.test(p))).toBe(true)
    expect(pkg.pi.skills.some((p) => /skills\/conduct|skills\/analyze/.test(p))).toBe(false)
  })

  it('antigravity adapter exists and states its native-vs-doctrine status honestly', async () => {
    const readme = await read('plugins/orchestra/adapters/antigravity/README.md')
    expect(readme).toMatch(/native|doctrine-only/i)
    expect(readme).toMatch(/ceiling/i)
    expect(readme).toMatch(/never commit|human lands/i)
    const marker = JSON.parse(await read('plugins/orchestra/adapters/antigravity/plugin.json'))
    expect(typeof marker.name).toBe('string')
    const skill = await read('plugins/orchestra/adapters/antigravity/skills/conduct/SKILL.md')
    expect(skill).toMatch(/never commit/i)
    expect(readme).toMatch(/command\(git commit\)/)
    expect(readme).toMatch(/command\(git pull\)/)
  })

  it('every file the adapter READMEs and docs/install.md claim to ship actually exists', async () => {
    const claimed = [
      // codex
      'plugins/orchestra/adapters/codex/.codex-plugin/plugin.json',
      'plugins/orchestra/adapters/codex/skills/conduct/SKILL.md',
      // cursor
      'plugins/orchestra/adapters/cursor/.cursor-plugin/plugin.json',
      ...['conduct', 'routing-doctrine', 'verify-before-done', 'analyze']
        .map((s) => `plugins/orchestra/adapters/cursor/skills/${s}/SKILL.md`),
      ...['scout', 'analyst', 'coder', 'planner', 'judge', 'synthesist']
        .map((a) => `plugins/orchestra/adapters/cursor/agents/${a}.md`),
      'plugins/orchestra/adapters/cursor/commands/conduct.md',
      // antigravity
      'plugins/orchestra/adapters/antigravity/rules/orchestra-doctrine.md',
      'plugins/orchestra/adapters/antigravity/AGENTS.md',
      // pi
      'plugins/orchestra/adapters/pi/orchestra.ts',
      // opencode
      'plugins/orchestra/adapters/opencode/agent',
      'plugins/orchestra/adapters/opencode/command',
    ]
    const missing = []
    for (const p of claimed) if (!(await exists(p))) missing.push(p)
    expect(missing).toEqual([])
  })
})

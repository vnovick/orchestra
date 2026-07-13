import { describe, it, expect } from 'vitest'
import { readFile } from 'node:fs/promises'

const readJson = async (p) => JSON.parse(await readFile(new URL(`../${p}`, import.meta.url), 'utf8'))

// The plugin version is declared in four places (Claude Code plugin manifest, Codex and
// Cursor adapter manifests, and the Cursor marketplace metadata). They have drifted once
// before — this guard makes any future drift a hard test failure.
describe('version consistency', () => {
  it('all four version declarations carry the identical semver', async () => {
    const canonical = (await readJson('plugins/orchestra/.claude-plugin/plugin.json')).version
    expect(canonical).toMatch(/^\d+\.\d+\.\d+$/)

    const versions = {
      'plugins/orchestra/.claude-plugin/plugin.json': canonical,
      'plugins/orchestra/adapters/codex/.codex-plugin/plugin.json':
        (await readJson('plugins/orchestra/adapters/codex/.codex-plugin/plugin.json')).version,
      'plugins/orchestra/adapters/cursor/.cursor-plugin/plugin.json':
        (await readJson('plugins/orchestra/adapters/cursor/.cursor-plugin/plugin.json')).version,
      '.cursor-plugin/marketplace.json (metadata.version)':
        (await readJson('.cursor-plugin/marketplace.json')).metadata.version,
    }
    for (const [file, version] of Object.entries(versions)) {
      expect(version, `${file} disagrees with the canonical plugin version`).toBe(canonical)
    }
  })
})

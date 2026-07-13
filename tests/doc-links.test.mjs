import { describe, it, expect } from 'vitest'
import { readFile, access } from 'node:fs/promises'

// Dead-link/path guard: every repo-relative path a top-level doc quotes must exist on disk.
// Pragmatic by design — it only considers clearly path-shaped spans, so prose backticks
// (`git commit`, `--no-workflows`, `<project>/...`, globs, home paths) never false-positive.
// This is the mechanical version of the review that caught the Cursor entry-name drift.

const DOCS = [
  'README.md',
  'docs/install.md',
  'docs/fable-comparison.md',
  'docs/smoke-test.md',
  'CONTRIBUTING.md',
  'CHANGELOG.md',
  'plugins/orchestra/adapters/codex/README.md',
  'plugins/orchestra/adapters/cursor/README.md',
  'plugins/orchestra/adapters/pi/README.md',
  'plugins/orchestra/adapters/antigravity/README.md',
  'plugins/orchestra/adapters/opencode/README.md',
]

// First path segment that marks a span as repo-relative even without a known extension.
const TOP_DIRS = new Set(['plugins', 'docs', 'tests', 'scripts', 'examples', 'adapters', '.cursor-plugin', '.claude-plugin', '.github'])
const PATHY_EXT = /\.(md|js|mjs|json|toml|ts|rules|yml)$/
// Paths that live in a consumer repo or the user's home dir, not in this repo.
const RUNTIME_PREFIX = /^(\.orchestra|\.claude|\.cursor|\.codex|\.opencode|\.pi|\.gemini|\.config)\//
// First segment of an illustrative example path (a hypothetical consumer plugin/repo),
// not a path this repo ships. Skipped so example snippets don't read as dead links.
const PLACEHOLDER_TOP = new Set(['my-plugin'])

const exists = (p) => access(new URL(`../${p}`, import.meta.url)).then(() => true, () => false)

// Docs sometimes quote paths relative to the plugin payload or an adapter dir
// (e.g. `hooks/scripts/write-safety.mjs`, `skills/conduct/SKILL.md`) — accept those roots too.
const ROOTS = [
  '',
  'plugins/orchestra/',
  ...['codex', 'cursor', 'opencode', 'antigravity', 'pi'].map((a) => `plugins/orchestra/adapters/${a}/`),
]
const resolvable = async (p) => {
  for (const root of ROOTS) if (await exists(root + p)) return true
  return false
}

const candidatesIn = (text) => {
  const found = new Set()
  // Backtick-quoted spans.
  for (const [, span] of text.matchAll(/`([^`\n]+)`/g)) {
    if (!span.includes('/')) continue
    if (/[\s<>*$(|:{}]/.test(span)) continue         // prose, placeholders, globs (incl. {a,b} braces), colons/URLs
    if (span.startsWith('/') || span.startsWith('~') || span.startsWith('#')) continue
    if (RUNTIME_PREFIX.test(span)) continue
    const path = span.replace(/^\.\//, '')
    const top = path.split('/')[0]
    if (PLACEHOLDER_TOP.has(top)) continue
    if (!TOP_DIRS.has(top) && !PATHY_EXT.test(path.replace(/\/$/, ''))) continue
    found.add(path)
  }
  // Markdown links to relative files: [text](path), skipping URLs and #anchors.
  for (const [, target] of text.matchAll(/\]\(([^)\s]+)\)/g)) {
    if (/^(https?:|mailto:|#)/.test(target)) continue
    const path = target.replace(/^\.\//, '').replace(/#.*$/, '')
    if (PLACEHOLDER_TOP.has(path.split('/')[0])) continue
    found.add(path)
  }
  return [...found]
}

describe('doc links', () => {
  for (const doc of DOCS) {
    it(`${doc}: every quoted repo path and relative link resolves`, async () => {
      const text = await readFile(new URL(`../${doc}`, import.meta.url), 'utf8')
      const dead = []
      for (const p of candidatesIn(text)) if (!(await resolvable(p))) dead.push(p)
      expect(dead, `dead path references in ${doc}`).toEqual([])
    })
  }

  it('extraction is not silently matching nothing', async () => {
    // If the heuristic ever regresses to zero matches, the per-doc tests above would go
    // vacuously green — pin a floor on total extracted candidates across the scanned docs.
    let total = 0
    for (const doc of DOCS) {
      const text = await readFile(new URL(`../${doc}`, import.meta.url), 'utf8')
      total += candidatesIn(text).length
    }
    expect(total).toBeGreaterThan(15)
  })
})

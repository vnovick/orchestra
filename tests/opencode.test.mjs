import { describe, it, expect } from 'vitest'
import { readFile } from 'node:fs/promises'

const read = (p) => readFile(new URL(`../${p}`, import.meta.url), 'utf8')
const MODELS = {
  scout: 'anthropic/claude-haiku-4-5', analyst: 'anthropic/claude-sonnet-5',
  coder: 'anthropic/claude-sonnet-5', planner: 'anthropic/claude-opus-4-8',
  judge: 'anthropic/claude-opus-4-8', synthesist: 'anthropic/claude-opus-4-8',
}

describe('opencode adapter', () => {
  it('ships all six agents with mode subagent and pinned models', async () => {
    for (const [name, model] of Object.entries(MODELS)) {
      const src = await read(`plugins/orchestra/adapters/opencode/agent/${name}.md`)
      expect(src).toMatch(/mode: subagent/)
      expect(src).toContain(`model: ${model}`)
      expect(src).toMatch(/source of truth/i)
    }
  })
  it('read-only agents deny edits and deny git writes, gate everything else behind approval; coder allows bash but still denies git writes', async () => {
    const judge = await read('plugins/orchestra/adapters/opencode/agent/judge.md')
    expect(judge).toMatch(/permission:/)
    expect(judge).toMatch(/edit: deny/)
    expect(judge).toMatch(/"git commit\*": deny/)
    expect(judge).toMatch(/"git push\*": deny/)
    expect(judge).toMatch(/"git merge\*": deny/)
    expect(judge).toMatch(/"\*": ask/)
    const coder = await read('plugins/orchestra/adapters/opencode/agent/coder.md')
    expect(coder).toMatch(/"\*": allow/)
    expect(coder).toMatch(/"git push\*": deny/)
    expect(coder).not.toMatch(/edit: deny/)
  })
  it('every agent denies git pull (fetch+merge is a git write)', async () => {
    for (const name of Object.keys(MODELS)) {
      const src = await read(`plugins/orchestra/adapters/opencode/agent/${name}.md`)
      expect(src).toMatch(/"git pull\*": deny/)
    }
  })
  it('conduct command exists and forbids committing', async () => {
    const src = await read('plugins/orchestra/adapters/opencode/command/conduct.md')
    expect(src).toMatch(/never commit/i)
  })
})

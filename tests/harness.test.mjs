import { describe, it, expect } from 'vitest'
import { writeFile, mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runWorkflow, extractMeta } from './harness.mjs'

const FIXTURE = `export const meta = {
  name: 'fixture',
  description: 'test fixture',
  phases: [{ title: 'Only' }],
}
phase('Only')
const a = await agent('first', { label: 'one' })
const both = await parallel([() => agent('p1', {}), () => agent('boom', {})])
const piped = await pipeline([1, 2], (n) => n + 1)
log('done')
return { a, both, piped, hadBudget: budget.remaining() }
`

describe('harness', () => {
  it('extracts the meta block', () => {
    const { metaText } = extractMeta(FIXTURE)
    expect(metaText).toContain("name: 'fixture'")
  })
  it('runs a script body with stubbed globals; errors in parallel become null', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'orch-'))
    const p = join(dir, 'fixture.js')
    await writeFile(p, FIXTURE)
    const { result, calls } = await runWorkflow(p, {
      agentStub: (prompt) => {
        if (prompt === 'boom') throw new Error('agent exploded')
        return `ok:${prompt}`
      },
    })
    expect(result.a).toBe('ok:first')
    expect(result.both).toEqual(['ok:p1', null])
    expect(result.piped).toEqual([2, 3])
    expect(result.hadBudget).toBe(Infinity)
    expect(calls.map((c) => c.prompt)).toEqual(['first', 'p1', 'boom'])
  })
})

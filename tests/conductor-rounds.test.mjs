import { describe, it, expect } from 'vitest'
import { runWorkflow } from './harness.mjs'

const ENGINE = new URL('../plugins/orchestra/workflows/conductor.js', import.meta.url).pathname
const sub = (id, extra = {}) => ({ id, class: 'analysis', prompt: `do ${id}`, dependsOn: [], writeIntent: false, verify: false, ...extra })

const stub = (plan, gapRounds) => (prompt, opts) => {
  const l = opts.label ?? ''
  if (l === 'triage') return { subtasks: plan }
  if (l === 'gap-check') return { subtasks: gapRounds.shift() ?? [] }
  if (l === 'synthesize') return 'REPORT'
  if (l.startsWith('judge:') || l.startsWith('refute:')) return { refuted: false, reason: 'ok' }
  return `out:${l}`
}

describe('conductor: gap loop + coverage flags', () => {
  it('gap loop adds a round, then terminates dry with exhaustive=true', async () => {
    const { result } = await runWorkflow(ENGINE, {
      args: { task: 't', runId: 'r', maxRounds: 5 },
      agentStub: stub([sub('a')], [[sub('g1')], []]),
    })
    expect(result.results.g1.status).toBe('unverified')
    expect(result.results.g1.waived).toBe(true)
    expect(result.coverage).toEqual({ rounds: 3, exhaustive: true })
  })
  it('round cap stops the loop with exhaustive=false', async () => {
    const { result } = await runWorkflow(ENGINE, {
      args: { task: 't', runId: 'r', maxRounds: 1 },
      agentStub: stub([sub('a')], [[sub('never')]]),
    })
    expect(result.coverage.exhaustive).toBe(false)
    expect(result.results.never).toBeUndefined()
  })
  it('dead gap-check leaves exhaustive=false (fail-closed: coverage unknown)', async () => {
    const { result } = await runWorkflow(ENGINE, {
      args: { task: 't', runId: 'r', maxRounds: 5 },
      agentStub: (p, o) => (o.label === 'gap-check' ? null : stub([sub('a')], [])(p, o)),
    })
    expect(result.coverage.exhaustive).toBe(false)
  })
  it('malformed gap-check payload (missing subtasks array) is treated as a dead gap-check (fail-closed)', async () => {
    const { result } = await runWorkflow(ENGINE, {
      args: { task: 't', runId: 'r', maxRounds: 5 },
      agentStub: (p, o) => (o.label === 'gap-check' ? { bogus: 1 } : stub([sub('a')], [])(p, o)),
    })
    expect(result.coverage.exhaustive).toBe(false)
    expect(result.results.a).toBeDefined()
    expect(result.report).toBe('REPORT')
  })
  it('budget floor blocks pending subtasks instead of dispatching them', async () => {
    let remaining = 200_000
    const { result } = await runWorkflow(ENGINE, {
      args: { task: 't', runId: 'r' },
      budget: { total: 500_000, spent: () => 500_000 - remaining, remaining: () => remaining },
      agentStub: (p, o) => {
        if (o.label === 'triage') return { subtasks: [sub('a'), sub('b', { dependsOn: ['a'] })] }
        if (o.label === 'analysis:a') { remaining = 10_000; return 'out:a' }  // burn budget mid-run
        if (o.label === 'synthesize') return 'REPORT'
        return `out:${o.label}`
      },
    })
    expect(result.results.b.status).toBe('blocked')
    expect(result.results.b.reason).toMatch(/budget/)
  })
  it('a waived dependency stays usable — its dependent still gets dispatched', async () => {
    const plan = [sub('a'), sub('b', { dependsOn: ['a'] })]
    const { result, calls } = await runWorkflow(ENGINE, {
      args: { task: 't', runId: 'r' },
      agentStub: stub(plan, []),
    })
    expect(result.results.a.status).toBe('unverified')
    expect(result.results.a.waived).toBe(true)
    expect(result.results.b.status).toBe('unverified')
    expect(result.results.b.waived).toBe(true)
    expect(calls.some((c) => c.opts.label === 'analysis:b')).toBe(true)
  })
  it('dead synthesist yields the fail-safe report string, never a fabricated one', async () => {
    const { result } = await runWorkflow(ENGINE, {
      args: { task: 't', runId: 'r' },
      agentStub: (p, o) => (o.label === 'synthesize' ? null : stub([sub('a')], [])(p, o)),
    })
    expect(result.report).toMatch(/SYNTHESIS FAILED/)
  })
})

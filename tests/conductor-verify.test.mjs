import { describe, it, expect } from 'vitest'
import { runWorkflow } from './harness.mjs'

const ENGINE = new URL('../plugins/orchestra/workflows/conductor.js', import.meta.url).pathname
const impl = (id) => ({ id, class: 'implementation', prompt: `do ${id}`, dependsOn: [], writeIntent: true, verify: true })

const stub = (coderOutput, judgeVerdict) => (prompt, opts) => {
  const l = opts.label ?? ''
  if (l === 'triage') return { subtasks: [impl('i1')] }
  if (l === 'gap-check') return { subtasks: [] }
  if (l === 'implementation:i1') return coderOutput
  if (l === 'judge:i1') return judgeVerdict
  if (l === 'synthesize') return 'REPORT'
  return `out:${l}`
}

describe('conductor: placeholder pre-judge gate', () => {
  it('a coder report containing stub markers is refuted with zero judge calls', async () => {
    const { result, calls } = await runWorkflow(ENGINE, {
      args: { task: 't', write: true, runId: 'r' },
      agentStub: stub('did the thing. TODO: wire up the handler', { refuted: false, reason: 'never reached' }),
    })
    expect(result.results.i1.status).toBe('refuted')
    expect(result.results.i1.reason).toMatch(/placeholder scan/)
    expect(result.results.i1.reason).toMatch(/todo-marker/)
    expect(calls.some((c) => c.opts.label === 'judge:i1')).toBe(false)
  })
  it('skipped-test markers also trip the gate', async () => {
    const { result } = await runWorkflow(ENGINE, {
      args: { task: 't', write: true, runId: 'r' },
      agentStub: stub('added coverage but left it.skip( for the flaky one', null),
    })
    expect(result.results.i1.status).toBe('refuted')
    expect(result.results.i1.reason).toMatch(/skipped-test/)
  })
  it('a clean report reaches the judge, whose schema requires the triad', async () => {
    const { result, calls } = await runWorkflow(ENGINE, {
      args: { task: 't', write: true, runId: 'r' },
      agentStub: stub('implemented, gates green, quoted below', { refuted: false, reason: 'holds', checks: { truth: 'pass', artifact: 'pass', wiring: 'pass' } }),
    })
    const judge = calls.find((c) => c.opts.label === 'judge:i1')
    expect(judge).toBeDefined()
    expect(judge.opts.schema.required).toContain('checks')
    expect(judge.opts.schema.properties.checks.required).toEqual(['truth', 'artifact', 'wiring'])
    expect(judge.prompt).toMatch(/wiring/i)
    expect(result.results.i1.status).toBe('confirmed')
  })
})

describe('conductor: triad engine belt', () => {
  const verdictCase = (checks) => runWorkflow(ENGINE, {
    args: { task: 't', write: true, runId: 'r' },
    agentStub: stub('implemented cleanly, gates green', { refuted: false, reason: 'looks fine', ...(checks ? { checks } : {}) }),
  })
  it('refuted:false with a failing check is refuted anyway (no rounding up)', async () => {
    const { result } = await verdictCase({ truth: 'pass', artifact: 'pass', wiring: 'fail' })
    expect(result.results.i1.status).toBe('refuted')
    expect(result.results.i1.reason).toMatch(/triad check failed/)
    expect(result.results.i1.reason).toMatch(/wiring/)
  })
  it('unknown is not pass — fail-closed', async () => {
    const { result } = await verdictCase({ truth: 'unknown', artifact: 'pass', wiring: 'pass' })
    expect(result.results.i1.status).toBe('refuted')
    expect(result.results.i1.reason).toMatch(/truth/)
  })
  it('a verdict without checks is unverified — schema not enforced is not proof (fail-closed closure)', async () => {
    const { result } = await verdictCase(undefined)
    expect(result.results.i1.status).toBe('unverified')
    expect(result.results.i1.reason).toMatch(/triad|schema not enforced/)
  })
  it('a verdict whose checks is not an object is unverified (fail-closed)', async () => {
    const { result } = await runWorkflow(ENGINE, {
      args: { task: 't', write: true, runId: 'r' },
      agentStub: stub('implemented cleanly, gates green', { refuted: false, reason: 'looks fine', checks: 'not-an-object' }),
    })
    expect(result.results.i1.status).toBe('unverified')
    expect(result.results.i1.reason).toMatch(/triad|schema not enforced/)
  })
  it('a verdict with a non-boolean refuted is unverified (malformed, fail-closed)', async () => {
    const { result } = await runWorkflow(ENGINE, {
      args: { task: 't', write: true, runId: 'r' },
      agentStub: stub('implemented cleanly, gates green', { refuted: 'no', reason: 'looks fine', checks: { truth: 'pass', artifact: 'pass', wiring: 'pass' } }),
    })
    expect(result.results.i1.status).toBe('unverified')
    expect(result.results.i1.reason).toMatch(/malformed/)
  })
  it('a dead judge is still unverified, not refuted', async () => {
    const { result } = await runWorkflow(ENGINE, {
      args: { task: 't', write: true, runId: 'r' },
      agentStub: stub('implemented cleanly, gates green', null),
    })
    expect(result.results.i1.status).toBe('unverified')
  })
})

describe('conductor: analysis-refutation path (VERDICT_SCHEMA, no checks) still trusts explicit booleans', () => {
  const ENGINE_STUB = (verdict) => (prompt, opts) => {
    const l = opts.label ?? ''
    if (l === 'triage') return { subtasks: [{ id: 'a1', class: 'analysis', prompt: 'do a1', dependsOn: [], writeIntent: false, verify: true }] }
    if (l === 'gap-check') return { subtasks: [] }
    if (l === 'analysis:a1') return 'finding text'
    if (l === 'refute:a1') return verdict
    if (l === 'synthesize') return 'REPORT'
    return `out:${l}`
  }
  it('explicit refuted:false confirms without requiring a triad', async () => {
    const { result } = await runWorkflow(ENGINE, {
      args: { task: 't', runId: 'r' },
      agentStub: ENGINE_STUB({ refuted: false, reason: 'holds' }),
    })
    expect(result.results.a1.status).toBe('confirmed')
  })
  it('explicit refuted:true refutes', async () => {
    const { result } = await runWorkflow(ENGINE, {
      args: { task: 't', runId: 'r' },
      agentStub: ENGINE_STUB({ refuted: true, reason: 'wrong' }),
    })
    expect(result.results.a1.status).toBe('refuted')
  })
  it('malformed verdict (non-boolean refuted) is unverified, not confirmed', async () => {
    const { result } = await runWorkflow(ENGINE, {
      args: { task: 't', runId: 'r' },
      agentStub: ENGINE_STUB({ reason: 'no refuted field at all' }),
    })
    expect(result.results.a1.status).toBe('unverified')
    expect(result.results.a1.reason).toMatch(/malformed|schema not enforced/)
  })
})

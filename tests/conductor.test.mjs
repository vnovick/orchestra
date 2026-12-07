import { describe, it, expect } from 'vitest'
import { runWorkflow } from './harness.mjs'

const ENGINE = new URL('../plugins/orchestra/workflows/conductor.js', import.meta.url).pathname

const sub = (id, cls, extra = {}) => ({
  id, class: cls, prompt: `do ${id}`, dependsOn: [], writeIntent: cls === 'implementation', verify: true, ...extra,
})

// Base stub: triage returns `plan`, gap-check empty, judges confirm, workers echo.
const stubFor = (plan, overrides = {}) => (prompt, opts) => {
  const l = opts.label ?? ''
  for (const [prefix, fn] of Object.entries(overrides)) if (l.startsWith(prefix)) return fn(prompt, opts)
  if (l === 'triage') return { subtasks: plan }
  if (l === 'gap-check') return { subtasks: [] }
  if (l.startsWith('judge:') || l.startsWith('refute:')) return { refuted: false, reason: 'holds' }
  if (l === 'synthesize') return 'REPORT'
  return `out:${l}`
}

describe('conductor: triage + routing', () => {
  it('requires args.task', async () => {
    await expect(runWorkflow(ENGINE, { args: {}, agentStub: () => null })).rejects.toThrow(/task is required/)
  })
  it('malformed JSON string args returns a structured error instead of throwing', async () => {
    const { result, calls } = await runWorkflow(ENGINE, { args: '{not valid json', agentStub: () => null })
    expect(result.error).toMatch(/invalid args \(not JSON\)/)
    expect(result.runId).toBe('unlabeled')
    expect(result.results).toEqual({})
    expect(result.coverage).toEqual({ rounds: 0, exhaustive: false })
    expect(calls).toHaveLength(0)
  })
  it('missing runId returns a structured error instead of defaulting to unlabeled', async () => {
    const { result, calls } = await runWorkflow(ENGINE, { args: { task: 't' }, agentStub: () => null })
    expect(result.error).toMatch(/runId is required/)
    expect(result.results).toEqual({})
    expect(result.coverage).toEqual({ rounds: 0, exhaustive: false })
    expect(calls).toHaveLength(0)
  })
  it('empty-string runId is also rejected', async () => {
    const { result, calls } = await runWorkflow(ENGINE, { args: { task: 't', runId: '  ' }, agentStub: () => null })
    expect(result.error).toMatch(/runId is required/)
    expect(calls).toHaveLength(0)
  })
  it('a malformed triage payload (missing subtasks array) counts as a failed attempt (fail-closed)', async () => {
    const { result, calls } = await runWorkflow(ENGINE, {
      args: { task: 't', runId: 'r' },
      agentStub: (p, o) => (o.label === 'triage' ? { notSubtasks: [] } : 'never'),
    })
    expect(result.error).toMatch(/triage failed/)
    expect(calls.filter((c) => c.opts.label === 'triage')).toHaveLength(2)
    expect(calls.filter((c) => c.opts.label !== 'triage')).toHaveLength(0)
  })
  it('aborts after two failed triage attempts instead of executing a wrong plan', async () => {
    const { result, calls } = await runWorkflow(ENGINE, {
      args: { task: 't', runId: 'r1' },
      agentStub: (p, o) => (o.label === 'triage' ? null : 'never'),
    })
    expect(result.error).toMatch(/triage failed/)
    expect(calls.filter((c) => c.opts.label === 'triage')).toHaveLength(2)
    expect(calls.filter((c) => c.opts.label !== 'triage')).toHaveLength(0)
  })
  it('routes each class to its tier with pinned effort', async () => {
    const plan = [sub('s1', 'search'), sub('a1', 'analysis')]
    const { calls } = await runWorkflow(ENGINE, { args: { task: 't', runId: 'r' }, agentStub: stubFor(plan) })
    const byLabel = Object.fromEntries(calls.map((c) => [c.opts.label, c.opts]))
    expect(byLabel['search:s1'].agentType).toBe('orchestra:scout')
    expect(byLabel['search:s1'].effort).toBe('low')
    expect(byLabel['analysis:a1'].agentType).toBe('orchestra:analyst')
    expect(byLabel['analysis:a1'].effort).toBe('medium')
  })
  it('downgrades implementation to a proposal when write mode is off, and never dispatches coder', async () => {
    const plan = [sub('i1', 'implementation')]
    const { calls, result } = await runWorkflow(ENGINE, { args: { task: 't', runId: 'r' }, agentStub: stubFor(plan) })
    expect(calls.some((c) => c.opts.agentType === 'orchestra:coder')).toBe(false)
    const exec = calls.find((c) => c.opts.label === 'analysis:i1')
    expect(exec.prompt).toMatch(/PROPOSE/)
    expect(result.results.i1.status).toBe('confirmed')
  })
  it('dispatches coder with worktree isolation when write mode is on', async () => {
    const plan = [sub('i1', 'implementation')]
    const { calls } = await runWorkflow(ENGINE, { args: { task: 't', write: true, runId: 'r' }, agentStub: stubFor(plan) })
    const exec = calls.find((c) => c.opts.label === 'implementation:i1')
    expect(exec.opts.agentType).toBe('orchestra:coder')
    expect(exec.opts.isolation).toBe('worktree')
    expect(calls.some((c) => c.opts.label === 'judge:i1')).toBe(true)
  })
})

describe('conductor: dependency fail-safe (D4)', () => {
  it('blocks a subtask whose dependency ended non-confirmed', async () => {
    const plan = [sub('a', 'analysis'), sub('b', 'analysis', { dependsOn: ['a'] })]
    const { result, calls } = await runWorkflow(ENGINE, {
      args: { task: 't', runId: 'r' },
      agentStub: stubFor(plan, { 'refute:a': () => ({ refuted: true, reason: 'wrong' }) }),
    })
    expect(result.results.a.status).toBe('refuted')
    expect(result.results.b.status).toBe('blocked')
    expect(calls.some((c) => c.opts.label === 'analysis:b')).toBe(false)
  })
  it('blocks on unknown dependency ids and on cycles', async () => {
    const plan = [
      sub('x', 'analysis', { dependsOn: ['ghost'] }),
      sub('c1', 'analysis', { dependsOn: ['c2'] }),
      sub('c2', 'analysis', { dependsOn: ['c1'] }),
    ]
    const { result } = await runWorkflow(ENGINE, { args: { task: 't', runId: 'r' }, agentStub: stubFor(plan) })
    for (const id of ['x', 'c1', 'c2']) expect(result.results[id].status).toBe('blocked')
  })
  it('handoffs: a dependent receives each prerequisite\'s id, status and output', async () => {
    const plan = [sub('a', 'analysis'), sub('b', 'analysis', { dependsOn: ['a'] })]
    const { calls } = await runWorkflow(ENGINE, { args: { task: 't', runId: 'r' }, agentStub: stubFor(plan) })
    const b = calls.find((c) => c.opts.label === 'analysis:b')
    expect(b.prompt).toMatch(/Prior subtask handoffs/)
    expect(b.prompt).toMatch(/### a — status: confirmed/)
    expect(b.prompt).toContain('out:analysis:a')
    const a = calls.find((c) => c.opts.label === 'analysis:a')
    expect(a.prompt).not.toMatch(/Prior subtask handoffs/)   // no deps → no block
  })
  it('handoffs: waived prerequisites are labeled UNVERIFIED; long outputs are truncated with a note', async () => {
    const plan = [sub('a', 'analysis', { verify: false }), sub('b', 'analysis', { dependsOn: ['a'] })]
    const long = 'x'.repeat(5000)
    const base = stubFor(plan)
    const { calls } = await runWorkflow(ENGINE, {
      args: { task: 't', runId: 'r' },
      agentStub: (p, o, i) => (o.label === 'analysis:a' ? long : base(p, o, i)),
    })
    const b = calls.find((c) => c.opts.label === 'analysis:b')
    expect(b.prompt).toMatch(/### a — status: UNVERIFIED.*NOT as fact/)
    expect(b.prompt).toMatch(/truncated: 1000 more chars/)
    expect(b.prompt).not.toContain('x'.repeat(4001))
  })
  it('runs dependents once their dependency confirms', async () => {
    const plan = [sub('a', 'analysis'), sub('b', 'analysis', { dependsOn: ['a'] })]
    const { result, calls } = await runWorkflow(ENGINE, { args: { task: 't', runId: 'r' }, agentStub: stubFor(plan) })
    expect(result.results.b.status).toBe('confirmed')
    const order = calls.map((c) => c.opts.label)
    expect(order.indexOf('analysis:a')).toBeLessThan(order.indexOf('analysis:b'))
  })
})

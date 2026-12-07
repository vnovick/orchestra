import { describe, it, expect } from 'vitest'
import { runWorkflow } from './harness.mjs'

const ENGINE = new URL('../plugins/orchestra/workflows/conductor.js', import.meta.url).pathname
const impl = (id) => ({ id, class: 'implementation', prompt: `do ${id}`, dependsOn: [], writeIntent: true, verify: true })

// Rework attempts (label suffix :reworkN) get the same canned output as the
// first attempt, so a refutation here stays refuted through every rework.
const stub = (coderOutput, judgeVerdict) => (prompt, opts) => {
  const l = (opts.label ?? '').replace(/:rework\d+$/, '')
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
      args: { task: 't', write: true, runId: 'r', gates: ['pnpm test'] },
      agentStub: stub('implemented, gates green, quoted below', { refuted: false, reason: 'holds', checks: { truth: 'pass', artifact: 'pass', wiring: 'pass' }, gateResults: [{ command: 'pnpm test', exitCode: 0 }] }),
    })
    const judge = calls.find((c) => c.opts.label === 'judge:i1')
    expect(judge).toBeDefined()
    expect(judge.opts.schema.required).toContain('checks')
    expect(judge.opts.schema.properties.checks.required).toEqual(['truth', 'artifact', 'wiring'])
    expect(judge.opts.schema.required).toContain('gateResults')
    expect(judge.prompt).toMatch(/run-gates\.mjs 'pnpm test'/)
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

describe('conductor: gate-evidence engine belt (no exit code, no pass)', () => {
  const PASS = { truth: 'pass', artifact: 'pass', wiring: 'pass' }
  const gateCase = (gates, gateResults, extra = {}) => runWorkflow(ENGINE, {
    args: { task: 't', write: true, runId: 'r', gates },
    agentStub: stub('implemented cleanly', { refuted: false, reason: 'looks fine', checks: PASS, ...(gateResults === undefined ? {} : { gateResults }), ...extra }),
  })
  it('every configured gate exit 0 → confirmed', async () => {
    const { result } = await gateCase(['pnpm test', 'pnpm lint'], [{ command: 'pnpm test', exitCode: 0 }, { command: 'pnpm lint', exitCode: 0 }])
    expect(result.results.i1.status).toBe('confirmed')
  })
  it('a non-zero exit refutes even when the judge says refuted:false with a passing triad', async () => {
    const { result } = await gateCase(['pnpm test'], [{ command: 'pnpm test', exitCode: 1 }])
    expect(result.results.i1.status).toBe('refuted')
    expect(result.results.i1.reason).toMatch(/gate failed.*pnpm test.*exit 1/)
  })
  it('a null exit code (gate could not run) is unverified, not confirmed', async () => {
    const { result } = await gateCase(['pnpm test'], [{ command: 'pnpm test', exitCode: null }])
    expect(result.results.i1.status).toBe('unverified')
    expect(result.results.i1.reason).toMatch(/could not run/)
  })
  it('a configured gate missing from gateResults is unverified', async () => {
    const { result } = await gateCase(['pnpm test', 'pnpm typecheck'], [{ command: 'pnpm test', exitCode: 0 }])
    expect(result.results.i1.status).toBe('unverified')
    expect(result.results.i1.reason).toMatch(/pnpm typecheck/)
  })
  it('zero gates configured and none reported → unverified (nothing to check is inconclusive, not a pass)', async () => {
    const { result, calls } = await gateCase([], [])
    expect(result.results.i1.status).toBe('unverified')
    expect(result.results.i1.reason).toMatch(/no gate evidence.*inconclusive, not a pass/)
    expect(calls.find((c) => c.opts.label === 'judge:i1').prompt).toMatch(/discover the repo's real gates/)
  })
  it('zero gates configured but the judge reports discovered gates that all exit 0 → confirmed', async () => {
    const { result } = await gateCase([], [{ command: 'npm test', exitCode: 0 }])
    expect(result.results.i1.status).toBe('confirmed')
  })
  it('missing gateResults (loose runtime) is unverified', async () => {
    const { result } = await gateCase(['pnpm test'], undefined)
    expect(result.results.i1.status).toBe('unverified')
    expect(result.results.i1.reason).toMatch(/no gate evidence/)
  })
  it('a stringly exit code "0" is not a pass (strict integer comparison)', async () => {
    const { result } = await gateCase(['pnpm test'], [{ command: 'pnpm test', exitCode: '0' }])
    expect(result.results.i1.status).toBe('unverified')
  })
  it('malformed gate entries are unverified', async () => {
    const { result } = await gateCase(['pnpm test'], [null, { command: 'pnpm test', exitCode: 0 }])
    expect(result.results.i1.status).toBe('unverified')
    expect(result.results.i1.reason).toMatch(/malformed/)
  })
})

describe('conductor: rejected work goes back to the coder', () => {
  const PASS = { refuted: false, reason: 'holds', checks: { truth: 'pass', artifact: 'pass', wiring: 'pass' }, gateResults: [{ command: 'pnpm test', exitCode: 0 }] }
  const RED = { refuted: false, reason: 'looks fine', checks: { truth: 'pass', artifact: 'pass', wiring: 'pass' }, gateResults: [{ command: 'pnpm test', exitCode: 1 }] }
  // judges: verdicts in call order for judge:i1, judge:i1:rework1, …
  const seq = (judges, coders = []) => {
    let j = 0
    let c = 0
    return (prompt, opts) => {
      const l = opts.label ?? ''
      if (l === 'triage') return { subtasks: [impl('i1')] }
      if (l === 'gap-check') return { subtasks: [] }
      if (l.startsWith('implementation:i1')) { c++; return c <= coders.length ? coders[c - 1] : `attempt ${c} done, worktree /tmp/wt${c}` }
      if (l.startsWith('judge:i1')) return judges[j++]
      if (l === 'synthesize') return 'REPORT'
      return `out:${l}`
    }
  }
  const run = (agentStub, extra = {}) => runWorkflow(ENGINE, { args: { task: 't', write: true, runId: 'r', gates: ['pnpm test'], ...extra }, agentStub })

  it('a failing gate sends it back with the reason and exit codes; a passing rework is confirmed', async () => {
    const { result, calls } = await run(seq([RED, PASS]))
    expect(result.results.i1.status).toBe('confirmed')
    expect(result.results.i1.attempts).toBe(2)
    expect(result.results.i1.rejected[0].reason).toMatch(/exit 1/)
    const rework = calls.find((c) => c.opts.label === 'implementation:i1:rework1')
    expect(rework.prompt).toMatch(/^## Rework 1 of 2/)
    expect(rework.prompt).toMatch(/exit 1/)
    expect(rework.prompt).toMatch(/"exitCode":1/)
    expect(rework.prompt).toMatch(/attempt 1 done, worktree \/tmp\/wt1/)
    expect(rework.prompt).toMatch(/do i1/)
    expect(rework.opts.isolation).toBe('worktree')
    const judge2 = calls.find((c) => c.opts.label === 'judge:i1:rework1')
    expect(judge2.prompt).toMatch(/This is a rework/)
    expect(judge2.prompt).toMatch(/weakened/)
  })

  it('stays refuted after maxRework reworks (default 2: three attempts in all)', async () => {
    const { result, calls } = await run(seq([RED, RED, RED, PASS]))
    expect(result.results.i1.status).toBe('refuted')
    expect(result.results.i1.attempts).toBe(3)
    expect(calls.filter((c) => c.opts.label?.startsWith('implementation:i1'))).toHaveLength(3)
  })

  it('maxRework: 0 turns the loop off', async () => {
    const { result, calls } = await run(seq([RED, PASS]), { maxRework: 0 })
    expect(result.results.i1.status).toBe('refuted')
    expect(result.results.i1.attempts).toBeUndefined()
    expect(calls.some((c) => c.opts.label === 'implementation:i1:rework1')).toBe(false)
  })

  it('unverified does not loop: unknown blocks, it does not retry', async () => {
    const noEvidence = { ...PASS, gateResults: [] }
    const { result, calls } = await run(seq([noEvidence, PASS]))
    expect(result.results.i1.status).toBe('unverified')
    expect(calls.some((c) => c.opts.label === 'implementation:i1:rework1')).toBe(false)
  })

  it('a placeholder-scan rejection is reworked too, without a judge on the stubbed attempt', async () => {
    const { result, calls } = await run(seq([PASS], ['done. TODO: wire the handler']))
    expect(result.results.i1.status).toBe('confirmed')
    expect(result.results.i1.rejected[0].reason).toMatch(/placeholder scan/)
    expect(calls.filter((c) => c.opts.label?.startsWith('judge:i1'))).toHaveLength(1)
  })

  it('a coder that dies on rework leaves the subtask unverified, not refuted or confirmed', async () => {
    const { result } = await run(seq([RED], ['attempt 1 done', null]))
    expect(result.results.i1.status).toBe('unverified')
    expect(result.results.i1.reason).toMatch(/died on rework 1/)
    expect(result.results.i1.attempts).toBe(2)
  })
})

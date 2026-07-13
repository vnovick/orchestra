import { describe, it, expect } from 'vitest'
import { runWorkflow } from './harness.mjs'

const ENGINE = new URL('../plugins/orchestra/workflows/bug-hunt.js', import.meta.url).pathname
const finding = (title, file = 'src/a.js') => ({ title, file, summary: 's', evidence: 'e' })

// Simpler per-test stubs are clearer than one mega-stub:
describe('bug-hunt: malformed args', () => {
  it('malformed JSON string args returns a structured error instead of throwing', async () => {
    const { result, calls } = await runWorkflow(ENGINE, { args: '{not valid json', agentStub: () => null })
    expect(result.error).toMatch(/invalid args \(not JSON\)/)
    expect(result.runId).toBe('unlabeled')
    expect(result.confirmed).toEqual([])
    expect(result.suspected).toEqual([])
    expect(result.refutedTrail).toEqual([])
    expect(result.rounds).toBe(0)
    expect(result.exhaustive).toBe(false)
    expect(calls).toHaveLength(0)
  })
})

describe('bug-hunt: missing runId', () => {
  it('missing runId returns a structured error instead of defaulting to unlabeled', async () => {
    const { result, calls } = await runWorkflow(ENGINE, { args: { scope: 's' }, agentStub: () => null })
    expect(result.error).toMatch(/runId is required/)
    expect(result.confirmed).toEqual([])
    expect(result.exhaustive).toBe(false)
    expect(calls).toHaveLength(0)
  })
})

describe('bug-hunt: malformed finder payloads (fail-closed)', () => {
  it('a finder returning a non-object or a payload without findings does not crash the hunt', async () => {
    const { result } = await runWorkflow(ENGINE, {
      args: { runId: 'r', lenses: ['a', 'b'], maxRounds: 1 },
      agentStub: (p, o) => {
        const l = o.label ?? ''
        if (l === 'find:a') return 'garbage string'
        if (l === 'find:b') return { nope: true }
        return { refuted: false, reason: 'ok' }
      },
    })
    expect(result.confirmed).toEqual([])
    expect(result.suspected).toEqual([])
    expect(result.refutedTrail).toEqual([])
    expect(result.rounds).toBe(1)
  })
  it('malformed findings (missing string file/title) are dropped, never collapsed into one undefined|undefined key', async () => {
    const { result, calls } = await runWorkflow(ENGINE, {
      args: { runId: 'r', lenses: ['correctness'], maxRounds: 1 },
      agentStub: (p, o) => {
        const l = o.label ?? ''
        if (l === 'find:correctness') return { findings: [
          { summary: 'no file or title at all', evidence: 'e' },
          { title: 'has title but no file', summary: 's', evidence: 'e' },
          { file: 'src/x.js', summary: 'has file but no title', evidence: 'e' },
          null,
          'not even an object',
          finding('real-bug'),
        ] }
        if (l.startsWith('refute:') || l.startsWith('repro:')) return { refuted: false, reason: 'ok' }
        return null
      },
    })
    expect(result.confirmed).toHaveLength(1)
    expect(result.confirmed[0].title).toBe('real-bug')
    expect(result.suspected).toEqual([])
    // exactly one finding reached verification — malformed ones never hit dedup/verify
    expect(calls.filter((c) => /^(refute|repro):/.test(c.opts.label ?? ''))).toHaveLength(2)
  })
})

describe('bug-hunt: voting matrix (fail-closed)', () => {
  const run = (refuterVerdict, reproVerdict) => runWorkflow(ENGINE, {
    args: { runId: 'r', lenses: ['correctness'], maxRounds: 1 },
    agentStub: (p, o) => {
      const l = o.label ?? ''
      if (l === 'find:correctness') return { findings: [finding('bug-1')] }
      if (l.startsWith('refute:')) return refuterVerdict
      if (l.startsWith('repro:')) return reproVerdict
      return null
    },
  })
  it('both clean → confirmed', async () => {
    const { result } = await run({ refuted: false, reason: 'real' }, { refuted: false, reason: 'reproduces' })
    expect(result.confirmed).toHaveLength(1)
  })
  it('one verifier dead → suspected, never confirmed', async () => {
    const { result } = await run(null, { refuted: false, reason: 'reproduces' })
    expect(result.confirmed).toHaveLength(0)
    expect(result.suspected).toHaveLength(1)
  })
  it('split verdict → suspected', async () => {
    const { result } = await run({ refuted: true, reason: 'fp' }, { refuted: false, reason: 'reproduces' })
    expect(result.suspected).toHaveLength(1)
  })
  it('unanimous refute → refutedTrail', async () => {
    const { result } = await run({ refuted: true, reason: 'fp' }, { refuted: true, reason: 'no repro' })
    expect(result.refutedTrail).toHaveLength(1)
    expect(result.confirmed).toHaveLength(0)
  })
  it('a malformed verdict (missing refuted) never counts toward confirmed', async () => {
    const { result } = await run({ reason: 'no refuted field' }, { refuted: false, reason: 'reproduces' })
    expect(result.confirmed).toHaveLength(0)
    expect(result.suspected).toHaveLength(1)
  })
  it('both verdicts malformed (non-boolean refuted) never counts toward confirmed or refutedTrail', async () => {
    const { result } = await run({ refuted: 'yes', reason: 'x' }, { refuted: 'yes', reason: 'y' })
    expect(result.confirmed).toHaveLength(0)
    expect(result.refutedTrail).toHaveLength(0)
    expect(result.suspected).toHaveLength(1)
  })
})

describe('bug-hunt: rounds, dedup, caps', () => {
  it('dedups findings across rounds and terminates after two dry rounds with exhaustive=true', async () => {
    let huntCalls = 0
    const { result } = await runWorkflow(ENGINE, {
      args: { runId: 'r', lenses: ['correctness'], maxRounds: 10 },
      agentStub: (p, o) => {
        const l = o.label ?? ''
        if (l === 'find:correctness') { huntCalls++; return { findings: [finding('same-bug')] } } // same every round
        if (l.startsWith('refute:') || l.startsWith('repro:')) return { refuted: false, reason: 'ok' }
        return null
      },
    })
    expect(result.confirmed).toHaveLength(1)        // deduped to one
    expect(result.exhaustive).toBe(true)            // rounds 2+3 were dry
    expect(huntCalls).toBe(3)                       // fresh, dry, dry
  })
  it('round cap yields exhaustive=false', async () => {
    let n = 0
    const { result } = await runWorkflow(ENGINE, {
      args: { runId: 'r', lenses: ['correctness'], maxRounds: 2 },
      agentStub: (p, o) => {
        const l = o.label ?? ''
        if (l === 'find:correctness') return { findings: [finding(`bug-${++n}`)] } // always fresh
        if (l.startsWith('refute:') || l.startsWith('repro:')) return { refuted: false, reason: 'ok' }
        return null
      },
    })
    expect(result.exhaustive).toBe(false)
    expect(result.rounds).toBe(2)
  })
  it('verify cap defers overflow findings to suspected with an explicit reason', async () => {
    const { result } = await runWorkflow(ENGINE, {
      args: { runId: 'r', lenses: ['correctness'], maxRounds: 1, verifyCap: 1 },
      agentStub: (p, o) => {
        const l = o.label ?? ''
        if (l === 'find:correctness') return { findings: [finding('b1'), finding('b2')] }
        if (l.startsWith('refute:') || l.startsWith('repro:')) return { refuted: false, reason: 'ok' }
        return null
      },
    })
    expect(result.confirmed).toHaveLength(1)
    expect(result.suspected).toHaveLength(1)
    expect(result.suspected[0].reason).toMatch(/verify cap/)
  })
  it('all finders dying is fail-closed, not exhaustive', async () => {
    const { result } = await runWorkflow(ENGINE, {
      args: { runId: 'r', lenses: ['correctness'], maxRounds: 10 },
      agentStub: (p, o) => {
        const l = o.label ?? ''
        if (l.startsWith('find:')) return null // every finder dies, every round
        return { refuted: false, reason: 'ok' } // verifiers irrelevant — never reached
      },
    })
    expect(result.exhaustive).toBe(false)
    expect(result.confirmed).toHaveLength(0)
    expect(result.suspected).toHaveLength(0)
    expect(result.refutedTrail).toHaveLength(0)
  })
})

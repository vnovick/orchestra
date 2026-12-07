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

describe('bug-hunt: dead or malformed lenses never make a dry round (ranOk)', () => {
  it('one lens dead every round → never exhaustive, and the failed lens is surfaced', async () => {
    const { result } = await runWorkflow(ENGINE, {
      args: { runId: 'r', lenses: ['ok', 'dead'], maxRounds: 5 },
      agentStub: (p, o) => {
        const l = o.label ?? ''
        if (l === 'find:ok') return { findings: [] }   // healthy lens, finds nothing
        if (l === 'find:dead') return null            // crashed lens
        return { refuted: false, reason: 'ok' }
      },
    })
    expect(result.exhaustive).toBe(false)
    expect(result.rounds).toBe(5)                     // never went dry → ran to the cap
    expect(result.coverage.failedLenses).toHaveLength(5)
    expect(result.coverage.failedLenses[0]).toMatchObject({ round: 1, lens: 'dead', reason: expect.stringMatching(/died/) })
  })
  it('a malformed lens payload (or a malformed finding inside it) makes the round unknown, not dry', async () => {
    const { result } = await runWorkflow(ENGINE, {
      args: { runId: 'r', lenses: ['ok', 'junk', 'half'], maxRounds: 3 },
      agentStub: (p, o) => {
        const l = o.label ?? ''
        if (l === 'find:ok') return { findings: [] }
        if (l === 'find:junk') return { nope: true }
        if (l === 'find:half') return { findings: [{ summary: 'no file or title' }] }
        return { refuted: false, reason: 'ok' }
      },
    })
    expect(result.exhaustive).toBe(false)
    const lenses = new Set(result.coverage.failedLenses.map((f) => f.lens))
    expect([...lenses].sort()).toEqual(['half', 'junk'])
  })
  it('an unknown round breaks a dry streak: exhaustive needs two consecutive all-lenses-ran dry rounds', async () => {
    let round = 0
    const { result } = await runWorkflow(ENGINE, {
      args: { runId: 'r', lenses: ['a'], maxRounds: 10 },
      agentStub: (p, o) => {
        const l = o.label ?? ''
        if (l === 'find:a') { round++; return round === 2 ? null : { findings: [] } } // dry, DEAD, dry, dry
        return { refuted: false, reason: 'ok' }
      },
    })
    // All lenses dead in round 2 → the engine stops there (coverage unknown), not exhaustive.
    expect(result.exhaustive).toBe(false)
    expect(result.rounds).toBe(2)
    expect(result.coverage.failedLenses).toEqual([{ round: 2, lens: 'a', reason: 'finder died' }])
  })
  it('healthy run reports an empty failedLenses list', async () => {
    const { result } = await runWorkflow(ENGINE, {
      args: { runId: 'r', lenses: ['a', 'b'], maxRounds: 5 },
      agentStub: (p, o) => (o.label?.startsWith('find:') ? { findings: [] } : { refuted: false, reason: 'ok' }),
    })
    expect(result.exhaustive).toBe(true)
    expect(result.coverage.failedLenses).toEqual([])
  })
  it('a partial-failure round in the middle resets the dry streak', async () => {
    let round = 0
    const { result } = await runWorkflow(ENGINE, {
      args: { runId: 'r', lenses: ['a', 'b'], maxRounds: 10 },
      agentStub: (p, o) => {
        const l = o.label ?? ''
        if (l === 'find:a') round++
        if (l === 'find:b' && round === 2) return null       // b dies in round 2 only
        if (l.startsWith('find:')) return { findings: [] }
        return { refuted: false, reason: 'ok' }
      },
    })
    // dry(1), unknown(2) resets, dry(3), dry(4) → exhaustive after 4 rounds, not 2.
    expect(result.exhaustive).toBe(true)
    expect(result.rounds).toBe(4)
    expect(result.coverage.failedLenses).toEqual([{ round: 2, lens: 'b', reason: 'finder died' }])
  })
})

describe('bug-hunt: false-positive doctrine + test-integrity lens (ported from itervox)', () => {
  it('falsePositives reach every finder AND every refuter/reproducer prompt', async () => {
    const { calls } = await runWorkflow(ENGINE, {
      args: { runId: 'r', lenses: ['correctness'], maxRounds: 1, falsePositives: ['RACE claims: grep every write site first', ''] },
      agentStub: (p, o) => {
        const l = o.label ?? ''
        if (l.startsWith('find:')) return { findings: [finding('bug')] }
        return { refuted: false, reason: 'ok' }
      },
    })
    const finders = calls.filter((c) => c.opts.label.startsWith('find:'))
    const verifiers = calls.filter((c) => /^(refute|repro):/.test(c.opts.label))
    expect(finders.length).toBeGreaterThan(0)
    expect(verifiers).toHaveLength(2)
    for (const c of [...finders, ...verifiers]) expect(c.prompt).toContain('RACE claims: grep every write site first')
  })
  it('no doctrine line when falsePositives is absent or malformed', async () => {
    const { calls } = await runWorkflow(ENGINE, {
      args: { runId: 'r', lenses: ['correctness'], maxRounds: 1, falsePositives: 'not-an-array' },
      agentStub: () => ({ findings: [] }),
    })
    for (const c of calls) expect(c.prompt).not.toMatch(/rule these out/)
  })
  it('test-integrity is a default lens and its prompt says what it means', async () => {
    const { calls } = await runWorkflow(ENGINE, {
      args: { runId: 'r', maxRounds: 1 },
      agentStub: () => ({ findings: [] }),
    })
    const ti = calls.find((c) => c.opts.label === 'find:test-integrity')
    expect(ti).toBeDefined()
    expect(ti.prompt).toMatch(/tests that cannot fail/)
  })
})

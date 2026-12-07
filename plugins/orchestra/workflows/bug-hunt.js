export const meta = {
  name: 'orchestra-bug-hunt',
  description: 'Multi-lens defect hunt: parallel finders per lens, two adversarial verifiers per finding, fail-closed voting, loop-until-dry',
  phases: [
    { title: 'Hunt', detail: 'one finder per lens, deduped against everything already seen' },
    { title: 'Verify', detail: 'refuter + reproduction verifier per finding; fail-closed voting' },
  ],
}

let input
if (typeof args === 'string') {
  try {
    input = JSON.parse(args)
  } catch (e) {
    return {
      runId: 'unlabeled', confirmed: [], suspected: [], refutedTrail: [],
      rounds: 0, exhaustive: false, error: `invalid args (not JSON): ${e.message}`,
    }
  }
} else {
  input = args ?? {}
}
const scope = input.scope ?? 'the entire repository'
const LENSES = Array.isArray(input.lenses) && input.lenses.length
  ? input.lenses
  : ['correctness', 'security', 'silent-failures', 'resource-leaks', 'test-integrity', 'duplication']
const maxRounds = input.maxRounds ?? 4
const VERIFY_CAP = input.verifyCap ?? 30
// runId is REQUIRED — the engine cannot generate entropy (deterministic
// runtime), and a defaulted id would let parallel runs silently clobber the
// same .orchestra/runs/<id>/ directory.
if (typeof input.runId !== 'string' || input.runId.trim() === '') {
  return {
    runId: '', confirmed: [], suspected: [], refutedTrail: [], rounds: 0, exhaustive: false,
    error: 'args.runId is required — engines cannot generate entropy; a defaulted runId would let parallel runs clobber the same .orchestra/runs/ directory',
  }
}
const runId = input.runId
const seeds = Array.isArray(input.seeds) ? input.seeds : []
const BUDGET_FLOOR = 60_000

const FINDINGS_SCHEMA = {
  type: 'object', required: ['findings'], additionalProperties: false,
  properties: {
    findings: {
      type: 'array', maxItems: 25,
      items: {
        type: 'object', required: ['title', 'file', 'summary', 'evidence'], additionalProperties: false,
        properties: {
          title: { type: 'string' }, file: { type: 'string' },
          line: { type: 'integer' }, summary: { type: 'string' }, evidence: { type: 'string' },
        },
      },
    },
  },
}
const VERDICT_SCHEMA = {
  type: 'object', required: ['refuted', 'reason'], additionalProperties: false,
  properties: { refuted: { type: 'boolean' }, reason: { type: 'string' } },
}

const seen = new Set()
const confirmed = [], suspected = [], refutedTrail = []
const keyOf = (f) => `${f.file}|${f.title}`
// False-positive doctrine (ported from itervox's bug-hunt): repo-specific
// "this has produced a confident, wrong finding before" rules, injected into
// EVERY finder AND every refuter. The conduct skill feeds approved `refuted:`
// lessons here, so a disproven claim is never re-litigated by the next hunt.
const falsePositives = Array.isArray(input.falsePositives)
  ? input.falsePositives.filter((x) => typeof x === 'string' && x.trim() !== '')
  : []
const doctrineLine = falsePositives.length
  ? `\nBefore reporting, rule these out — each has produced a wrong finding in this repo before:\n- ${falsePositives.join('\n- ')}`
  : ''
// test-integrity is a lens about the gate itself (F3: a gate that can never
// fail is not a gate) — spell out what it means so finders don't read it as
// "missing tests".
const LENS_HINTS = {
  'test-integrity': 'tests that cannot fail: assertions on values the test just constructed; fixtures whose zero values make the assertion true by accident; a test whose name claims a path its fixtures never traverse; skipped or empty bodies; assertions that a symbol exists rather than that it works',
}
const lensText = (lens) => LENS_HINTS[lens] ? `${lens} defects (${LENS_HINTS[lens]})` : `${lens} defects`
const seedLine = seeds.length ? `\nDeterministic seed output (recon, not evidence): ${seeds.join(', ')}` : ''

let dry = 0, rounds = 0, exhaustive = false, verifyIdx = 0
// Every lens that died or returned a malformed payload, per round. A dead lens
// searched nothing, so "it found nothing new" is not evidence of dryness.
const failedLenses = []
const wellFormedFinding = (f) => f !== null && typeof f === 'object' && typeof f.file === 'string' && typeof f.title === 'string'
// Why a lens result is unusable, or null if it is a well-formed result.
// Only runs that actually ran count toward the verdict; a crashed run is not
// a clean run.
function lensFailure(r) {
  if (r === null || r === undefined) return 'finder died'
  if (typeof r !== 'object' || !Array.isArray(r.findings)) return 'malformed result (no findings array)'
  if (!r.findings.every(wellFormedFinding)) return 'malformed finding(s) (missing string file/title)'
  return null
}

while (dry < 2 && rounds < maxRounds) {
  if (budget.total !== null && budget.remaining() < BUDGET_FLOOR) break
  rounds++
  phase('Hunt')
  const huntResults = await parallel(LENSES.map((lens) => () =>
    agent(
      `Hunt for ${lensText(lens)} in ${scope}. Every finding needs file (+line if possible) and concrete evidence.${seedLine}${doctrineLine}\n` +
      `Already known (do NOT re-report): ${[...seen].join('; ') || 'none yet'}`,
      // KEEP IN SYNC — see routing-doctrine skill
      { agentType: 'orchestra:analyst', effort: 'medium', schema: FINDINGS_SCHEMA, label: `find:${lens}`, phase: 'Hunt' }
    )
  ))
  const roundFailures = []
  huntResults.forEach((r, i) => {
    const why = lensFailure(r)
    if (why) roundFailures.push({ round: rounds, lens: LENSES[i], reason: why })
  })
  failedLenses.push(...roundFailures)
  if (huntResults.every((r) => r === null)) { dry = 0; break } // every finder died — coverage unknown, fail closed (not exhaustive)
  // Fail-closed on malformed finder payloads (loose runtime, schema skipped):
  // a non-object result or one without a findings array would crash flatMap,
  // and a finding without a string file AND title would key as
  // "undefined|undefined" in dedup — silently collapsing distinct findings.
  // Drop malformed shapes before they reach keyOf/verification.
  const found = huntResults
    .filter((r) => r !== null && typeof r === 'object' && Array.isArray(r.findings))
    .flatMap((r) => r.findings)
    .filter(wellFormedFinding)

  const fresh = []
  for (const f of found) {
    const k = keyOf(f)
    if (!seen.has(k)) { seen.add(k); fresh.push(f) }
  }
  // A round is DRY only if every lens returned a well-formed result and none
  // found anything new. Any dead/malformed lens makes the round "unknown": it
  // neither counts as dry nor survives as part of a dry streak (dry resets),
  // so exhaustive requires two consecutive rounds where EVERY lens actually ran.
  if (roundFailures.length > 0) {
    log(`round ${rounds}: lens(es) failed — ${roundFailures.map((f) => `${f.lens}: ${f.reason}`).join('; ')} — round is unknown, not dry`)
    dry = 0
  } else if (fresh.length === 0) dry++
  else dry = 0
  if (fresh.length === 0) continue

  const toVerify = fresh.slice(0, VERIFY_CAP)
  for (const f of fresh.slice(VERIFY_CAP)) {
    log(`verify cap: deferring "${f.title}"`)
    suspected.push({ ...f, reason: 'verify cap — not verified this round' })
  }

  phase('Verify')
  await parallel(toVerify.map((f) => async () => {
    const n = ++verifyIdx
    const votes = await parallel([
      () => agent(
        `Try to prove this finding is a FALSE POSITIVE. Default to refuted=true when uncertain.${doctrineLine}\n${JSON.stringify(f)}`,
        // KEEP IN SYNC — see routing-doctrine skill
        { agentType: 'orchestra:judge', effort: 'high', schema: VERDICT_SCHEMA, label: `refute:${n}`, phase: 'Verify' }
      ),
      () => agent(
        `Try to REPRODUCE this finding from its evidence (run commands, read the cited lines). refuted=true if it does not reproduce.${doctrineLine}\n${JSON.stringify(f)}`,
        { agentType: 'orchestra:judge', effort: 'high', schema: VERDICT_SCHEMA, label: `repro:${n}`, phase: 'Verify' }
      ),
    ])
    const present = votes.filter(Boolean)
    // Confirmed requires every present verdict to explicitly say refuted === false —
    // a malformed/missing `refuted` (loose runtime) must never count as a pass.
    if (present.length < 2) suspected.push({ ...f, votes, reason: 'fewer than 2 verdicts (fail-closed)' })
    else if (present.every((v) => v.refuted === true)) refutedTrail.push({ ...f, votes })
    else if (present.every((v) => v.refuted === false)) confirmed.push({ ...f, votes })
    else suspected.push({ ...f, votes, reason: 'inconclusive verdict (split or malformed)' })
  }))
}
exhaustive = dry >= 2
return { runId, confirmed, suspected, refutedTrail, rounds, exhaustive, coverage: { failedLenses } }

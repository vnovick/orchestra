export const meta = {
  name: 'orchestra-conductor',
  description: 'General-purpose orchestration: triage → route → execute → verify → gap loop → synthesize',
  phases: [
    { title: 'Triage', detail: 'planner decomposes the task into a typed subtask graph' },
    { title: 'Execute', detail: 'route each subtask to its tier; writes in isolated worktrees' },
    { title: 'Verify', detail: 'fail-closed adversarial verification with deterministic gates' },
    { title: 'Synthesize', detail: 'merge verified results into the final report' },
  ],
}

// --- input (args may arrive as a JSON string — known Workflow footgun) ------
let input
if (typeof args === 'string') {
  try {
    input = JSON.parse(args)
  } catch (e) {
    return {
      runId: 'unlabeled', task: '', error: `invalid args (not JSON): ${e.message}`,
      results: {}, coverage: { rounds: 0, exhaustive: false },
    }
  }
} else {
  input = args ?? {}
}
if (!input.task) throw new Error('orchestra-conductor: args.task is required')
const task = input.task
// runId is REQUIRED — the engine cannot generate entropy (deterministic
// runtime: no Date.now()/Math.random()), and a defaulted id would let parallel
// runs silently clobber the same .orchestra/runs/<id>/ directory.
if (typeof input.runId !== 'string' || input.runId.trim() === '') {
  return {
    runId: '', task, error: 'args.runId is required — engines cannot generate entropy; a defaulted runId would let parallel runs clobber the same .orchestra/runs/ directory',
    results: {}, coverage: { rounds: 0, exhaustive: false },
  }
}
const allowWrite = input.write === true
const maxRounds = input.maxRounds ?? 2
const runId = input.runId
const priorRuns = Array.isArray(input.priorRuns) ? input.priorRuns : []
const seeds = Array.isArray(input.seeds) ? input.seeds : []
const gates = Array.isArray(input.gates) ? input.gates : []
// Optional per-worktree hydration command (monorepos: a fresh `git worktree` has no
// node_modules / generated files, so gates can't run there until deps are installed).
// Empty string = no setup needed (self-contained repo).
const worktreeSetup = typeof input.worktreeSetup === 'string' ? input.worktreeSetup.trim() : ''
const BUDGET_FLOOR = 50_000

// --- routing table — KEEP IN SYNC — see routing-doctrine skill --------------
const ROUTING_TABLE = {
  search:         { agentType: 'orchestra:scout',      effort: 'low' },
  analysis:       { agentType: 'orchestra:analyst',    effort: 'medium' },
  implementation: { agentType: 'orchestra:coder',      effort: 'medium', isolation: 'worktree' },
  judgment:       { agentType: 'orchestra:judge',      effort: 'high' },
  synthesis:      { agentType: 'orchestra:synthesist', effort: 'high' },
}
const CLASSES = Object.keys(ROUTING_TABLE)

const TRIAGE_SCHEMA = {
  type: 'object', required: ['subtasks'], additionalProperties: false,
  properties: {
    subtasks: {
      type: 'array', maxItems: 20,
      items: {
        type: 'object',
        required: ['id', 'class', 'prompt', 'dependsOn', 'writeIntent', 'verify'],
        additionalProperties: false,
        properties: {
          id: { type: 'string' },
          class: { type: 'string', enum: CLASSES },
          prompt: { type: 'string' },
          dependsOn: { type: 'array', items: { type: 'string' } },
          writeIntent: { type: 'boolean' },
          verify: { type: 'boolean' },
        },
      },
    },
  },
}
const VERDICT_SCHEMA = {
  type: 'object', required: ['refuted', 'reason'], additionalProperties: false,
  properties: { refuted: { type: 'boolean' }, reason: { type: 'string' } },
}

// --- placeholder scanner — KEEP IN SYNC — see scripts/placeholder-scan.mjs ---
// PLACEHOLDER_PATTERNS_SYNC_START
const PLACEHOLDER_PATTERNS = [
  ['todo-marker', /\b(?:TODO|FIXME|XXX|HACK)\b/],
  ['not-implemented', /not[ _-]?implemented/i],
  ['skipped-test', /\b(?:it|test|describe)\.skip\s*\(|\bxit\s*\(|\bxdescribe\s*\(|\bt\.Skip\s*\(/],
  ['stub-throw', /throw new Error\(\s*['"`](?:not implemented|stub|todo)/i],
]
// PLACEHOLDER_PATTERNS_SYNC_END
const scanPlaceholders = (text) => PLACEHOLDER_PATTERNS.filter(([, re]) => re.test(text)).map(([name]) => name)

const CHECK = { type: 'string', enum: ['pass', 'fail', 'unknown'] }
const IMPL_VERDICT_SCHEMA = {
  type: 'object', required: ['refuted', 'reason', 'checks'], additionalProperties: false,
  properties: {
    refuted: { type: 'boolean' }, reason: { type: 'string' },
    checks: {
      type: 'object', required: ['truth', 'artifact', 'wiring'], additionalProperties: false,
      properties: { truth: CHECK, artifact: CHECK, wiring: CHECK },
    },
  },
}

const budgetLow = () => budget.total !== null && budget.remaining() < BUDGET_FLOOR
const contextBlock =
  (priorRuns.length ? `\nPrior run reports (read them first): ${priorRuns.join(', ')}` : '') +
  (seeds.length ? `\nDeterministic seed output (recon, not evidence): ${seeds.join(', ')}` : '')

// --- triage (fail-closed: two attempts, then abort — never run a wrong plan)
phase('Triage')
let triage = null
for (let attempt = 1; attempt <= 2 && !triage; attempt++) {
  const plan = await agent(
    `Decompose this task into typed subtasks per your triage contract.\nTask: ${task}\n` +
    `Write mode: ${allowWrite ? 'ON — implementation subtasks allowed' : 'OFF — propose only'}.${contextBlock}\n` +
    `Also read .orchestra/lessons.md if it exists — approved lessons inform decomposition only. Do not re-propose refuted items, but a lesson never suppresses a subtask the task's own evidence warrants; verification stays with the judge, not the lessons file.`,
    { agentType: 'orchestra:planner', effort: 'high', schema: TRIAGE_SCHEMA, label: 'triage', phase: 'Triage' }
  )
  // A loose runtime can skip the schema and hand back a payload without a
  // subtasks array — a malformed plan is a FAILED attempt (fail-closed), same
  // as a dead planner; it must never reach normalize/executeQueue.
  triage = plan !== null && plan !== undefined && Array.isArray(plan.subtasks) ? plan : null
}
if (!triage) {
  return { runId, task, error: 'triage failed twice — aborting rather than executing a wrong plan', results: {}, coverage: { rounds: 0, exhaustive: false } }
}

// --- normalization + routing -------------------------------------------------
function normalize(st) {
  let cls = CLASSES.includes(st.class) ? st.class : 'analysis'
  let prompt = st.prompt
  if (cls === 'implementation' && !allowWrite) {
    cls = 'analysis'
    prompt = `PROPOSE (do not implement — write mode disabled): ${st.prompt}`
  }
  return { ...st, class: cls, prompt }
}

const results = {}
const blocked = (st, reason) => ({ id: st.id, class: st.class, status: 'blocked', reason })

function verdictToRecord(st, output, verdict) {
  if (verdict === null || verdict === undefined) {
    return { id: st.id, class: st.class, status: 'unverified', output, reason: 'verifier died (fail-closed)' }
  }
  // Only an explicit boolean decides — a loose runtime can hand back a verdict
  // missing/mistyping `refuted`; treat that as unverified, never confirmed.
  if (typeof verdict.refuted !== 'boolean') {
    return { id: st.id, class: st.class, status: 'unverified', output, reason: 'verdict malformed (schema not enforced) — fail-closed', verdict }
  }
  if (verdict.refuted) return { id: st.id, class: st.class, status: 'refuted', output, reason: verdict.reason, verdict }
  return { id: st.id, class: st.class, status: 'confirmed', output, verdict }
}

async function runSubtask(st) {
  const r = ROUTING_TABLE[st.class]
  log(`route: ${st.id} [${st.class}] → ${r.agentType} (effort ${r.effort}${r.isolation ? ', worktree' : ''})`)
  const opts = { agentType: r.agentType, effort: r.effort, label: `${st.class}:${st.id}`, phase: 'Execute' }
  if (r.isolation) opts.isolation = r.isolation
  const gateLine = gates.length ? `\nGate commands for verification evidence: ${gates.join(' && ')}` : ''
  const setupLine = r.isolation && worktreeSetup
    ? `\nYour worktree is a fresh checkout with no installed dependencies or generated files — run this setup command first so the gates can execute: ${worktreeSetup}. If setup fails, the gates cannot verify the change: say so and report unverified, never confirmed.`
    : ''
  const output = await agent(`${st.prompt}${gateLine}${setupLine}${contextBlock}`, opts)
  if (output === null) { results[st.id] = { id: st.id, class: st.class, status: 'unverified', reason: 'agent died' }; return }

  if (st.class === 'implementation') {
    // Deterministic pre-judge gate: stub markers in the coder's own report
    // refute immediately — no judge spent on work that self-reports gaps.
    const reportText = typeof output === 'string' ? output : JSON.stringify(output)
    const stubs = scanPlaceholders(reportText)
    if (stubs.length > 0) {
      results[st.id] = {
        id: st.id, class: st.class, status: 'refuted', output,
        reason: `placeholder scan: ${stubs.join(', ')} in coder report (deterministic pre-judge gate)`,
        verdict: { refuted: true, reason: 'placeholder scan', scanner: true },
      }
      return
    }
    const verdict = await agent(
      `Adversarially verify this implemented change. Try to break it. Run the gates and quote output.\n` +
      (worktreeSetup ? `The change is in a fresh worktree — run \`${worktreeSetup}\` before the gates so they can execute; if setup or any gate cannot run, the truth check is "unknown", never "pass".\n` : '') +
      `Report each triad check: truth = the claimed behavior demonstrably holds (quoted gate/command output); ` +
      `artifact = the claimed files exist with non-trivial content; ` +
      `wiring = the change is actually connected (imported/called/registered, not orphaned). ` +
      `Anything you cannot positively establish is "unknown" — never round up.\n` +
      `Subtask: ${st.prompt}\nGates: ${gates.join(' && ') || 'discover from the repo (package.json scripts or equivalent)'}\n` +
      `Coder report:\n${reportText}`,
      { agentType: 'orchestra:judge', effort: 'high', schema: IMPL_VERDICT_SCHEMA, label: `judge:${st.id}`, phase: 'Verify' }
    )
    // Belt: an implementation verdict requires the well-formed truth/artifact/wiring
    // triad to confirm. A loose runtime can hand back a verdict that skips the schema
    // entirely — that must never round up to confirmed (fail-closed, not fail-open).
    if (verdict !== null && verdict !== undefined && typeof verdict.refuted === 'boolean' && verdict.refuted === false) {
      const checks = verdict.checks
      if (checks !== null && typeof checks === 'object' && !Array.isArray(checks)) {
        const bad = ['truth', 'artifact', 'wiring'].filter((k) => checks[k] !== 'pass')
        if (bad.length > 0) {
          results[st.id] = {
            id: st.id, class: st.class, status: 'refuted', output,
            reason: `triad check failed: ${bad.join(', ')} (engine belt — non-pass checks refute)`,
            verdict,
          }
        } else {
          results[st.id] = { id: st.id, class: st.class, status: 'confirmed', output, verdict }
        }
      } else {
        results[st.id] = {
          id: st.id, class: st.class, status: 'unverified', output,
          reason: 'implementation verdict missing the truth/artifact/wiring triad (schema not enforced) — fail-closed',
          verdict,
        }
      }
      return
    }
    results[st.id] = verdictToRecord(st, output, verdict)
  } else if (st.verify) {
    const verdict = await agent(
      `Adversarially verify this claim/finding — try to prove it is a false positive. Default to refuted when uncertain.\n` +
      `Subtask: ${st.prompt}\nOutput to verify:\n${typeof output === 'string' ? output : JSON.stringify(output)}`,
      { agentType: 'orchestra:judge', effort: 'high', schema: VERDICT_SCHEMA, label: `refute:${st.id}`, phase: 'Verify' }
    )
    results[st.id] = verdictToRecord(st, output, verdict)
  } else {
    results[st.id] = { id: st.id, class: st.class, status: 'unverified', output, reason: 'verification waived by triage', waived: true }
  }
}

// --- wave scheduler with D4 fail-safe ---------------------------------------
async function executeQueue(queue) {
  const pending = new Map(queue.map((s) => [s.id, s]))
  const depState = (id) => {
    if (pending.has(id)) return 'pending'
    const r = results[id]
    if (!r) return 'unknown'
    // A deliberate triage waiver isn't a failure — the dependent's own verification
    // covers the chain, so waived results stay usable for scheduling dependents.
    return r.status === 'confirmed' || r.waived === true ? 'usable' : 'dead'
  }
  while (pending.size > 0) {
    if (budgetLow()) {
      for (const s of pending.values()) results[s.id] = blocked(s, 'budget floor reached')
      return false
    }
    for (const s of [...pending.values()]) {
      if (s.dependsOn.some((d) => depState(d) === 'unknown' || depState(d) === 'dead')) {
        results[s.id] = blocked(s, 'dependency unmet (fail-safe: ambiguous or failed prerequisite)')
        pending.delete(s.id)
      }
    }
    const ready = [...pending.values()].filter((s) => s.dependsOn.every((d) => depState(d) === 'usable'))
    if (ready.length === 0) {
      for (const s of pending.values()) results[s.id] = blocked(s, 'unresolvable dependencies (cycle)')
      return true
    }
    for (const s of ready) pending.delete(s.id)
    await parallel(ready.map((s) => () => runSubtask(s)))
  }
  return true
}

// --- rounds + gap loop (Task 5 extends here) ---------------------------------
let rounds = 0
let exhaustive = false
let queue = triage.subtasks.map(normalize)
while (true) {
  rounds++
  const ok = await executeQueue(queue)
  if (!ok || budgetLow() || rounds >= maxRounds) break
  const gap = await agent(
    `Gap-check: compare these results against the original task; return ONLY genuinely new subtasks (empty list if complete).\n` +
    `Task: ${task}\nResults so far:\n${JSON.stringify(Object.values(results))}`,
    { agentType: 'orchestra:planner', effort: 'high', schema: TRIAGE_SCHEMA, label: 'gap-check', phase: 'Triage' }
  )
  if (gap === null || gap === undefined) break // gap-check died: unknown coverage → exhaustive stays false
  // A malformed gap payload (no subtasks array — schema not enforced by a
  // loose runtime) is indistinguishable from a dead gap-check: coverage is
  // unknown, so exhaustive stays false (fail-closed), never a crash.
  if (!Array.isArray(gap.subtasks)) break
  const fresh = gap.subtasks.filter((s) => !results[s.id]).map(normalize)
  // A gap-check that comes back empty is itself a round of coverage work —
  // it's the confirmatory pass that established exhaustiveness, not a no-op.
  if (fresh.length === 0) { rounds++; exhaustive = true; break }
  queue = fresh
}

// --- synthesize ---------------------------------------------------------------
phase('Synthesize')
const summary = { runId, task, results, coverage: { rounds, exhaustive } }
const report = await agent(
  `Synthesize the final report per your contract (confirmed / unverified / refuted / blocked strictly separated; state uncovered scope).\n${JSON.stringify(summary)}`,
  { agentType: 'orchestra:synthesist', effort: 'high', label: 'synthesize', phase: 'Synthesize' }
)
return { ...summary, report: report ?? 'SYNTHESIS FAILED — treat run as incomplete; raw results are in `results` (fail-closed)' }

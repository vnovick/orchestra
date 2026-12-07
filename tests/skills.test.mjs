import { describe, it, expect } from 'vitest'
import { readFile } from 'node:fs/promises'

const read = (p) => readFile(new URL(`../${p}`, import.meta.url), 'utf8')

describe('skills', () => {
  it('both skills exist with frontmatter name + description', async () => {
    for (const s of ['verify-before-done', 'routing-doctrine']) {
      const src = await read(`plugins/orchestra/skills/${s}/SKILL.md`)
      expect(src).toMatch(new RegExp(`^---\\n[\\s\\S]*name: ${s}\\n`))
      expect(src).toMatch(/description: .{40,}/)
    }
  })
  it('verify-before-done carries the gate arm-check contract (F3 validated gates)', async () => {
    const src = await read('plugins/orchestra/skills/verify-before-done/SKILL.md')
    expect(src).toMatch(/description: ".{40,}"/)                    // frontmatter description stays quoted (YAML fix)
    expect(src).toMatch(/known-bad/i)
    expect(src).toMatch(/unarmed/i)
  })
  it('routing-doctrine table matches the engines (sync guard)', async () => {
    const doctrine = await read('plugins/orchestra/skills/routing-doctrine/SKILL.md')
    const conductor = await read('plugins/orchestra/workflows/conductor.js')
    const bugHunt = await read('plugins/orchestra/workflows/bug-hunt.js')
    const expected = [
      ['search', 'orchestra:scout', 'low'],
      ['analysis', 'orchestra:analyst', 'medium'],
      ['implementation', 'orchestra:coder', 'medium'],
      ['judgment', 'orchestra:judge', 'high'],
      ['synthesis', 'orchestra:synthesist', 'high'],
    ]
    for (const [cls, agentType, effort] of expected) {
      expect(doctrine).toMatch(new RegExp(`${cls}.*${agentType}.*${effort}`))
      expect(conductor).toMatch(new RegExp(`${cls}:\\s*\\{ agentType: '${agentType}',\\s*effort: '${effort}'`))
    }
    expect(doctrine).toMatch(/implementation.*worktree/)
    // bug-hunt.js is a third copy of the routing subset it uses — must stay in sync too
    expect(bugHunt).toMatch(/agentType: 'orchestra:analyst',\s*effort: 'medium'/)
    expect(bugHunt).toMatch(/agentType: 'orchestra:judge',\s*effort: 'high'/)
    expect(bugHunt).toMatch(/KEEP IN SYNC/)
  })
  it('adapter routing tables (Cursor doctrine, Pi TIERS) match the canonical tiers', async () => {
    // Canonical values from plugins/orchestra/skills/routing-doctrine/SKILL.md (guarded
    // against the engines by the sync test above): family/effort per tier, plus the
    // concrete Anthropic model ids the adapters pin or suggest.
    const tiers = {
      scout:      { family: 'haiku',  effort: 'low',    id: 'claude-haiku-4-5' },
      analyst:    { family: 'sonnet', effort: 'medium', id: 'claude-sonnet-5' },
      coder:      { family: 'sonnet', effort: 'medium', id: 'claude-sonnet-5' },
      planner:    { family: 'opus',   effort: 'high',   id: 'claude-opus-4-8' },
      judge:      { family: 'opus',   effort: 'high',   id: 'claude-opus-4-8' },
      synthesist: { family: 'opus',   effort: 'high',   id: 'claude-opus-4-8' },
    }

    const cursorDoctrine = await read('plugins/orchestra/adapters/cursor/skills/routing-doctrine/SKILL.md')
    const piSrc = await read('plugins/orchestra/adapters/pi/orchestra.ts')
    for (const [tier, { family, effort, id }] of Object.entries(tiers)) {
      // Cursor routing-doctrine table row: | <class> | <tier> | <family> / <effort> | ... |
      expect(cursorDoctrine, `cursor routing-doctrine row for ${tier}`)
        .toMatch(new RegExp(`\\|\\s*${tier}\\s*\\|\\s*${family} / ${effort}\\s*\\|`))
      // Pi TIERS map pins the concrete model id per tier.
      expect(piSrc, `pi TIERS entry for ${tier}`)
        .toMatch(new RegExp(`${tier}: \\{ provider: "anthropic", id: "${id}"`))
      // Cursor agents can't pin models; their descriptions carry the suggested id instead.
      const agent = await read(`plugins/orchestra/adapters/cursor/agents/${tier}.md`)
      expect(agent, `cursor ${tier} agent suggested model`).toContain(`Suggested model: ${id}`)
    }
  })
  it('conduct skill carries the load-bearing contracts', async () => {
    const src = await read('plugins/orchestra/skills/conduct/SKILL.md')
    expect(src).toMatch(/name: conduct/)
    expect(src).toMatch(/\.\.\/\.\.\/workflows\/conductor\.js/)   // scriptPath resolution
    expect(src).toMatch(/\.\.\/\.\.\/workflows\/bug-hunt\.js/)
    expect(src).toMatch(/runId, priorRuns, seeds, gates/)          // engine args contract
    expect(src).toMatch(/NEVER commit, push, or merge/i)           // write-safety
    expect(src).toMatch(/lessons-pending\.md/)                     // fail-safe lessons queue
    expect(src).toMatch(/approve \/ edit \/ reject/)               // approval flow
    expect(src).toMatch(/resumeFromRunId/)
    expect(src).toMatch(/--no-workflows/)                          // inline escape hatch + unavailability fallback
    expect(src).toMatch(/The Workflow tool is async/)              // async launch contract (task id now, result later)
    expect(src).toMatch(/task-completion event/)
    expect(src).toMatch(/approval prompt/)                         // per-run permission card
    expect(src).toMatch(/baseline/i)                               // gate baselining before work
    expect(src).toMatch(/gatesValidated/)                          // gate arm-check cache (F3 validated gates)
    expect(src).toMatch(/armed/)
    expect(src).toMatch(/known-bad/i)
    expect(src).toMatch(/deviation:/)                               // fifth lesson type (F1 recorded deviations)
    expect(src).toMatch(/dont-retry-unless/)                         // conditional re-proposal clause on refuted entries
    expect(src).toMatch(/superpowers:brainstorming/)               // reuse the real skill when installed
    expect(src).toMatch(/superpowers:writing-plans/)
    expect(src).toMatch(/built-in design procedure/i)              // condensed fallback + warning
    expect(src).toMatch(/design phase/i)
    expect(src).toMatch(/write mode/i)                             // design gated on write mode
    expect(src).toMatch(/trivial change/)                          // triviality skip
    expect(src).toMatch(/spec\.md/)
    expect(src).toMatch(/plan\.md/)
    expect(src).toMatch(/against the plan/i)                       // plan feeds triage
    expect(src).toMatch(/assumption/i)                             // non-interactive stated assumptions
  })
  it('analyze skill carries the audit contracts', async () => {
    const src = await read('plugins/orchestra/skills/analyze/SKILL.md')
    expect(src).toMatch(/name: analyze/)
    expect(src).toMatch(/description: ".{40,}"/)            // quoted (YAML colon hazard)
    for (const dim of ['source-of-truth quality', 'gate health', 'verification fit',
                       'routing fit', 'agentic components', 'run hygiene']) {
      expect(src).toContain(dim)
    }
    expect(src).toMatch(/500 commits/)                      // git-signal cost cap
    expect(src).toMatch(/MUST carry evidence/)              // evidence rule
    expect(src).toMatch(/refuted/i)                         // refuted section, never silent
    expect(src).toMatch(/analysis-pending\.md/)             // non-interactive fail-safe
    expect(src).toMatch(/approve \/ edit \/ reject/)        // approval walk
    expect(src).toMatch(/NEVER commit, push, or merge/i)    // write safety
    expect(src).toMatch(/config\.json/)                     // bucket B target
    expect(src).toMatch(/\.claude\//)                       // bucket A target
    const conduct = await read('plugins/orchestra/skills/conduct/SKILL.md')
    expect(conduct).toMatch(/orchestra:analyze/)            // conduct routes harness-shaped tasks here
  })
  it('runId step carries a pid suffix so same-second parallel sessions cannot collide', async () => {
    for (const s of ['conduct', 'analyze']) {
      const src = await read(`plugins/orchestra/skills/${s}/SKILL.md`)
      expect(src).toMatch(/date \+%Y%m%d-%H%M%S[^`]*\$\$/)
    }
  })
  it('init is structure-aware and harness-aware with one-approval plan', async () => {
    const init = await read('plugins/orchestra/commands/init.md')
    expect(init).toMatch(/config\.json/)
    expect(init).toMatch(/[Nn]ever overwrite/)
    expect(init).toMatch(/gatesValidated/)                         // gate arm-check cache survives the rewrite
    expect(init).toMatch(/[Ii]nventory/)                           // phase 1
    expect(init).toMatch(/approv/i)                                // one-approval plan
    expect(init).toMatch(/init-pending\.md/)                       // non-interactive fail-safe
    expect(init).toMatch(/orchestra-<name>/)                       // collision namespacing
    expect(init).toMatch(/deviation/)                              // lessons.md header includes deviation type
    for (const h of ['Codex', 'Cursor', 'Antigravity', 'Pi', 'OpenCode']) {
      expect(init).toContain(h)                                    // harness detection targets
    }
  })
  it('verify-before-done carries the itervox evidence lessons (can-fail, tree-bound, read-only verifier)', async () => {
    const src = await read('plugins/orchestra/skills/verify-before-done/SKILL.md')
    expect(src).toMatch(/evidence only if it can fail/i)
    expect(src).toMatch(/fail on the merge base/i)
    expect(src).toMatch(/binds to the tree/i)
    expect(src).toMatch(/git status --porcelain/)
    expect(src).toMatch(/read-only/i)
    expect(src).toMatch(/counts as a block/i)
  })
  it('review-pr carries the lane, check-the-checks, and fail-closed review contracts', async () => {
    const src = await read('plugins/orchestra/skills/review-pr/SKILL.md')
    expect(src).toMatch(/^---\nname: review-pr\n/)
    expect(src).toMatch(/description: ".{40,}"/)
    for (const lane of ['auto', 'second-opinion', 'human']) expect(src).toContain(`**${lane}**`)
    expect(src).toMatch(/most sensitive file decides/i)
    expect(src).toMatch(/never by a name heuristic/i)
    expect(src).toMatch(/continue-on-error/)
    expect(src).toMatch(/git rev-parse HEAD/)                    // tamper check
    expect(src).toMatch(/any-block/)                            // quorum
    expect(src).toMatch(/fail on the merge base/i)
    expect(src).toMatch(/breaking change/i)
    expect(src).toMatch(/refuted:/)                             // lessons feed review
    expect(src).toMatch(/NEVER commit, push, or merge/)
  })
  it('goal-loop carries the round protocol and termination rule', async () => {
    const src = await read('plugins/orchestra/skills/goal-loop/SKILL.md')
    expect(src).toMatch(/^---\nname: goal-loop\n/)
    expect(src).toMatch(/description: ".{40,}"/)
    expect(src).toMatch(/Round 0/)
    expect(src).toMatch(/zero\*\* new gaps/)
    expect(src).toMatch(/requires another round/)
    expect(src).toMatch(/refutedTrail/)
    expect(src).toMatch(/exhaustive: false/)
  })
  it('conduct feeds refuted lessons to bug-hunt as falsePositives', async () => {
    const src = await read('plugins/orchestra/skills/conduct/SKILL.md')
    expect(src).toMatch(/falsePositives/)
    expect(src).toMatch(/refuted:/)
  })
})

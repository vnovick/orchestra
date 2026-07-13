#!/usr/bin/env node
// Generates plugins/orchestra/SOUL.md from the agent registry. Deterministic —
// no dates, no randomness — so tests/soul.test.mjs can byte-lock it.
// Usage: node generate-soul.mjs                    # writes SOUL.md
//        node generate-soul.mjs --check            # prints to stdout (drift guard)
//        node generate-soul.mjs --check <agentsDir> # alternate registry (tests)
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const argv = process.argv.slice(2)
const agentsDir = argv.find((a) => !a.startsWith('--')) ?? join(here, '..', 'agents')
const soulPath = join(here, '..', 'SOUL.md')
const TIERS = ['scout', 'analyst', 'coder', 'planner', 'judge', 'synthesist']
const REQUIRED_FIELDS = ['persona_name', 'persona_traits', 'persona_voice', 'model', 'effort']

function fm(src, file) {
  const m = src.match(/^---\n([\s\S]*?)\n---\n/)
  if (!m) throw new Error(`generate-soul: no frontmatter block in ${file} — cannot derive the ensemble row`)
  const out = {}
  for (const line of m[1].split('\n')) {
    const i = line.indexOf(':')
    if (i > 0) out[line.slice(0, i).trim()] = line.slice(i + 1).trim()
  }
  return out
}

const rows = TIERS.map((tier) => {
  const file = join(agentsDir, `${tier}.md`)
  const f = fm(readFileSync(file, 'utf8'), file)
  // A missing persona/model field would render a literal "undefined" into
  // SOUL.md — fail loudly instead, naming the file and the field.
  for (const field of REQUIRED_FIELDS) {
    if (typeof f[field] !== 'string' || f[field].trim() === '') {
      throw new Error(`generate-soul: ${file} is missing frontmatter field "${field}" — refusing to render "undefined" into SOUL.md`)
    }
  }
  const writes = (f.tools ?? '') === '' ? 'yes' : 'no'
  return { tier, name: f.persona_name, model: f.model, effort: f.effort, writes, traits: f.persona_traits, voice: f.persona_voice }
})

const table = [
  '| Persona | Tier | Model / effort | Writes | Traits | Voice |',
  '|---|---|---|---|---|---|',
  ...rows.map((r) => `| **${r.name}** | ${r.tier} | ${r.model} / ${r.effort} | ${r.writes} | ${r.traits} | ${r.voice} |`),
].join('\n')

const soul = `# orchestra — the ensemble

> Generated from \`agents/*.md\` by \`scripts/generate-soul.mjs\`. Do not hand-edit; regenerate.

The big model plans and judges; cheap tiers execute; nothing lands unverified. orchestra doesn't replace the model's intelligence — it runs on it, and replaces discretionary orchestration habits with named, accountable roles. Same conductor, now with sheet music.

## The ensemble

${table}

## Constructive tension by design

The roles are set against each other on purpose. **Atlas** decomposes the work so the cheap tiers can execute it — a mis-scoped plan is unrecoverable downstream, so decomposition stays on the strongest tier. **Forge** writes the minimum that solves the task, in an isolated worktree, and never commits. **Crucible** tries to break what Forge built: the burden of proof is inverted, unknown is not pass, and a rubber stamp cannot round up. **Ledger** merges only what survived, keeping confirmed, unverified, refuted, and blocked strictly apart and never averaging dissent away. **Recon** and **Trace** feed the upper tiers facts and evidence, and say what they did not cover.

Names are not decoration: a named tier in a run report is auditable. "Crucible refuted the wiring check" is a claim a human can trace; "the judge said no" is not.
`

if (process.argv.includes('--check')) process.stdout.write(soul)
else writeFileSync(soulPath, soul)

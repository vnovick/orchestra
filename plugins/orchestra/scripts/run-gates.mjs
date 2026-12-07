#!/usr/bin/env node
// orchestra gate runner — deterministic exit-code evidence for implementation
// review. Runs each gate command sequentially in the current directory and
// prints JSON: {"gates":[{"command","exitCode","tail"}]}.
//
// Usage: node run-gates.mjs '<cmd>' ['<cmd>' ...]
//        node run-gates.mjs --file gates.json   (a JSON array of command
//                                                strings, or {"gates":[...]})
//        optional: --timeout <seconds> per gate (default 1800)
//
// Why a script and not "quote the output": the conductor engine cannot spawn
// processes, so a judge used to self-report "pass" from reading output. This
// turns the gate into exit codes the judge copies verbatim into its verdict's
// gateResults, and the engine refuses to confirm without them (pattern:
// itervox `referee run/verify` — exit codes decide, any error blocks).
//
// Fail-closed throughout: a command that cannot spawn, is killed by a signal,
// times out, or overflows the output buffer gets exitCode null (never 0).
// Exit status: 0 only if there was at least one gate and every gate exited 0;
// 1 if any gate failed or could not run; 2 if there was nothing to run (zero
// gates is inconclusive, not a pass) or the arguments were unusable.
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'

const TAIL_LINES = 20

function emit(gates, error) {
  process.stdout.write(JSON.stringify(error ? { gates, error } : { gates }, null, 2) + '\n')
}

function parseArgs(argv) {
  const commands = []
  let timeoutSec = 1800
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--file') {
      const path = argv[++i]
      if (!path) throw new Error('--file needs a path')
      const parsed = JSON.parse(readFileSync(path, 'utf8'))
      const list = Array.isArray(parsed) ? parsed : parsed?.gates
      if (!Array.isArray(list) || !list.every((c) => typeof c === 'string')) {
        throw new Error(`${path}: expected a JSON array of command strings (or {"gates":[...]})`)
      }
      commands.push(...list)
    } else if (a === '--timeout') {
      timeoutSec = Number(argv[++i])
      if (!Number.isFinite(timeoutSec) || timeoutSec <= 0) throw new Error('--timeout needs a positive number of seconds')
    } else {
      commands.push(a)
    }
  }
  return { commands: commands.map((c) => c.trim()).filter(Boolean), timeoutSec }
}

const tailOf = (text) => text.split(/\r?\n/).filter((l, i, arr) => !(i === arr.length - 1 && l === '')).slice(-TAIL_LINES).join('\n')

function runGate(command, timeoutSec) {
  const r = spawnSync(command, {
    shell: true, encoding: 'utf8', timeout: timeoutSec * 1000,
    maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
  })
  const output = `${r.stdout ?? ''}${r.stderr ?? ''}`
  // status is null when killed by a signal (incl. timeout); r.error is set when
  // spawn failed or the buffer overflowed. Either way: no exit code to trust.
  if (r.error || typeof r.status !== 'number') {
    const why = r.error ? `could not run: ${r.error.message}` : `killed by signal ${r.signal}`
    return { command, exitCode: null, tail: tailOf(`${output}\n[run-gates] ${why}`) }
  }
  return { command, exitCode: r.status, tail: tailOf(output) }
}

let parsed
try {
  parsed = parseArgs(process.argv.slice(2))
} catch (e) {
  emit([], `bad arguments: ${e.message}`)
  process.exit(2)
}
if (parsed.commands.length === 0) {
  emit([], 'no gate commands given — nothing checked is inconclusive, not a pass')
  process.exit(2)
}
const gates = parsed.commands.map((c) => runGate(c, parsed.timeoutSec))
emit(gates)
process.exit(gates.every((g) => g.exitCode === 0) ? 0 : 1)

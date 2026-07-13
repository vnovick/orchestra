// Minimal replica of the Claude Code Workflow runtime, for unit-testing engines.
// The real runtime wraps the script body (after the meta export) in an async
// function providing agent/parallel/pipeline/phase/log/workflow/args/budget —
// we do the same, with agent() delegated to a per-test stub.
import { readFile } from 'node:fs/promises'

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor

/**
 * @typedef {Object} ExtractMetaResult
 * @property {string} metaText
 * @property {number} bodyStart
 */

/**
 * @param {string} source
 * @returns {ExtractMetaResult}
 */
export function extractMeta(source) {
  const start = source.indexOf('export const meta')
  if (start === -1) throw new Error('workflow script has no `export const meta` block')
  const braceStart = source.indexOf('{', start)
  let depth = 0
  for (let i = braceStart; i < source.length; i++) {
    if (source[i] === '{') depth++
    else if (source[i] === '}' && --depth === 0) {
      return { metaText: source.slice(braceStart, i + 1), bodyStart: i + 1 }
    }
  }
  throw new Error('unbalanced meta block')
}

/**
 * @typedef {Object} RunWorkflowOptions
 * @property {Object} [args]
 * @property {(prompt: string, opts?: Object, index?: number) => any} [agentStub]
 * @property {Object} [budget]
 */

/**
 * @typedef {Object} RunWorkflowResult
 * @property {any} result
 * @property {Array<{prompt: string, opts: Object}>} calls
 */

/**
 * @param {string} path
 * @param {RunWorkflowOptions} [options]
 * @returns {Promise<RunWorkflowResult>}
 */
export async function runWorkflow(path, { args = {}, agentStub, budget } = {}) {
  if (typeof agentStub !== 'function') throw new Error('agentStub is required')
  const source = await readFile(path, 'utf8')
  const { bodyStart } = extractMeta(source)
  const body = source.slice(bodyStart)

  const calls = []
  const agent = async (prompt, opts = {}) => {
    calls.push({ prompt, opts })
    return agentStub(prompt, opts, calls.length - 1)
  }
  // Real runtime: a throwing thunk resolves to null; parallel never rejects.
  const parallel = (thunks) => Promise.all(thunks.map((t) => Promise.resolve().then(t).catch(() => null)))
  // Real runtime: per-item stage chain, no barrier; a throwing stage drops the item to null.
  const pipeline = (items, ...stages) =>
    Promise.all(items.map(async (item, i) => {
      let acc = item
      for (const stage of stages) {
        try { acc = await stage(acc, item, i) } catch { return null }
      }
      return acc
    }))
  const phase = () => {}
  const log = () => {}
  const workflow = async () => { throw new Error('nested workflow() not supported by test harness') }
  const budgetObj = budget ?? { total: null, spent: () => 0, remaining: () => Infinity }

  const fn = new AsyncFunction('agent', 'parallel', 'pipeline', 'phase', 'log', 'workflow', 'args', 'budget', body)
  const result = await fn(agent, parallel, pipeline, phase, log, workflow, args, budgetObj)
  return { result, calls }
}

#!/usr/bin/env node
// orchestra placeholder scanner — deterministic gate for implementation review.
// Scans files for stub/placeholder markers; exit 1 when findings exist.
// Usage: node placeholder-scan.mjs [file ...]
//   With no args: scans changed + untracked files (git diff --name-only HEAD
//   plus git ls-files --others --exclude-standard) in the current directory.
import { readFileSync, existsSync, statSync } from 'node:fs'
import { execFileSync } from 'node:child_process'

// KEEP IN SYNC — see workflows/conductor.js
// PLACEHOLDER_PATTERNS_SYNC_START
const PLACEHOLDER_PATTERNS = [
  ['todo-marker', /\b(?:TODO|FIXME|XXX|HACK)\b/],
  ['not-implemented', /not[ _-]?implemented/i],
  ['skipped-test', /\b(?:it|test|describe)\.skip\s*\(|\bxit\s*\(|\bxdescribe\s*\(|\bt\.Skip\s*\(/],
  ['stub-throw', /throw new Error\(\s*['"`](?:not implemented|stub|todo)/i],
]
// PLACEHOLDER_PATTERNS_SYNC_END

function targetFiles() {
  const argFiles = process.argv.slice(2)
  if (argFiles.length > 0) return argFiles
  // No-args mode enumerates targets via git. Scanned-nothing is NOT clean:
  // if enumeration fails (not a git repo) or yields no files, an empty-findings
  // exit 0 would be a false green a judge could read as "no placeholders".
  // Exit 2 — distinct from 0 (clean) and 1 (findings) — with an explicit error.
  let files = null
  try {
    const changed = execFileSync('git', ['diff', '--name-only', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    const untracked = execFileSync('git', ['ls-files', '--others', '--exclude-standard'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    files = [...new Set(`${changed}\n${untracked}`.split('\n').map((s) => s.trim()).filter(Boolean))]
  } catch {
    files = null
  }
  if (files === null || files.length === 0) {
    process.stdout.write(JSON.stringify({ error: 'no targets — git enumeration failed' }))
    process.exit(2)
  }
  return files
}

const findings = []
const skipped = []
for (const file of targetFiles()) {
  if (file.includes('node_modules/')) { skipped.push({ file, reason: 'node_modules' }); continue }
  if (!existsSync(file) || !statSync(file).isFile()) { skipped.push({ file, reason: 'missing or not a file' }); continue }
  let text
  try { text = readFileSync(file, 'utf8') } catch { skipped.push({ file, reason: 'unreadable' }); continue }
  if (text.includes('\0')) { skipped.push({ file, reason: 'binary' }); continue }
  const lines = text.split('\n')
  let inSyncBlock = false
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].includes('PLACEHOLDER_PATTERNS_SYNC_START')) { inSyncBlock = true; continue }
    if (lines[i].includes('PLACEHOLDER_PATTERNS_SYNC_END')) { inSyncBlock = false; continue }
    if (inSyncBlock) continue
    for (const [pattern, re] of PLACEHOLDER_PATTERNS) {
      if (re.test(lines[i])) findings.push({ file, line: i + 1, pattern, text: lines[i].trim().slice(0, 200) })
    }
  }
}

process.stdout.write(JSON.stringify({ findings, skipped }, null, 2))
process.exit(findings.length > 0 ? 1 : 0)

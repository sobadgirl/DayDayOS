#!/usr/bin/env node
/**
 * Generate BOTH Python and TypeScript ANTLR4 parsers from the single grammar:
 *   scripts/formula/DbaseFormula.g4
 *
 * Outputs:
 *   - plugin/dashboard/doc_store/formula_gen/   (Python 3 visitor + lexer/parser)
 *   - src/features/bases/formula-antlr/gen/     (TypeScript lexer/parser)
 */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const grammar = join(root, 'scripts/formula/DbaseFormula.g4')
const pyOut = join(root, 'plugin/dashboard/doc_store/formula_gen')
const tsOut = join(root, 'src/features/bases/formula-antlr/gen')

function findAntlrCmd() {
  for (const cand of ['antlr', 'antlr4', '/opt/homebrew/bin/antlr', '/opt/homebrew/bin/antlr4']) {
    const res = spawnSync(cand, [], { stdio: 'ignore' })
    if (res.status === 0 || res.status === 1) return cand
  }
  throw new Error('ANTLR4 CLI not found. Install via `brew install openjdk antlr`.')
}

const antlr = findAntlrCmd()
const env = { ...process.env }
if (existsSync('/opt/homebrew/opt/openjdk/bin')) {
  env.PATH = `/opt/homebrew/opt/openjdk/bin:${env.PATH ?? ''}`
  env.JAVA_HOME = env.JAVA_HOME || '/opt/homebrew/opt/openjdk'
}

rmSync(pyOut, { recursive: true, force: true })
rmSync(tsOut, { recursive: true, force: true })
mkdirSync(pyOut, { recursive: true })
mkdirSync(tsOut, { recursive: true })

for (const [label, args] of [
  ['Python', ['-Dlanguage=Python3', '-visitor', '-no-listener', '-Xexact-output-dir', '-o', pyOut, grammar]],
  ['TypeScript', ['-Dlanguage=TypeScript', '-no-listener', '-no-visitor', '-Xexact-output-dir', '-o', tsOut, grammar]],
]) {
  console.log(`Generating ${label} parser with ${antlr}...`)
  const res = spawnSync(antlr, args, { stdio: 'inherit', env })
  if (res.status !== 0) process.exit(res.status ?? 1)
}

// Make Python output a proper package.
writeFileSync(join(pyOut, '__init__.py'), '"""Generated ANTLR4 parser for DbaseFormula.g4. Do not edit manually."""\n')
console.log('Done:\n  Python:', pyOut, '\n  TypeScript:', tsOut)

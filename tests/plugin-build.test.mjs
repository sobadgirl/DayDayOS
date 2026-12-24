import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { shouldCopyPluginFile, stripFrontmatterId, stripIdsInDir } from '../scripts/plugin.mjs'

const tempDirs = []

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop(), { recursive: true, force: true })
  }
})

describe('scripts/plugin.mjs', () => {
  it('removes an id-only frontmatter block and one trailing newline', () => {
    const input = '---\n_id: 01MA4DG6S670H7G0\n---\n# Title\n\nBody mentions _id: 01JH8X3K7Q\n'
    expect(stripFrontmatterId(input)).toBe('# Title\n\nBody mentions _id: 01JH8X3K7Q\n')
  })

  it('preserves BOM, CRLF, comments, and other frontmatter keys while removing _id', () => {
    const input = '\uFEFF---\r\n# keep\r\nname: daydayos\r\n_id: "01MA4DG6S670H7G0"\r\nversion: 0.3.3\r\n---\r\n# Title\r\n'
    expect(stripFrontmatterId(input)).toBe('\uFEFF---\r\n# keep\r\nname: daydayos\r\nversion: 0.3.3\r\n---\r\n# Title\r\n')
  })

  it('removes BOM-prefixed id-only CRLF frontmatter cleanly', () => {
    const input = '\uFEFF---\r\n_id: 01MA4DG6S670H7G0\r\n---\r\n# Title\r\n'
    expect(stripFrontmatterId(input)).toBe('\uFEFF# Title\r\n')
  })

  it('handles id-only frontmatter with no trailing newline', () => {
    expect(stripFrontmatterId('---\n_id: 01MA4DG6S670H7G0\n---')).toBe('')
  })

  it('leaves body _id, indented _id, similarly named keys, and non-frontmatter untouched', () => {
    const bodyOnly = '# Title\n\n_id: 01MA4DG6S670H7G0\n'
    expect(stripFrontmatterId(bodyOnly)).toBe(bodyOnly)

    const otherKeys = '---\nproject_id: prj_1\nmeta:\n  _id: nested\n---\n# Title\n'
    expect(stripFrontmatterId(otherKeys)).toBe(otherKeys)

    const hrThenProse = '---\n\nParagraph text\n_id: not-frontmatter\n---\n'
    expect(stripFrontmatterId(hrThenProse)).toBe(hrThenProse)
  })

  it('filters doc-store cache files and Python bytecode when copying plugin assets', () => {
    expect(shouldCopyPluginFile('/repo/plugin/skills/daydayos/SKILL.md')).toBe(true)
    expect(shouldCopyPluginFile('/repo/plugin/skills/daydayos/references/doc-store.md')).toBe(true)
    expect(shouldCopyPluginFile('/repo/plugin/skills/daydayos/.files.jsonl')).toBe(false)
    expect(shouldCopyPluginFile('/repo/plugin/skills/daydayos/.index.jsonl')).toBe(false)
    expect(shouldCopyPluginFile('/repo/plugin/.files.index.jsonl')).toBe(false)
    expect(shouldCopyPluginFile('/repo/plugin/dashboard/doc_store/__pycache__')).toBe(false)
    expect(shouldCopyPluginFile('/repo/plugin/dashboard/doc_store/rules.pyc')).toBe(false)
    expect(shouldCopyPluginFile('/repo/plugin/skills/.DS_Store')).toBe(false)
  })

  it('strips _id recursively from markdown files under a directory and leaves other files alone', () => {
    const dir = mkdtempSync(join(tmpdir(), 'daydayos-plugin-build-'))
    tempDirs.push(dir)
    const nested = join(dir, 'daydayos/references')
    mkdirSync(nested, { recursive: true })
    const refMd = join(nested, 'profile-tags.md')
    const skillMd = join(dir, 'daydayos/SKILL.md')
    const md2 = join(nested, 'extra.markdown')
    const txt = join(nested, 'note.txt')

    writeFileSync(refMd, '---\n_id: 01MA4DG6S670H7G0\n---\n# Tags\n', 'utf8')
    writeFileSync(skillMd, '---\nname: daydayos\n---\n# Skill\n', 'utf8')
    writeFileSync(md2, '---\n_id: 01MA4DG6S9TECEZ0\n---\n# Extra\n', 'utf8')
    writeFileSync(txt, '---\n_id: 01KEEPME00000000\n---\n', 'utf8')

    expect(stripIdsInDir(dir)).toBe(2)
    expect(readFileSync(refMd, 'utf8')).toBe('# Tags\n')
    expect(readFileSync(skillMd, 'utf8')).toBe('---\nname: daydayos\n---\n# Skill\n')
    expect(readFileSync(md2, 'utf8')).toBe('# Extra\n')
    expect(readFileSync(txt, 'utf8')).toBe('---\n_id: 01KEEPME00000000\n---\n')
  })
})

import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { shouldCopyPluginFile, stripFrontmatterId, stripIdsInDir, syncSkillsToAgentsDir } from '../scripts/plugin.mjs'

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

  it('installs missing skill directories to agents skills dir without overwriting existing skills or symlinks', () => {
    const base = mkdtempSync(join(tmpdir(), 'daydayos-skill-sync-'))
    tempDirs.push(base)
    const sourceSkills = join(base, 'src-skills')
    const destSkills = join(base, 'home', '.agents', 'skills')
    const linkedSource = join(base, 'linked-skill-source')

    mkdirSync(join(sourceSkills, 'fresh-skill', 'references'), { recursive: true })
    mkdirSync(join(sourceSkills, 'daydayos'), { recursive: true })
    mkdirSync(join(sourceSkills, 'linked-skill'), { recursive: true })
    mkdirSync(linkedSource, { recursive: true })
    mkdirSync(join(destSkills, 'other-skill'), { recursive: true })
    mkdirSync(join(destSkills, 'daydayos'), { recursive: true })

    writeFileSync(join(sourceSkills, 'fresh-skill', 'SKILL.md'), '---\nname: fresh-skill\n---\n# Fresh\n', 'utf8')
    writeFileSync(join(sourceSkills, 'fresh-skill', '.files.jsonl'), '{}\n', 'utf8')
    writeFileSync(join(sourceSkills, 'fresh-skill', 'references', 'doc.md'), '---\n_id: 01MA4DG6S670H7G0\n---\n# Doc\n', 'utf8')
    writeFileSync(join(sourceSkills, 'daydayos', 'SKILL.md'), '---\nname: daydayos\n---\n# New\n', 'utf8')
    writeFileSync(join(sourceSkills, 'linked-skill', 'SKILL.md'), '# Should not overwrite\n', 'utf8')
    writeFileSync(join(linkedSource, 'SKILL.md'), '# External linked\n', 'utf8')
    writeFileSync(join(destSkills, 'other-skill', 'SKILL.md'), '# Keep me\n', 'utf8')
    writeFileSync(join(destSkills, 'daydayos', 'stale.md'), '# Keep existing\n', 'utf8')
    writeFileSync(join(destSkills, 'daydayos', '.stale-hidden'), 'keep\n', 'utf8')
    mkdirSync(join(destSkills, 'daydayos', 'stale-dir'), { recursive: true })
    writeFileSync(join(destSkills, 'daydayos', 'stale-dir', 'old.md'), '# Old\n', 'utf8')
    symlinkSync(linkedSource, join(destSkills, 'linked-skill'), process.platform === 'win32' ? 'junction' : 'dir')

    const dirInoBefore = statSync(join(destSkills, 'daydayos')).ino
    const result = syncSkillsToAgentsDir(sourceSkills, destSkills)
    expect(result.synced).toBe(1)
    expect(result.skipped.slice().sort()).toEqual(['daydayos', 'linked-skill'])
    // Missing skill is copied with cache files excluded and frontmatter _id stripped.
    expect(readFileSync(join(destSkills, 'fresh-skill', 'SKILL.md'), 'utf8')).toBe('---\nname: fresh-skill\n---\n# Fresh\n')
    expect(readFileSync(join(destSkills, 'fresh-skill', 'references', 'doc.md'), 'utf8')).toBe('# Doc\n')
    expect(existsSync(join(destSkills, 'fresh-skill', '.files.jsonl'))).toBe(false)
    // Existing skill directory, sibling skill, and symlinked skill are preserved untouched.
    expect(statSync(join(destSkills, 'daydayos')).ino).toBe(dirInoBefore)
    expect(existsSync(join(destSkills, 'daydayos', 'SKILL.md'))).toBe(false)
    expect(readFileSync(join(destSkills, 'daydayos', 'stale.md'), 'utf8')).toBe('# Keep existing\n')
    expect(readFileSync(join(destSkills, 'daydayos', '.stale-hidden'), 'utf8')).toBe('keep\n')
    expect(readFileSync(join(destSkills, 'daydayos', 'stale-dir', 'old.md'), 'utf8')).toBe('# Old\n')
    expect(readFileSync(join(destSkills, 'other-skill', 'SKILL.md'), 'utf8')).toBe('# Keep me\n')
    expect(readFileSync(join(linkedSource, 'SKILL.md'), 'utf8')).toBe('# External linked\n')
  })

  it('creates missing agents skills directory and returns zero when source is absent', () => {
    const base = mkdtempSync(join(tmpdir(), 'daydayos-skill-missing-'))
    tempDirs.push(base)
    const missingSrc = join(base, 'no-skills')
    const destSkills = join(base, 'nested', '.agents', 'skills')

    expect(syncSkillsToAgentsDir(missingSrc, destSkills)).toEqual({
      synced: 0,
      skipped: [],
      targetDir: destSkills,
    })

    mkdirSync(join(missingSrc, 'demo'), { recursive: true })
    writeFileSync(join(missingSrc, 'demo', 'SKILL.md'), '# Demo\n', 'utf8')
    const result = syncSkillsToAgentsDir(missingSrc, destSkills)
    expect(result.synced).toBe(1)
    expect(readFileSync(join(destSkills, 'demo', 'SKILL.md'), 'utf8')).toBe('# Demo\n')
  })
})

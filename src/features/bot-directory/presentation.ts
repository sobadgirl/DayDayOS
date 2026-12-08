/** Keep the user's role description; omit configuration-location boilerplate from cards only. */
export function botRoleDescription(description?: string): string {
  if (!description) return ''
  const text = description
    .replace(/(?:公司)?(?:岗位职责|角色说明|人格配置|配置文件)(?:详见|参见|见|位于|路径(?:为)?|[:：])\s*[`"']?(?:~[\\/]|\/(?!\/)|[A-Za-z]:[\\/])[^\s，。；;！？<>]+[`"']?[。.]?/gi, '')
    .replace(/(?:file:\/\/)?(?:~[\\/]|\/(?:Users|home|private|tmp|var|opt|etc|mnt|workspace|root)[\\/]|[A-Za-z]:[\\/])[^\s，。；;！？<>]+/gi, '')
  return text.split(/\r?\n/).map(line => line.trim()).filter(line => {
    if (!line) return false
    // A standalone path or a line introducing an implementation/configuration file
    // doesn't explain what this BOT can help with. Never rewrite the stored profile.
    if (/^(?:[`"']?)(?:~\/|\/|[A-Za-z]:[\\/])/.test(line)) return false
    if (/\b(?:SOUL\.md|ROLE\.md|AGENTS\.md|profile\.yaml|config\.yaml)\b/i.test(line)) return false
    if (/^(?:配置(?:文件)?(?:路径|目录)?|人格文件|profile\s*(?:path|directory)|configuration\s*(?:path|directory))\s*[:：]/i.test(line)) return false
    return true
  }).join(' ').replace(/\s+/g, ' ').trim()
}

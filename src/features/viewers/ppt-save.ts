import { strFromU8, unzipSync } from 'fflate'

export const PPTX_WRITE_LIMIT = 100 * 1024 ** 2

const mime = 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
const mainType = `${mime}.main+xml`
const maxXmlBytes = 4 * 1024 ** 2
const metadata = new Set(['[Content_Types].xml', '_rels/.rels', 'ppt/presentation.xml', 'ppt/_rels/presentation.xml.rels'])

function invalid(): never {
  throw new Error('内容不是有效的无宏 PPTX 文件，已停止保存。')
}

/** 仅核对包类型、演示主部件及宏标记。幻灯片、图片和其他附件不进入解压缓冲区。 */
function checkPackage(bytes: ArrayBuffer) {
  if (bytes.byteLength < 22 || new DataView(bytes).getUint32(0, true) !== 0x04034b50) invalid()
  const seen = new Set<string>()
  const files = unzipSync(new Uint8Array(bytes), { filter: ({ name, size, originalSize }) => {
    if (/^_xmlsignatures\//i.test(name)) invalid()
    if (/(^|[\\/])vba(?:Project(?:Signature)?|Data)\.(?:bin|xml)$/i.test(name)) invalid()
    if (!metadata.has(name)) return false
    if (seen.has(name) || originalSize > maxXmlBytes || size > maxXmlBytes) invalid()
    seen.add(name)
    return true
  } })
  const xml = (name: string) => {
    if (!files[name]) invalid()
    const text = strFromU8(files[name])
    if (/<!DOCTYPE/i.test(text)) invalid()
    const root = new DOMParser().parseFromString(text, 'application/xml').documentElement
    if (root.localName === 'parsererror') invalid()
    return root
  }

  const types = xml('[Content_Types].xml')
  if (types.localName !== 'Types' || types.namespaceURI !== 'http://schemas.openxmlformats.org/package/2006/content-types') invalid()
  let override: string | null = null, fallback: string | null = null
  for (const entry of types.children) {
    const type = entry.getAttribute('ContentType') ?? ''
    if (/macroEnabled|vba/i.test(type)) invalid()
    if (entry.localName === 'Override' && entry.getAttribute('PartName') === '/ppt/presentation.xml') override = type
    if (entry.localName === 'Default' && entry.getAttribute('Extension') === 'xml') fallback = type
  }
  if ((override ?? fallback) !== mainType) invalid()
  const main = Array.from(xml('_rels/.rels').children).filter(rel => rel.getAttribute('Type')?.endsWith('/officeDocument'))
  if (main.length !== 1 || main[0].getAttribute('TargetMode') === 'External'
    || !/^\/?ppt\/presentation\.xml$/.test(main[0].getAttribute('Target') ?? '')) invalid()
  const presentation = xml('ppt/presentation.xml')
  if (presentation.localName !== 'presentation' || !['http://schemas.openxmlformats.org/presentationml/2006/main',
    'http://purl.oclc.org/ooxml/presentationml/main'].includes(presentation.namespaceURI ?? '')) invalid()
  const rels = 'ppt/_rels/presentation.xml.rels'
  if (files[rels] && Array.from(xml(rels).children).some(rel => /\/vba/i.test(rel.getAttribute('Type') ?? ''))) invalid()
}

export function assertPptx(bytes: ArrayBuffer): void {
  if (!(bytes instanceof ArrayBuffer) || bytes.byteLength > PPTX_WRITE_LIMIT) invalid()
  try { checkPackage(bytes) } catch { invalid() }
}

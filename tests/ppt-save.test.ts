// @vitest-environment jsdom
import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { assertPptx } from '../src/features/viewers/ppt-save'

const mime = 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
const types = (entry: string) => strToU8(`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">${entry}</Types>`)
const main = (type: string) => types(`<Override PartName="/ppt/presentation.xml" ContentType="${type}"/>`)
const manifest = '[Content_Types].xml'
function deck(changes: Record<string, Uint8Array> = {}) {
  return zipSync({
    [manifest]: main(`${mime}.main+xml`),
    '_rels/.rels': strToU8('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/></Relationships>'),
    'ppt/presentation.xml': strToU8('<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:sldIdLst/></p:presentation>'),
    ...changes,
  }).buffer as ArrayBuffer
}

describe('PowerPoint 原件保存前校验', () => {
  it('接受有效的演示文稿', () => { expect(() => assertPptx(deck())).not.toThrow() })

  it('兼容 XML 默认类型声明，不解压超出元数据限制的媒体', () => {
    assertPptx(deck({
      [manifest]: types(`<Default Extension="xml" ContentType="${mime}.main+xml"/>`),
      'ppt/media/clip.mp4': new Uint8Array(5 * 1024 ** 2),
    }))
  })

  it.each([
    ['损坏的文件', () => new Uint8Array([80, 75, 3, 4]).buffer],
    ['普通 ZIP', () => zipSync({ 'readme.txt': strToU8('hello') }).buffer],
    ['错误的主文档', () => deck({ 'ppt/presentation.xml': strToU8('<workbook/>') })],
    ['不同的主部件', () => deck({ '_rels/.rels': strToU8('<Relationships/>') })],
    ['启用宏的类型', () => deck({ [manifest]: main('application/vnd.ms-powerpoint.presentation.macroEnabled.main+xml') })],
    ['签名文档', () => deck({ '_xmlsignatures/sig1.xml': new Uint8Array(2) })],
    ['隐藏的 VBA 文件', () => deck({ 'ppt/VBAProject.bin': new Uint8Array(2) })],
    ['VBA 关系', () => deck({ 'ppt/_rels/presentation.xml.rels': strToU8('<Relationships><Relationship Type="http://schemas.microsoft.com/office/2006/relationships/vbaProject" Target="custom.bin"/></Relationships>') })],
    ['过大的元数据', () => deck({ [manifest]: new Uint8Array(5 * 1024 ** 2) })],
  ] as const)('拒绝%s', (_kind, build) => {
    expect(() => assertPptx(build() as ArrayBuffer)).toThrow('无宏 PPTX')
  })
})

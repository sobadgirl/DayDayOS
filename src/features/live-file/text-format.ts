/**
 * 磁盘文本与编辑器文本之间的无损换算。
 *
 * - CRLF（Windows 常见）：编辑器内统一为 LF，写回时还原 CRLF，避免一次自动保存改掉整份文件的换行。
 * - 混合换行或单独的 CR：编辑器按 LF 分行，CR 作为字符原样保留，写回逐字节一致。
 * - UTF-8 BOM：编辑器内不显示，写回时补回。
 */
export type LineEnding = 'lf' | 'crlf' | 'mixed'
export type TextFormat = { lineEnding: LineEnding; bom: boolean }

const BOM = '﻿'

export function detectTextFormat(text: string): TextFormat {
  const bom = text.startsWith(BOM)
  if (!text.includes('\r')) return { lineEnding: 'lf', bom }
  const rest = text.replace(/\r\n/g, '')
  return { lineEnding: rest.includes('\r') || rest.includes('\n') ? 'mixed' : 'crlf', bom }
}

export function toEditorText(text: string, format: TextFormat) {
  const body = format.bom && text.startsWith(BOM) ? text.slice(1) : text
  return format.lineEnding === 'crlf' ? body.replace(/\r\n/g, '\n') : body
}

export function toDiskText(text: string, format: TextFormat) {
  const body = format.lineEnding === 'crlf' ? text.replace(/\r?\n/g, '\r\n') : text
  return format.bom ? BOM + body : body
}

/**
 * Hermes 按 UTF-8 解码，无法解码的字节会被替换成 U+FFFD。
 * 这种文本写回会损坏原文件（例如 GBK 编码），只能只读显示。
 */
export function hasDecodeLoss(text: string) {
  return text.includes('�')
}

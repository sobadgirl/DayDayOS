/* 文件类型登记表：哪些类型有专门的查看/编辑组件。其余文本按源码处理。 */

/** 文本格式里带可视化组件的类型。 */
export type VisualKind = 'table' | 'canvas' | 'excalidraw' | 'json' | 'mermaid'
/** 二进制，只预览。 */
export type BinaryKind = 'image' | 'pdf' | 'audio' | 'video' | 'docx' | 'xlsx' | 'pptx' | 'zip'

const VISUAL: [RegExp, VisualKind, string][] = [
  [/\.(csv|tsv)$/i, 'table', '表格'],
  [/\.canvas$/i, 'canvas', '画布'],
  [/\.excalidraw$/i, 'excalidraw', 'Excalidraw'],
  [/\.json$/i, 'json', 'JSON'],
  [/\.(mmd|mermaid)$/i, 'mermaid', 'Mermaid'],
]
const BINARY: [RegExp, BinaryKind][] = [
  [/\.pdf$/i, 'pdf'],
  [/\.(png|jpe?g|gif|webp|bmp|avif|ico)$/i, 'image'],
  [/\.(mp3|wav|m4a|ogg|opus|flac)$/i, 'audio'],
  [/\.(mp4|webm|mov|mkv)$/i, 'video'],
  [/\.docx$/i, 'docx'],
  [/\.(xlsx|xlsm)$/i, 'xlsx'],
  [/\.pptx?$/i, 'pptx'],
  [/\.zip$/i, 'zip'],
]

export function visualKind(path: string) {
  const found = VISUAL.find(([pattern]) => pattern.test(path))
  return found ? { kind: found[1], label: found[2] } : null
}
export const binaryVisualKind = (path: string): BinaryKind | null => BINARY.find(([pattern]) => pattern.test(path))?.[1] ?? null

/** 可视化组件的统一接口：`text` 是编辑器格式（LF、无 BOM）的文件内容。 */
export type VisualProps = {
  path: string
  text: string
  readOnly: boolean
  onChange?: (text: string) => void
  onOpenLink?: (path: string) => void
}

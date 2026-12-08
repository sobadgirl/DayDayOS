/* JSON Canvas 1.0（Obsidian 画布）。未知字段原样保留，写法与 Obsidian 一致。 */

export type Side = 'top' | 'right' | 'bottom' | 'left'
export type CanvasNode = {
  id: string; type: 'text' | 'file' | 'link' | 'group'
  x: number; y: number; width: number; height: number
  color?: string; text?: string; file?: string; url?: string; label?: string
} & Record<string, unknown>
export type CanvasEdge = { id: string; fromNode: string; toNode: string; fromSide?: Side; toSide?: Side; color?: string; label?: string } & Record<string, unknown>
export type CanvasDoc = { nodes: CanvasNode[]; edges: CanvasEdge[] } & Record<string, unknown>

export function parseCanvas(text: string): CanvasDoc {
  const data = text.trim() ? JSON.parse(text) as Partial<CanvasDoc> : {}
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('不是画布文件')
  return { ...data, nodes: Array.isArray(data.nodes) ? data.nodes : [], edges: Array.isArray(data.edges) ? data.edges : [] }
}

export function serializeCanvas({ nodes, edges, ...rest }: CanvasDoc) {
  const list = (items: object[]) => items.length ? `[\n${items.map(item => `\t\t${JSON.stringify(item)}`).join(',\n')}\n\t]` : '[]'
  const extra = Object.entries(rest).map(([key, value]) => `,\n\t${JSON.stringify(key)}:${JSON.stringify(value)}`).join('')
  return `{\n\t"nodes":${list(nodes)},\n\t"edges":${list(edges)}${extra}\n}`
}

/** 画布的颜色可以是预设号 1-6 或十六进制。 */
export function canvasColor(color: string | undefined) {
  if (!color) return undefined
  const preset: Record<string, string> = { 1: 'var(--bad)', 2: 'var(--accent)', 3: 'var(--warn)', 4: 'var(--ok)', 5: 'oklch(65% .1 220)', 6: 'oklch(60% .15 300)' }
  return preset[color] ?? (/^#[0-9a-f]{3,8}$/i.test(color) ? color : undefined)
}

import { Background, ConnectionMode, Controls, Handle, NodeResizer, Position, ReactFlow, useEdgesState, useNodesState, useReactFlow, ReactFlowProvider, type Edge, type Node, type NodeProps } from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { MarkdownContent } from '../chat-messages/MarkdownContent'
import { canvasColor, parseCanvas, serializeCanvas, type CanvasDoc, type CanvasNode, type Side } from './jsonCanvas'
import type { VisualProps } from './kinds'
import './viewers.css'

type Data = { node: CanvasNode }
type Actions = { editable: boolean; update: (id: string, patch: Partial<CanvasNode>) => void; open: (file: string) => void }
const CanvasActions = createContext<Actions>({ editable: false, update: () => undefined, open: () => undefined })
const SIDES: [Side, Position][] = [['top', Position.Top], ['right', Position.Right], ['bottom', Position.Bottom], ['left', Position.Left]]

function Card({ data, selected }: NodeProps<Node<Data>>) {
  const { node } = data
  const { editable, update, open } = useContext(CanvasActions)
  const [editing, setEditing] = useState(false)
  const color = canvasColor(node.color)
  const field = node.type === 'group' ? 'label' : node.type === 'link' ? 'url' : 'text'
  const canType = editable && node.type !== 'file'
  return <div className={`canvas-card is-${node.type}`} style={color ? { borderColor: color } : undefined}
    onDoubleClick={() => { if (canType) setEditing(true) }}>
    {editable && <NodeResizer isVisible={selected} minWidth={80} minHeight={40}
      onResizeEnd={(_, size) => update(node.id, { x: size.x, y: size.y, width: size.width, height: size.height })} />}
    {SIDES.map(([side, position]) => <Handle key={side} id={side} type="source" position={position} isConnectable={editable} />)}
    {editing
      ? <textarea autoFocus className="canvas-input nodrag nowheel" defaultValue={String(node[field] ?? '')}
          onBlur={event => { setEditing(false); update(node.id, { [field]: event.target.value }) }}
          onKeyDown={event => { event.stopPropagation(); if (event.key === 'Escape') event.currentTarget.blur() }} />
      : node.type === 'file'
        ? <button type="button" className="canvas-file nodrag" onClick={() => open(node.file ?? '')}>{node.file}</button>
        : node.type === 'link' ? <span className="canvas-link">{node.url}</span>
          : node.type === 'group' ? <span className="canvas-group-label">{node.label}</span>
            : <div className="canvas-text nowheel"><MarkdownContent text={node.text ?? ''} /></div>}
  </div>
}
const nodeTypes = { card: Card }

const toNodes = (doc: CanvasDoc): Node<Data>[] => doc.nodes.map(node => ({
  id: node.id, type: 'card', position: { x: node.x, y: node.y }, width: node.width, height: node.height,
  style: { width: node.width, height: node.height }, zIndex: node.type === 'group' ? -1 : 0, data: { node },
}))
const toEdges = (doc: CanvasDoc): Edge[] => doc.edges.map(edge => ({
  id: edge.id, source: edge.fromNode, target: edge.toNode, sourceHandle: edge.fromSide ?? 'right', targetHandle: edge.toSide ?? 'left',
  label: edge.label, markerEnd: edge.toEnd === 'none' ? undefined : { type: 'arrowclosed' as never },
  style: canvasColor(edge.color) ? { stroke: canvasColor(edge.color) } : undefined,
}))
const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), byte => byte.toString(16).padStart(2, '0')).join('')

function Board({ doc, path, readOnly, onChange, onOpenLink }: VisualProps & { doc: CanvasDoc }) {
  const editable = !readOnly && Boolean(onChange)
  const [nodes, setNodes, onNodesChange] = useNodesState(toNodes(doc))
  const [edges, setEdges, onEdgesChange] = useEdgesState(toEdges(doc))
  // 回调里取最新文档：连续两次改动之间 props 可能还没更新。
  const latest = useRef(doc)
  useEffect(() => {
    latest.current = doc
    setNodes(previous => toNodes(doc).map(node => ({ ...node, selected: previous.find(item => item.id === node.id)?.selected })))
    setEdges(toEdges(doc))
  }, [doc, setNodes, setEdges])
  const write = (next: CanvasDoc) => {
    latest.current = next
    setNodes(previous => toNodes(next).map(node => ({ ...node, selected: previous.find(item => item.id === node.id)?.selected })))
    setEdges(toEdges(next))
    onChange?.(serializeCanvas(next))
  }
  const update = (id: string, patch: Partial<CanvasNode>) => {
    const rounded = Object.fromEntries(Object.entries(patch).map(([key, value]) => [key, typeof value === 'number' ? Math.round(value) : value]))
    const before = latest.current.nodes.find(node => node.id === id)
    if (!before || Object.entries(rounded).every(([key, value]) => before[key] === value)) return
    write({ ...latest.current, nodes: latest.current.nodes.map(node => node.id === id ? { ...node, ...rounded } : node) })
  }
  const area = useRef<HTMLDivElement>(null)
  const { screenToFlowPosition } = useReactFlow()
  const addCard = () => {
    // 放在当前视野中间，避免加到看不见的地方。
    const box = area.current!.getBoundingClientRect()
    const center = screenToFlowPosition({ x: box.x + box.width / 2, y: box.y + box.height / 2 })
    write({ ...latest.current, nodes: [...latest.current.nodes, { id: newId(), type: 'text', text: '新卡片，双击编辑', x: Math.round(center.x - 125), y: Math.round(center.y - 40), width: 250, height: 80 }] })
  }
  const actions = useMemo<Actions>(() => ({
    editable, update,
    // 画布里的文件路径以库根目录为基准，这里按当前画布所在目录解析。
    open: file => { if (file) onOpenLink?.(file.startsWith('/') ? file : `${path.slice(0, path.lastIndexOf('/'))}/${file}`) },
  }), [editable, onChange, onOpenLink, path])

  return <CanvasActions.Provider value={actions}>
    {editable && <div className="viewer-bar"><button type="button" onClick={addCard}>添加卡片</button><span>双击卡片编辑文字，拖圆点连线，选中后按 Delete 删除</span></div>}
    <div className="viewer-fill" ref={area}>
      <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} onNodesChange={onNodesChange} onEdgesChange={onEdgesChange}
        fitView minZoom={0.1} connectionMode={ConnectionMode.Loose} nodesDraggable={editable} nodesConnectable={editable} elementsSelectable
        deleteKeyCode={editable ? ['Delete', 'Backspace'] : null}
        onNodeDragStop={(_, __, moved) => {
          const positions = new Map(moved.map(node => [node.id, node.position]))
          write({ ...latest.current, nodes: latest.current.nodes.map(node => {
            const position = positions.get(node.id)
            return position ? { ...node, x: Math.round(position.x), y: Math.round(position.y) } : node
          }) })
        }}
        onConnect={connection => write({ ...latest.current, edges: [...latest.current.edges, {
          id: newId(), fromNode: connection.source, fromSide: (connection.sourceHandle ?? 'right') as Side,
          toNode: connection.target, toSide: (connection.targetHandle ?? 'left') as Side,
        }] })}
        onDelete={({ nodes: goneNodes, edges: goneEdges }) => {
          const ids = new Set(goneNodes.map(node => node.id)), edgeIds = new Set(goneEdges.map(edge => edge.id))
          write({ ...latest.current,
            nodes: latest.current.nodes.filter(node => !ids.has(node.id)),
            edges: latest.current.edges.filter(edge => !edgeIds.has(edge.id) && !ids.has(edge.fromNode) && !ids.has(edge.toNode)) })
        }}>
        <Background />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  </CanvasActions.Provider>
}

export default function CanvasView(props: VisualProps) {
  const parsed = useMemo(() => { try { return { doc: parseCanvas(props.text) } } catch { return { doc: null } } }, [props.text])
  return <div className="viewer-surface canvas-viewer">
    {parsed.doc ? <ReactFlowProvider><Board {...props} doc={parsed.doc} /></ReactFlowProvider> : <p className="file-editor-empty" role="alert">画布内容无法解析，请切到“源码”查看。</p>}
  </div>
}

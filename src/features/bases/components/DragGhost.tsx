export function DragGhost({ x, y, label }: { x: number; y: number; label: string }) {
  return <div className="base-ghost" style={{ left: x + 10, top: y + 8 }} aria-hidden="true">{label}</div>
}

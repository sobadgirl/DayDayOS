/** Ephemeral DOM geometry, never a second copy of a file or conversation record. */
export type ReadingViewport = { width: number; height: number }
export type LayoutReadingAnchor = { element: HTMLElement; index: number; offset: number; height: number; text: string }
const blocks = 'p,h1,h2,h3,h4,h5,h6,pre,li,tr,blockquote,summary,[data-reading-source-line],.user-message-opening,.user-message-toggle,.message-row'

export function readingViewport(node: HTMLElement): ReadingViewport | null {
  if (!node.isConnected || node.closest('[hidden]')) return null
  const width = node.clientWidth || node.getBoundingClientRect().width, height = node.clientHeight
  return width > 0 && height > 0 ? { width, height } : null
}
export function sameReadingViewport(left: ReadingViewport | null, right: ReadingViewport) {
  return Boolean(left && left.width === right.width && left.height === right.height)
}
function readingBlocks(node: HTMLElement) {
  return Array.from(node.querySelectorAll<HTMLElement>(blocks)).filter(element => !element.closest('[hidden]') && !element.querySelector(blocks))
}
export function captureReadingAnchor(node: HTMLElement): LayoutReadingAnchor | null {
  if (!readingViewport(node)) return null
  const top = node.getBoundingClientRect().top + node.clientTop, bottom = top + node.clientHeight
  const candidates = readingBlocks(node)
  for (let index = 0; index < candidates.length; index++) {
    const element = candidates[index], box = element.getBoundingClientRect()
    if (box.height > 0 && box.bottom > top + 1 && box.top < bottom) {
      return { element, index, offset: box.top - top, height: box.height, text: element.textContent ?? '' }
    }
  }
  return null
}
export function restoreReadingAnchor(node: HTMLElement, anchor: LayoutReadingAnchor): boolean {
  if (!readingViewport(node)) return false
  let element = anchor.element
  if (!node.contains(element)) {
    const replacement = readingBlocks(node)[anchor.index]
    // A reading/source mode may remount its DOM. Never guess across changed text.
    if (!replacement || replacement.textContent !== anchor.text) return false
    element = replacement
  }
  const box = element.getBoundingClientRect()
  if (box.height <= 0) return false
  // Inside a long paragraph/line, preserve relative progress after wrapping. A
  // streamed or replaced block must not reuse a ratio from different content.
  const offset = anchor.offset < 0 && element.textContent === anchor.text
    ? anchor.offset / anchor.height * box.height : anchor.offset
  const top = node.getBoundingClientRect().top + node.clientTop
  node.scrollTop = Math.max(0, Math.min(node.scrollTop + box.top - top - offset, node.scrollHeight - node.clientHeight))
  return true
}

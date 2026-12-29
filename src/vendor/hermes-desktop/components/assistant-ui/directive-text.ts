/*
 * Copied from hermes-agent apps/desktop/src/components/assistant-ui/directive-text.tsx @ d8778557d3 (MIT, Nous Research; see LICENSE).
 * Excerpt: reference chip serialization, labels and icons; the React renderers are left out.
 */
import { parseSessionRefValue, sessionRefFallbackLabel } from '../../lib/session-refs'
import { referenceKind, referenceStyle } from './reference-kinds'

/** Icon glyphs come from the shared reference vocabulary, so the popover row
 *  and the chip can never drift apart. */
const iconPathsFor = (type: string) => referenceStyle(type).paths

const SVG_ATTRS =
  'xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"'

/** The same thing as a raw attribute string, for HTML built by hand. */
export function refAttrsHtml(kind?: string): string {
  return kind ? `class="ref" data-ref="${referenceKind(kind)}"` : 'class="ref"'
}

/** SVG markup string for embedding directly in HTML (composer contenteditable). */
export function directiveIconSvg(type: string) {
  const inner = iconPathsFor(type)
    .map(d => `<path d="${d}"/>`)
    .join('')

  return `<svg ${SVG_ATTRS}>${inner}</svg>`
}

function iconElementFromPaths(paths: string[]) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('fill', 'none')
  svg.setAttribute('stroke', 'currentColor')
  svg.setAttribute('stroke-linecap', 'round')
  svg.setAttribute('stroke-linejoin', 'round')
  svg.setAttribute('stroke-width', '2')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg')

  for (const d of paths) {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
    path.setAttribute('d', d)
    svg.append(path)
  }

  return svg
}

export function directiveIconElement(type: string) {
  return iconElementFromPaths(iconPathsFor(type))
}

/** Commands, skills, and themes are three more reference kinds — no separate
 *  pill styling, just the shared `.ref` treatment with their own accent. */
export type SlashChipKind = 'command' | 'skill' | 'theme'

export function slashIconElement(kind: SlashChipKind) {
  return iconElementFromPaths(iconPathsFor(kind))
}

function needsQuoting(value: string): boolean {
  return /[\s()[\]{}<>"'`]/.test(value)
}

export function formatRefValue(value: string, kind?: string): string {
  // Bare references lose sentence punctuation during chip parsing. Only a
  // generated file/folder knows those characters belong to the literal path.
  const literalEnding = (kind === 'file' || kind === 'folder') && /[,.;!?]$/.test(value)

  if (!needsQuoting(value) && !literalEnding) {
    return value
  }

  if (!value.includes('`')) {
    return `\`${value}\``
  }

  if (!value.includes('"')) {
    return `"${value}"`
  }

  if (!value.includes("'")) {
    return `'${value}'`
  }

  return value
}

/** The single display label for a `@kind:value` reference — used by the `@`
 *  popover row, the composer chip, and the sent-message chip alike, so a
 *  reference reads the same everywhere. Upstream keeps one label on the
 *  directive node and hands it to every consumer verbatim; our wire format
 *  (`@kind:value`) can't carry a label, so this is the shared deriver that
 *  holds the same invariant.
 *
 *  Paths keep their directory for the reason links keep theirs: a bare
 *  basename can't tell two references apart (`src`, `index.ts`, `main.tsx`
 *  repeat all over a repo), and browsing into `apps/desktop/` only to be
 *  handed a chip reading `desktop` throws away the context you navigated for.
 *  The chip's `truncate` cuts the overflow. */
export function refChipLabel(type: string, id: string): string {
  if (type === 'terminal') {
    return id || 'terminal'
  }

  if (type === 'session') {
    return sessionRefFallbackLabel(id)
  }

  if (type === 'url') {
    try {
      const { hostname, pathname, search } = new URL(id)
      const path = `${pathname}${search}`.replace(/\/$/, '')

      return `${hostname.replace(/^www\./i, '')}${path}` || id
    } catch {
      return id
    }
  }

  // `./` is noise the completer emits, not part of the reference. A trailing
  // slash is kept — it's what distinguishes a folder from a file.
  return id.replace(/^\.\//, '') || id
}

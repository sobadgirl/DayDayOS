/*
 * Copied from hermes-agent apps/desktop/src/lib/keybinds/combo.ts @ d8778557d3 (MIT, Nous Research; see LICENSE).
 * Excerpt: composer overlay focus guard, omitting Desktop runtime keybind registry.
 */
// Overlays that cover the whole window (portaled to the body, or the overlay
// shell itself): dialogs, menus, listboxes, every Radix popper layer. One
// anywhere means the composer is behind it — its keys, and any focus the
// user has inside it, are the overlay's own.
export const OVERLAY_SURFACE =
  '[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"],[data-radix-popper-content-wrapper],[data-overlay-surface]:not([data-in-tile])'

/** The outermost overlay around `el`: what it does decides for every layer inside it. */
function outermostOverlay(el: Element | null | undefined): HTMLElement | null {
  let found: HTMLElement | null = null

  for (
    let overlay = el?.closest<HTMLElement>(OVERLAY_SURFACE);
    overlay;
    overlay = overlay.parentElement?.closest<HTMLElement>(OVERLAY_SURFACE)
  ) {
    found = overlay
  }

  return found
}

/** An overlay animating closed is still in the DOM but has let go of the keyboard. Radix's popper
 *  wrapper carries no state of its own: the menu, select or popover inside it does. */
function isClosing(overlay: HTMLElement): boolean {
  const layer = overlay.matches('[data-radix-popper-content-wrapper]') ? overlay.firstElementChild : overlay

  return layer?.getAttribute('data-state') === 'closed'
}

/** True while an open overlay that does not contain `el` has focus: only the user may move it to `el`.
 *  An overlay's focus trap takes stolen focus back by selecting its box's text, so the next letter
 *  would replace what is typed there. */
export function overlayHoldsFocusFrom(el: Element): boolean {
  const overlay = outermostOverlay(window.document.activeElement)

  return overlay !== null && !overlay.contains(el) && !isClosing(overlay)
}

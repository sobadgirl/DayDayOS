/**
 * Turns off the browser's own context menu across the app. Bubble phase on `window` on purpose:
 * the app's menus (Radix ContextMenu) skip events that are already default-prevented.
 */
export function disableNativeContextMenu() {
  window.addEventListener('contextmenu', event => event.preventDefault())
}

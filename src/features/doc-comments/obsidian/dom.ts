/* Obsidian 给 DOM 元素加的辅助方法，上游界面代码依赖它们。只补缺的，不覆盖已有属性。 */
type Options = string | { cls?: string | string[]; text?: string; attr?: Record<string, string | number | boolean>; title?: string; type?: string; placeholder?: string; value?: string }

declare global {
  interface HTMLElement {
    createDiv(options?: Options): HTMLDivElement
    createSpan(options?: Options): HTMLSpanElement
    createEl<K extends keyof HTMLElementTagNameMap>(tag: K, options?: Options): HTMLElementTagNameMap[K]
    addClass(...names: string[]): void
    removeClass(...names: string[]): void
    removeClasses(names: string[]): void
    toggleClass(name: string, on: boolean): void
    setText(text: string): void
    setCssStyles(styles: Partial<CSSStyleDeclaration>): void
    empty(): void
    detach(): void
  }
  function createDiv(options?: Options): HTMLDivElement
  function createSpan(options?: Options): HTMLSpanElement
  function createEl<K extends keyof HTMLElementTagNameMap>(tag: K, options?: Options): HTMLElementTagNameMap[K]
  var activeWindow: Window & typeof globalThis
  var activeDocument: Document
  interface Node { readonly doc: Document; readonly win: Window & typeof globalThis }
}

function create(document: Document, tag: string, options?: Options) {
  const element = document.createElement(tag)
  if (typeof options === 'string') element.className = options
  else if (options) {
    if (options.cls) element.className = Array.isArray(options.cls) ? options.cls.join(' ') : options.cls
    if (options.text !== undefined) element.textContent = options.text
    for (const [name, value] of Object.entries(options.attr ?? {})) element.setAttribute(name, String(value))
    for (const key of ['title', 'type', 'placeholder', 'value'] as const) if (options[key] !== undefined) element.setAttribute(key, options[key]!)
  }
  return element
}

let installed = false
export function installObsidianDom() {
  if (installed || typeof HTMLElement === 'undefined') return
  installed = true
  const define = (target: object, name: string, descriptor: PropertyDescriptor) => {
    if (!(name in target)) Object.defineProperty(target, name, { configurable: true, ...descriptor })
  }
  const method = (name: string, value: (this: HTMLElement, ...args: never[]) => unknown) => define(HTMLElement.prototype, name, { value, writable: true })
  const child = (parent: HTMLElement, tag: string, options?: Options) => parent.appendChild(create(parent.ownerDocument, tag, options))
  method('createDiv', function (options?: Options) { return child(this, 'div', options) })
  method('createSpan', function (options?: Options) { return child(this, 'span', options) })
  method('createEl', function (tag: string, options?: Options) { return child(this, tag, options) })
  method('addClass', function (...names: string[]) { this.classList.add(...names) })
  method('removeClass', function (...names: string[]) { this.classList.remove(...names) })
  method('removeClasses', function (names: string[]) { this.classList.remove(...names) })
  method('toggleClass', function (name: string, on: boolean) { this.classList.toggle(name, on) })
  method('setText', function (text: string) { this.textContent = text })
  method('setCssStyles', function (styles: Partial<CSSStyleDeclaration>) { Object.assign(this.style, styles) })
  method('empty', function () { this.replaceChildren() })
  method('detach', function () { this.remove() })
  define(Node.prototype, 'doc', { get(this: Node) { return this.ownerDocument ?? document } })
  define(Node.prototype, 'win', { get(this: Node) { return this.ownerDocument?.defaultView ?? window } })
  const globals = globalThis as Record<string, unknown>
  globals.createDiv ??= (options?: Options) => create(document, 'div', options)
  globals.createSpan ??= (options?: Options) => create(document, 'span', options)
  globals.createEl ??= (tag: string, options?: Options) => create(document, tag, options)
  define(globalThis, 'activeWindow', { get: () => window })
  define(globalThis, 'activeDocument', { get: () => document })
}

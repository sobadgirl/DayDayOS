/* 替身需要宿主做的两件事：提示信息和打开链接。 */
export type Host = { notify: (message: string) => void; openLink: (href: string) => void }

const fallback: Host = {
  notify: message => {
    const note = document.createElement('div')
    note.className = 'dc-notice'
    note.setAttribute('role', 'status')
    note.textContent = message
    document.body.append(note)
    setTimeout(() => note.remove(), 4000)
  },
  openLink: () => {},
}

let current = fallback
export const host = () => current
export const setHost = (next: Partial<Host>) => { current = { ...fallback, ...next } }

/*
 * 非项目目录的笔记清单：通过 Hermes 列目录，按环境读取文件，在浏览器里整理。
 * 比插件扫描慢，拿不到大小和时间；有数量上限。
 */
import { readTextContent } from '../../../services/file-text'
import { splitNote } from './frontmatter'
import { vaultPath } from './paths'
import type { Scan, ScanFile } from './vault'

const SKIP = new Set(['node_modules', 'venv', 'dist', 'build', '__pycache__'])
const MAX_NOTES = 500
const MAX_FOLDERS = 300
const PARALLEL = 8

async function get<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, { credentials: 'include', signal })
  if (!response.ok) throw new Error('无法读取这个目录。')
  return await response.json() as T
}

/** 代码块和行内代码里的内容不算链接和标签。 */
const withoutCode = (text: string) => text.replace(/^ {0,3}(`{3,}|~{3,})[\s\S]*?^ {0,3}\1[ \t]*$/gm, '').replace(/`[^`\n]*`/g, '')

const MARKDOWN_LINK = /(!?)\[((?:\\.|[^[\]\\])*)\]\(\s*(?:<([^<>\n]*)>|((?:[^\s()]|\([^\s()]*\))+))(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/g
const SCHEME = /^[A-Za-z][A-Za-z0-9+.-]+:/

export function parseNoteText(text: string): Pick<ScanFile, 'frontmatter' | 'tags' | 'links' | 'embeds'> {
  const { head, body } = splitNote(text.replace(/^﻿/, ''))
  const visible = withoutCode(body)
  const links: ScanFile['links'] = [], embeds: ScanFile['embeds'] = []
  for (const match of visible.matchAll(MARKDOWN_LINK)) {
    const rawTarget = (match[3] ?? match[4] ?? '').split('#', 1)[0].trim()
    if (!rawTarget || rawTarget.startsWith('//') || SCHEME.test(rawTarget)) continue
    let link = rawTarget
    try { link = decodeURIComponent(rawTarget) } catch { /* 保持原样 */ }
    const label = match[2].replace(/\\([\\[\]])/g, '$1').trim()
    ;(match[1] ? embeds : links).push({ link, display: label || link })
  }
  return {
    frontmatter: head ? head.replace(/^---[ \t]*\r?\n/, '').replace(/\r?\n?(?:---|\.\.\.)[ \t]*\r?\n?$/, '') : null,
    tags: [...visible.matchAll(/(?<!\S)#([\p{L}\p{N}_/-]+)/gu)].filter(match => !/^\d+$/.test(match[1])).map(match => `#${match[1]}`),
    links, embeds,
  }
}

export async function scanNative(root: string, owner: string, signal?: AbortSignal): Promise<Scan> {
  const base = vaultPath(root).replace(/\/+$/, '')
  const query = (path: string) => new URLSearchParams({ path, profile: owner })
  const files: ScanFile[] = [], notes: ScanFile[] = [], folders: string[] = []
  const queue = [vaultPath(root)]
  let truncated = false, unread = 0
  for (let visited = 0; queue.length;) {
    if (visited >= MAX_FOLDERS) { truncated = true; break }
    const batch = queue.splice(0, Math.min(PARALLEL, MAX_FOLDERS - visited))
    visited += batch.length
    const listings = await Promise.all(batch.map(folder => get<{ entries?: { name: string; path?: string; isDirectory?: boolean; is_dir?: boolean }[] }>(`/api/fs/list?${query(folder)}`, signal).then(result => ({ folder, entries: result.entries ?? [] }))))
    for (const { folder, entries } of listings) for (const entry of entries) {
      if (entry.name.startsWith('.')) continue
      const path = entry.path ? vaultPath(entry.path) : `${folder.replace(/\/+$/, '')}/${entry.name}`
      if (entry.isDirectory || entry.is_dir) { if (!SKIP.has(entry.name)) { folders.push(path.slice(base.length + 1)); queue.push(path) } continue }
      const file: ScanFile = { path: path.slice(base.length + 1), size: 0, ctime: 0, mtime: 0 }
      files.push(file)
      if (/\.(md|markdown)$/i.test(entry.name)) { if (notes.length < MAX_NOTES) notes.push(file); else truncated = true }
    }
  }
  for (let index = 0; index < notes.length; index += PARALLEL) {
    await Promise.all(notes.slice(index, index + PARALLEL).map(async file => {
      try {
        const result = await readTextContent(`${base}/${file.path}`, owner, signal)
        if (result.binary || result.truncated) { unread++; return }
        file.size = new Blob([result.text ?? '']).size
        Object.assign(file, parseNoteText(result.text ?? ''))
      } catch (cause) {
        if (signal?.aborted) throw cause
        unread++
      }
    }))
  }
  return { root: base, files, folders, truncated, unread }
}

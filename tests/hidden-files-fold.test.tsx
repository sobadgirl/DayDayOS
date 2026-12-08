// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { FilesView } from '../src/components/FilesView'
import type { FileItem } from '../src/domain/types'

const file = (name: string, kind: FileItem['kind'] = 'file'): FileItem => ({ name, path: '/work/' + name, kind, meta: kind === 'folder' ? '文件夹' : '文件', color: 'var(--mute)' })
const files = [file('.adal', 'folder'), file('.gitignore'), file('README.md'), file('src', 'folder')]
const view = () => render(<FilesView files={files} onOpenFile={vi.fn()} onClose={vi.fn()} path="/work" />)
afterEach(cleanup)

it('folds dot-prefixed entries by default and lets the user expand them', () => {
  view()
  expect(screen.queryByText('.adal')).toBeNull()
  expect(screen.getByText('README.md')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: '显示 2 个隐藏项' }))
  expect(screen.getByText('.adal')).toBeTruthy()
  expect(screen.getByRole('button', { name: '收起 2 个隐藏项' }).getAttribute('aria-pressed')).toBe('true')
})

it('searches hidden entries without requiring the toggle', () => {
  view()
  fireEvent.change(screen.getByRole('textbox', { name: '搜索当前目录文件' }), { target: { value: 'git' } })
  expect(screen.getByText('.gitignore')).toBeTruthy()
  expect(screen.queryByRole('button', { name: /隐藏项/ })).toBeNull()
})

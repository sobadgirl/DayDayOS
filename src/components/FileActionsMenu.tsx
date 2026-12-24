import { AppWindow, ClipboardCopy, Copy, Download, ExternalLink, FolderInput, FolderOpen, MoreHorizontal, PencilLine, SlidersHorizontal, Type } from 'lucide-react'
import { useContext, useEffect, useRef, useState } from 'react'
import { FileMoveContext } from '../features/file-move/context'
import { desktopBridge, type DesktopActionResult } from '../services/desktop'
import { formatProjectFilePath, type FileRoot } from './FileEditor'
import { RowMenu, type MenuAction } from './SidebarMenu'
import './project-sidebar.css'
import './file-actions-menu.css'

export type FileActionsMenuProps = {
  path: string
  profile?: string
  displayRoots?: readonly FileRoot[]
}

const fileNameOf = (path: string) => path.split(/[\\/]/).filter(Boolean).at(-1) ?? path
const DESKTOP_ONLY_TITLE = '仅 DayDayOS 桌面客户端（连接本机 Hermes）支持'

function triggerDownload(path: string, profile: string, fileName: string) {
  const link = document.createElement('a')
  link.href = `/api/fs/download?${new URLSearchParams({ path, profile }).toString()}`
  link.download = fileName
  link.rel = 'noopener'
  document.body.appendChild(link)
  link.click()
  link.remove()
}

export function FileActionsMenu({ path, profile, displayRoots }: FileActionsMenuProps) {
  const move = useContext(FileMoveContext)
  const [feedback, setFeedback] = useState<{ text: string; error: boolean } | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const mountedRef = useRef(true)

  const clearTimer = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      clearTimer()
    }
  }, [])
  useEffect(() => {
    clearTimer()
    setFeedback(null)
  }, [path])

  const showFeedback = (text: string, error = false) => {
    if (!mountedRef.current) return
    clearTimer()
    setFeedback({ text, error })
    timerRef.current = setTimeout(() => {
      if (mountedRef.current) setFeedback(null)
      timerRef.current = null
    }, error ? 5000 : 1800)
  }

  const copy = (value: string, label: string) => {
    void Promise.resolve()
      .then(() => navigator.clipboard.writeText(value))
      .then(() => showFeedback(`已复制${label}`))
      .catch(() => showFeedback('复制失败，请检查浏览器剪贴板权限。', true))
  }

  const runDesktop = (invoke: () => Promise<DesktopActionResult>, fallbackError: string) => {
    void Promise.resolve()
      .then(invoke)
      .then(result => {
        if (!result.ok && !result.canceled) showFeedback(result.error || fallbackError, true)
      })
      .catch(cause => {
        showFeedback(cause instanceof Error ? cause.message : fallbackError, true)
      })
  }

  const buildGroups = (): MenuAction[][] => {
    const fileName = fileNameOf(path)
    const relativePath = formatProjectFilePath(path, displayRoots)
    const inProject = Boolean(displayRoots?.length && relativePath !== path)
    const desktop = desktopBridge()
    const canReveal = Boolean(desktop?.revealInFolder)
    const canOpenPath = Boolean(desktop?.openPath)
    const canOpenWith = Boolean(desktop?.openWithApp)
    const fileItem = { name: fileName, path, kind: 'file' as const, meta: '', color: '' }

    const copyGroup: MenuAction[] = [
      { label: '复制路径', icon: ClipboardCopy, onSelect: () => copy(path, '路径') },
      ...(inProject ? [{ label: '复制相对路径', icon: Copy, onSelect: () => copy(relativePath, '相对路径') }] : []),
      { label: '复制文件名', icon: Type, onSelect: () => copy(fileName, '文件名') },
    ]

    const openWithChildren: MenuAction[][] = [
      [
        {
          label: canOpenPath ? '系统默认应用' : '系统默认应用（仅 Desktop）',
          icon: AppWindow,
          disabled: !canOpenPath,
          title: canOpenPath ? '使用系统默认应用打开此文件' : DESKTOP_ONLY_TITLE,
          onSelect: () => runDesktop(() => desktop!.openPath!(path), '无法用系统默认应用打开该文件。'),
        },
        {
          label: canOpenWith ? '选择应用…' : '选择应用…（仅 Desktop）',
          icon: SlidersHorizontal,
          disabled: !canOpenWith,
          title: canOpenWith ? '选择本机应用打开此文件' : DESKTOP_ONLY_TITLE,
          onSelect: () => runDesktop(() => desktop!.openWithApp!(path), '无法用所选应用打开该文件。'),
        },
      ],
      [
        {
          label: '下载文件',
          icon: Download,
          disabled: !profile,
          title: profile ? '下载此文件到本地' : '当前无法确定文件所属 BOT',
          onSelect: () => { if (profile) triggerDownload(path, profile, fileName) },
        },
      ],
    ]

    const openGroup: MenuAction[] = [
      { label: '打开方式', icon: ExternalLink, children: openWithChildren },
      {
        label: canReveal ? '打开所在文件夹' : '打开所在文件夹（仅 Desktop）',
        icon: FolderOpen,
        disabled: !canReveal,
        title: canReveal ? '在系统文件管理器中定位此文件' : DESKTOP_ONLY_TITLE,
        onSelect: () => runDesktop(() => desktop!.revealInFolder!(path), '无法打开所在文件夹。'),
      },
    ]

    const manageGroup: MenuAction[] = move && inProject ? [
      { label: '重命名', icon: PencilLine, opensDialog: true, onSelect: () => move.request(fileItem, { rename: true }) },
      { label: '移动到…', icon: FolderInput, opensDialog: true, onSelect: () => move.request(fileItem) },
    ] : []

    return [copyGroup, openGroup, manageGroup]
  }

  return (
    <div className="file-actions-menu-wrap">
      <RowMenu
        label="更多文件操作"
        title="更多文件操作"
        icon={MoreHorizontal}
        className="ghost-action file-header-more"
        align="end"
        groups={buildGroups}
      />
      {feedback && (
        <small role={feedback.error ? 'alert' : 'status'} className={`file-actions-menu-notice${feedback.error ? ' is-error' : ''}`}>
          {feedback.text}
        </small>
      )}
    </div>
  )
}

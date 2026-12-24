import { Maximize2 } from 'lucide-react'
import { useMemo } from 'react'
import type { FileContent, FileItem } from '../domain/types'
import { FileWorkspacePanel, type FileRoot } from './FileWorkspacePanel'
import type { LiveFileSource } from '../features/live-file/useLiveFile'
import './workspace-layout.css'

type FileViewer = { name: string; text: string; truncated: boolean; binary: boolean } | null
export type FilesViewProps = {
  files: FileItem[]
  loadFolder?: (path: string) => Promise<FileItem[]>
  onOpenFile: (file: FileItem) => boolean | void
  viewer?: FileViewer
  onClose: () => boolean | void
  onEnterImmersive?: () => void
  path?: string
  roots?: FileRoot[]
  onOpenFolder?: (file: FileItem) => void
  onNavigatePath?: (path: string) => boolean | void
  /** 打开文件的读写通道。 */
  liveFile?: LiveFileSource['io'] | null
  /** 变化时静默重读已展开的子目录。 */
  treeRefreshSignal?: unknown
  onDirtyChange?: (dirty: boolean) => void
  fileContent?: FileContent | null
  selectedFilePath?: string | null
  contextKey?: string
  fileOwnerName?: string
  /** 图片、音视频、Office 等二进制预览要用文件所属的 profile。 */
  previewProfile?: string
  previewFullscreen?: boolean
  onPreviewFullscreenChange?: (fullscreen: boolean) => void
  loading?: boolean
  error?: string
  onRetry?: () => void
  fileLoading?: boolean
  fileError?: string
  onRetryFile?: () => void
}

export function FilesView({ files, loadFolder, onOpenFile, viewer, onClose, onEnterImmersive, path, roots, onOpenFolder, onNavigatePath, liveFile, treeRefreshSignal, onDirtyChange, fileContent, selectedFilePath, contextKey, fileOwnerName, previewProfile, previewFullscreen, onPreviewFullscreenChange, loading = false, error, onRetry, fileLoading = false, fileError, onRetryFile }: FilesViewProps) {
  const legacyPreview = viewer ? { path: viewer.name, text: viewer.text, truncated: viewer.truncated, binary: viewer.binary } : null
  const activeContent = fileContent ?? legacyPreview
  const routeFile = selectedFilePath === undefined ? activeContent?.path : selectedFilePath
  const openFolder = (file: FileItem) => {
    if (onOpenFolder) onOpenFolder(file)
    else if (file.path) onNavigatePath?.(file.path)
  }
  const live = useMemo(() => liveFile && fileContent ? { io: liveFile } : undefined, [liveFile, Boolean(fileContent)])
  return <section className="workspace-view page-width wl-workspace wl-files-workspace" aria-label="文件工作区">
    <FileWorkspacePanel
      contextKey={contextKey ?? ''}
      files={files}
      loadFolder={loadFolder}
      onOpenFile={onOpenFile}
      onOpenLink={onOpenFile}
      onOpenFolder={onOpenFolder || onNavigatePath ? openFolder : undefined}
      path={path}
      roots={roots}
      onNavigatePath={onNavigatePath}
      selectedFilePath={routeFile}
      fileContent={activeContent}
      live={live}
      treeRefreshSignal={treeRefreshSignal}
      previewProfile={previewProfile}
      previewFullscreen={previewFullscreen}
      onPreviewFullscreenChange={onPreviewFullscreenChange}
      onDirtyChange={onDirtyChange}
      onCloseFile={onClose}
      loading={loading}
      error={error}
      onRetry={onRetry}
      fileLoading={fileLoading}
      fileError={fileError}
      onRetryFile={onRetryFile}
      searchPlaceholder="搜索当前目录文件"
      treeExtras={<>
        {fileOwnerName && <p className="wl-file-owner" title={`文件所属 BOT · ${fileOwnerName}`}>文件所属 BOT · {fileOwnerName}</p>}
        {onEnterImmersive && <div className="wl-context-actions"><button type="button" className="ghost-action" onClick={onEnterImmersive}><Maximize2 size={15} />沉浸式工作</button></div>}
      </>}
    />
  </section>
}

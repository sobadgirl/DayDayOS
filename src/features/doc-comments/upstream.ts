/*
 * 本应用对上游批注插件 `document-comments`（整仓依赖，见 package.json）的全部引用都在这里。
 * 升级时换提交号；上游改了路径或签名，类型检查和构建会在这个文件报错。
 */
export { computeRepairAnchors } from 'document-comments/src/editor/anchor-repair'
export { appendReply, deleteComment, deleteEntry, editEntry, repairAnchors, setResolved, toggleReaction } from 'document-comments/src/editor/commands'
export { Card, type CardCallbacks } from 'document-comments/src/ui/card'
export type { ParsedComment } from 'document-comments/src/format/types'
export { commentConfig, type CommentConfig } from 'document-comments/src/editor/config'
export { draftField, setDraft } from 'document-comments/src/editor/draft'
export { applyChanges, computeDeleteComment, findHighlightAtSelection } from 'document-comments/src/editor/edits'
export { editorLayoutField } from 'document-comments/src/editor/layout'
export { marginPlugin } from 'document-comments/src/editor/margin'
export { commentField } from 'document-comments/src/editor/state'
export { tableHighlightPlugin } from 'document-comments/src/editor/table-highlights'
export { anchorRange, existingIds, hasMarginAnchor, parseComments } from 'document-comments/src/format/parse'
export { highlightPostProcessor } from 'document-comments/src/reading/highlight'

---
_id: 01MA13XNA0ZQ4M7K
---
# 会话标题菜单：编辑图标 + 重新生成标题／编辑（2026-11-29）

## 用户要求（原话）

> 对话哪里，用 编辑的图标，点击后弹出来 2 个选项：重新生成标题、编辑。

## 实现范围

- 标题行原来的常驻文字按钮「重新生成标题」改为一个 **编辑图标**（`aria-label="会话标题操作"`，`aria-haspopup="menu"`）。
- 点击后弹出标题菜单，两项：
  - **重新生成标题**：沿用原逻辑（原生 oneshot 生成 + 版本保护改名、失败重试、无正文/未恢复时禁用）。
  - **编辑**：复用「会话操作 → 修改标题」的同一改名流程（原生版本校验、未知回执核对、1–100 字单行），由 App 的 `titleEditRequest` nonce 触发已挂载的 `SessionActions` 打开对话框。
- 菜单支持 ArrowUp/ArrowDown 移动焦点、Esc 或点击外部收起并把焦点还给图标；身份（profile/storedId/runtime）切换时菜单随作用域重置。
- 生成中：图标显示旋转态并带 `aria-busy`；菜单里的生成项显示「生成中…」且禁用，避免重复提交。
- 页面上没有标题编辑宿主时（没有 `sessionActions`），`编辑` 项保持禁用并提示原因。

## 改动文件

- `src/features/session-title/SessionTitleAction.tsx`：触发器 + `role="menu"` 菜单、焦点与关闭行为。
- `src/features/session-title/session-title.css`、`src/components/discussion-header.css`：菜单与图标的样式、窄宽度/触控尺寸。
- `src/features/session-management/SessionActions.tsx`：新增 `renameRequest` nonce，复用同一改名对话框。
- `src/components/ChatView.tsx`、`src/app/App.tsx`：`onEditTitle` 传递与 nonce 状态。

## 证据

- STATIC：`npm run typecheck` 通过。
- AUTO（定向）：`tests/session-title-ui.test.tsx`（16 条：菜单开合、Esc/外部收起、编辑仅在宿主存在时可用、生成去重与失败重试、冲突刷新、身份切换隔离、卸载中止）、`tests/SessionActions.test.tsx`（新增外部 nonce 打开改名流程）全部通过。
- BROWSER（本机 dev server 5180，只验证外观与入口）：标题旁编辑图标可见；点开菜单两项齐全；点「编辑」正常弹出「修改会话标题」对话框，取消后标题不变。未在浏览器点「重新生成标题」，避免改动真实会话标题。

## 未做／限制

- 全量 `npm test` 与 `npm run build` 结果未纳入本次结论（用户明确本轮只要代码）。
- `plugin-dist/`、`desktop/release/` 内的打包产物仍是旧构建，需要发布时用 `npm run plugin` / `npm run desktop` 重新生成。

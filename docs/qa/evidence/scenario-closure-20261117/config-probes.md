---
_id: 01MA13XNN7G67ZBF
---
# BOT 设置、定时任务与连接的连续操作复核

2026-11-17，Hermes Lite 0.1.0，Vitest 5.1.0。把 src 和测试基础配置复制到临时目录，沿用仓库各测试文件的初始化代码，通过 jsdom 操作当前组件。场景 B06 使用实际 App、主导航、设置表单、HTTP 适配器与首页。所有写入只到测试替身。每条断言核对异常已出现。

| 场景与入口 | 输入、观察与原有断言 | 修复后应满足 |
| --- | --- | --- |
| B05 · BOT → 文件 → SOUL.md | 第一次编辑把 A 保存为 B。再改为 C，点“取消编辑”。实际预览退回 A，替身磁盘仍为 B，总共只写一次。[文件编辑器](../../../../src/components/FileEditor.tsx) 第 55–57、67–70 行分别处理取消与保存。[BOT 文档编辑器](../../../../src/features/bot-profile/BotDocumentEditor.tsx) 第 10–15 行保存后仍持有最初读取的数据。原有[失败重试测试](../../../../tests/BotProfileManagement.test.tsx) 第 69 行到首次成功即结束。 | 第二次取消后预览 B，再进入编辑时底稿也是 B。原生读取和预览一致。 |
| B06 · 默认 BOT → 工作空间 → 首页 → 新会话 | 启动目录为 A，设置保存成 B 后回到首页。模拟配置已存 B，首页仍预填 A，点击发送时真实 App 给创建会话接口的参数仍为 A。[设置面板](../../../../src/features/bot-profile/BotWorkspacePanel.tsx) 第 36–37 行只更新面板数据。[App](../../../../src/app/App.tsx) 第 149、157、361、558 行在启动时缓存默认值，发送时优先使用首页传来的目录。[已有用例](../../../../tests/BotProfileManagement.test.tsx) 第 92 行核对失败留稿、取消，另有[首页单测](../../../../tests/HomeView.test.tsx) 第 34 行核对初始值。 | 同次登录里修改默认目录之后，从首页按默认选项新建会话，提交和显示的 cwd 均为 B。已有原生会话继续使用自己的目录。 |
| T03 · BOT → 定时任务 → 删除旧任务 → 创建新任务 | 删除确认展开时仍能点“创建定时任务”并输入新草稿。此时“保留任务”已禁用，“确认删除任务”却可点。确认后旧任务收到一次删除调用，新任务编辑器和草稿一起消失，创建次数为零。[任务面板](../../../../src/features/bot-automation/BotAutomationPanel.tsx) 第 42、64、82–83 行。[已有用例](../../../../tests/bot-automation-ui.test.tsx) 第 20、56 行分别测试删除取消和编辑取消。 | 删除确认时能取消。处理旧任务时，另一份有效草稿要么受保护，要么在产生重叠状态之前就引导用户先完成当前动作。 |
| M02 · 已连接 → 测试连接 → 编辑 MCP 地址 → 保存 | 旧服务器测试成功，返回一个工具 old-tool。保存新主机后卡片已经显示新地址，仍展示“连接成功，可用工具 1 个”和 old-tool。测试服务仅调用一次。[MCP 面板](../../../../src/features/connections/McpPanel.tsx) 第 16、36、92、94 行按名称保留探测结果。[已有用例](../../../../tests/connections-mcp-ui.test.tsx) 第 18、44 行分别覆盖修改地址与探测失败。 | 对已更改的连接显示“需要重新测试”，或明确标记历史测试对应的旧配置。只有新配置探测成功才展示它的成功和工具列表。 |

## 实际运行

前三项从三个独立夹具同时运行 `vitest run --reporter=verbose`，3 文件、3 条异常断言成立，耗时 8.66 秒。M02 单独运行同一命令，1 文件、1 条异常断言成立，耗时 1.09 秒。原始探针输出摘要如下。B06 在记录 createSession 参数后由替身主动拒绝，不生成会话。

```text
B05 read-only preview=A; persisted=B; canceled=C; writes=1
B06 {"persisted":"/fixture/b","home":"/fixture/a","create":["default",{"cwd":"/fixture/a"}]}
T03 retain disabled=true; first delete count= 1 other draft visible=false
M02 https://changed.invalid/mcp new endpoint probes=0; stale success count=1; old-tool retained
```

归档命令首次合并运行时，前三个组件断言成立，B06 在保存提示出现后立即跳转，遇到 jsdom 未实现的离开确认，未到达首页。将 B06 的步骤调整为等待页面离开保护解除后再点击首页，重跑归档命令，4 文件 4 条异常断言均成立，耗时 2.98 秒。此操作也排除了在保存尚未稳定时导航这一影响。

## 复测夹具与断言

可在已安装项目依赖的 `hermes-lite/` 目录直接运行。命令只测试这四项。夹具保留原测试的初始化，通过临时目录隔离测试文件，执行结束后删除副本。

```sh
python3 - <<'PY'
from pathlib import Path
import re
import shutil
import subprocess
import tempfile

app = Path.cwd()
doc = app / 'docs/qa/evidence/scenario-closure-20261117/config-probes.md'
cases = re.findall(r'<!-- fixture (\S+) -->\n```tsx\n(.*?)\n```', doc.read_text(), re.S)
assert len(cases) == 4
with tempfile.TemporaryDirectory(prefix='hermes-closure-') as name:
    tmp = Path(name)
    shutil.copytree(app/'src', tmp/'src')
    (tmp/'tests').mkdir()
    for config in ['vite.config.ts', 'tsconfig.json', 'package.json']:
        shutil.copy(app/config, tmp/config)
    (tmp/'node_modules').symlink_to(app/'node_modules', target_is_directory=True)
    for filename, code in cases:
        fixture = (app/'tests'/filename).read_text()
        marker = 'const editors =' if filename == 'App.bot-management.test.tsx' else 'describe('
        (tmp/'tests'/filename).write_text(fixture.split(marker, 1)[0] + code)
    subprocess.run([str(app/'node_modules/.bin/vitest'), 'run', '--reporter=verbose'], cwd=tmp, check=True)
PY
```

<!-- fixture BotProfileManagement.test.tsx -->
```tsx
it('B05: cancel second edit after acknowledged save', async () => {
  let persisted = 'A'
  const service = api()
  service.readDocument.mockImplementation(async (_profile, doc) => ({
    path: doc.path, text: persisted, binary: false, truncated: false
  }))
  service.saveDocument.mockImplementation(async (_profile, _doc, next) => { persisted = next })
  render(<BotProfileView {...props(service)} activeTab="files" />)
  await screen.findByText('A', { selector: 'pre' })
  await edit('B')
  fireEvent.click(screen.getByRole('button', { name: '保存文件', exact: true }))
  await screen.findByText('B', { selector: 'pre' })
  await edit('C')
  fireEvent.click(screen.getByRole('button', { name: '取消编辑' }))
  expect(await screen.findByText('A', { selector: 'pre' })).toBeTruthy()
  expect(persisted).toBe('B')
  expect(service.saveDocument).toHaveBeenCalledTimes(1)
})
```

<!-- fixture App.bot-management.test.tsx -->
```tsx
it('B06: create from Home immediately after saving the default BOT workspace', async () => {
  let persisted = '/fixture/a'
  backend.api.getWorkspacePath.mockImplementation(async () => ({ cwd: persisted }))
  backend.api.createSession.mockRejectedValue(new Error('Stop after capturing createSession'))
  const fallback = backend.http.getMockImplementation()!
  backend.http.mockImplementation(async (input: string, init?: RequestInit) => {
    const path = new URL(input, 'http://test.local').pathname
    const json = (body: unknown) => new Response(JSON.stringify(body))
    if (path === '/api/fs/default-cwd') return json({ cwd: persisted })
    if (path === '/api/fs/list') return json({ entries: [] })
    if (path === '/api/config' && init?.method === 'PUT') {
      persisted = JSON.parse(String(init.body)).config.terminal.cwd
      return json({ ok: true })
    }
    return fallback(input, init)
  })
  window.history.replaceState(null, '', '#/bots/default?tab=workspace')
  render(<App />)
  const path = await screen.findByRole('textbox', { name: '工作目录路径' })
  expect((path as HTMLInputElement).value).toBe('/fixture/a')
  fireEvent.change(path, { target: { value: '/fixture/b' } })
  fireEvent.click(screen.getByRole('button', { name: '保存工作目录' }))
  await screen.findByText('工作目录已保存。')
  expect(persisted).toBe('/fixture/b')
  await waitFor(() => {
    const unload = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(unload)
    expect(unload.defaultPrevented).toBe(false)
  })
  fireEvent.click(within(screen.getByRole('navigation', { name: '主导航' })).getByRole('button', { name: '首页', exact: true }))
  const home = await screen.findByRole('textbox', { name: '工作目录' })
  expect((home as HTMLInputElement).value).toBe('/fixture/a')
  fireEvent.change(screen.getByRole('textbox', { name: '新的工作任务' }), { target: { value: '核对目录' } })
  fireEvent.click(screen.getByRole('button', { name: '发送', exact: true }))
  await waitFor(() => expect(backend.api.createSession).toHaveBeenCalledWith('default', { cwd: '/fixture/a' }))
})
```

<!-- fixture bot-automation-ui.test.tsx -->
```tsx
it('T03: pending delete and unrelated new task draft', async () => {
  render(<BotAutomationPanel profile="owner" />)
  await screen.findByText('晨报')
  fireEvent.click(screen.getByRole('button', { name: '删除任务' }))
  fireEvent.click(screen.getByRole('button', { name: '创建定时任务' }))
  fireEvent.change(screen.getByLabelText('任务名称'), { target: { value: '另一任务的草稿' } })
  expect((screen.getByRole('button', { name: '保留任务' }) as HTMLButtonElement).disabled).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: '确认删除任务' }))
  await screen.findByText('定时任务已删除。')
  expect(screen.queryByDisplayValue('另一任务的草稿')).toBeNull()
  expect(cronService.remove).toHaveBeenCalledTimes(1)
  expect(cronService.create).not.toHaveBeenCalled()
})
```

<!-- fixture connections-mcp-ui.test.tsx -->
```tsx
it('M02: successful probe remains under the changed server address', async () => {
  let url = server.url!
  vi.mocked(mcpService.list).mockImplementation(async () => [{ ...server, url }])
  vi.mocked(mcpService.test).mockResolvedValue({ ok: true, tools: [{ name: 'old-tool' }] })
  vi.mocked(mcpService.readEntry).mockImplementation(async () => ({ url }))
  vi.mocked(mcpService.updateEntry).mockImplementation(async (_profile, _name, _old, next) => { url = String(next.url) })
  render(<McpPanel profile="owner" />)
  await screen.findByText('notes')
  fireEvent.click(screen.getByRole('button', { name: '测试连接' }))
  await screen.findByText('连接成功，可用工具 1 个')
  fireEvent.click(screen.getByRole('button', { name: '编辑 MCP' }))
  fireEvent.change(await screen.findByLabelText('服务器 URL'), { target: { value: 'https://changed.invalid/mcp' } })
  fireEvent.click(screen.getByRole('button', { name: '保存 MCP' }))
  await screen.findByText('MCP 配置已更新，新会话会读取新配置。')
  await screen.findByText('https://changed.invalid/…')
  expect(screen.getByText('连接成功，可用工具 1 个')).toBeTruthy()
  expect(screen.getByText('old-tool')).toBeTruthy()
  expect(mcpService.test).toHaveBeenCalledTimes(1)
})
```

---
_id: 01MA13XNJ7D27TV3
---
# 工程诊断复现记录

2026-11-17 · Hermes Lite 0.1.0 · Node 22.22.3 · Vitest 5.1.0 · darwin-arm64

将当前源码复制到独立临时目录，复用项目已安装的依赖。App 探针使用仓库现有的假传输层，保留真实 App、路由和编辑组件。服务探针使用内存事件或页数据。本轮没有向 Hermes 提交消息、访问真实群日志或写入业务文件。AUTO 表示可在本地隔离环境复现，CONTRACT 表示阅读了本机原生源码。以下探针全部断言现有异常出现。修复后应反转相应断言，纳入常规回归。

| 探针和证据层级 | 触发条件、观察结果与修复验收 |
| --- | --- |
| 项目重连丢未保存文本 · AUTO | 在有效项目的文件编辑器内改字，断开，再重连。让这个 owner 的 `projects.list` 暂时失败，其他读取成功。实测项目被提示“不存在或已删除”，原路由还在，编辑器卸载，零确认、零写盘。再次模拟断开后让同一项目成功返回，重新打开编辑器仅见磁盘原文。修复验收应覆盖失败期间仍可复制或继续编辑草稿，局部重试恢复原项目且保稿。失败结果被丢弃及列表被替换见 [App](../../../../src/app/App.tsx) 第147、151–153、582行。草稿存在 [FileEditor](../../../../src/components/FileEditor.tsx) 第20–41行。 |
| 群聊回执丢失后显式重试产生另一条事件 · AUTO、CONTRACT | 模拟第一次 `groups.send` 已收录但回执丢失，手动重试相同文字。替身按原生 `event_id` 去重，得到两个不同 ID、两条事件。项目在连接断开时有“请先查看群聊记录”提示，重试由用户点击触发。按钮直接回到发送，每次生成新 ID，没有按首次 ID 核对。验收应覆盖接受后丢回执、明确未接收、同一句话另发一条三种情况。原生 `tui_gateway/contracts/groups_bot_relay.py` 第294行定义幂等追加，[发送服务](../../../../src/services/gateway/domain-api.ts) 第661–664行、[群输入](../../../../src/components/GroupChatView.tsx) 第41–53、80行、[App](../../../../src/app/App.tsx) 第207、405–422行。 |
| 多页普通会话在外部归档后留下旧行 · AUTO | 加载同一 BOT 的全部102条，再从模拟原生普通列表移除位于首行的一条。执行与轮询、外部变更事件相同的 refresh，原生 total 变为101，显示数据仍有102条，含已归档行。当前页主动管理会话有额外 invalidate，覆盖的是另一条路径。验收应让外部归档/删除触发后，两种客户端清单一致，保留其他 BOT 的分页。[索引](../../../../src/app/hooks/useSessionIndex.ts) 第85–96行、[事件与界面写入回调](../../../../src/app/App.tsx) 第211–212、485–488行。 |
| 无新事件的长群聊反复回放全部历史 · AUTO | 模拟1,000条事件与每页200条的快照，两次读取分别请求游标 0、200、400、600、800，总计10次。App 定时器为3秒，已有请求期间会跳过下一次。这里只测调用次数；网络、首屏时长和设备开销未经测量。验收应让已打开群在后续空轮询时从上次游标读取，处理新事件和断线补读。[读取服务](../../../../src/services/gateway/domain-api.ts) 第632–657行、[轮询](../../../../src/app/App.tsx) 第391–403行。 |
| 群成员实际失败没有进入对话投影 · AUTO、CONTRACT | 提供原生日志对应的三类事件，用户消息、成员开始与成员失败。失败携带 `payload.error`，投影只留下用户消息。原生数据结构见 `gateway/hosted_room_discussion.py` 第70–78行。该夹具精简了事件坐标，仅验证投影行为。成员执行失败与客户端发送失败是两个阶段，验收需要在正确的成员和轮次显示前者并区分二者。[事件投影](../../../../src/services/gateway/domain-api.ts) 第644–648行、[群行状态](../../../../src/app/App.tsx) 第543–545行、[群详情的设计期望](../../../DESIGN.md)。 |
| 无关的看板读取阻塞 BOT 深链 · AUTO | 模拟 BOT 与项目、群清单均已就绪，让 Kanban 请求保持未完成。程序已读取 BOT，但资料页“去聊天”仍不可见；仅释放看板响应，按钮出现。验收可延迟或挂起可选插件请求，确认已准备好的 BOT 资料仍可打开。未测量真实等待时长。[启动顺序](../../../../src/app/App.tsx) 第143–161、614行。 |

## 实际执行

在临时目录 `/tmp/hermes-lite-diagnosis-eng.YN2hvc` 中执行 `./node_modules/.bin/vitest run --reporter=verbose`。初次3个文件、4条复现断言成立，耗时2.55秒。补充成员失败和慢看板两条后，3个文件、6条复现断言成立，耗时1.78秒。自动化层级没有覆盖真实断网、真实跨端归档或第三方模型执行。项目正式回归总数单独统计。

归档后，直接从本页提取命令运行，输出摘要如下，退出码为0。

```text
Test Files  3 passed (3)
     Tests  6 passed (6)
  Duration  2.18s
```

## 重现方法

在已安装依赖的 `hermes-lite/` 中运行下列命令。它复制当前实现并取本页后半部分的断言，临时目录由 Python 自动清理。App 夹具来自 [App 生命周期测试](../../../../tests/App.lifecycle.test.tsx)。

```sh
python3 - <<'PYRUN'
from pathlib import Path
import re
import shutil
import subprocess
import tempfile

app = Path.cwd().resolve()
evidence = app / "docs/qa/evidence/system-diagnosis-20261117/engineering-probes.md"
blocks = re.findall(r"^<!-- probe: ([A-Za-z.]+) -->\n```tsx?\n(.*?)^\`\`\`$", evidence.read_text(), re.M | re.S)
assert len(blocks) == 3
fixture = (app / "tests/App.lifecycle.test.tsx").read_text()
common, marker, _ = fixture.partition("describe('App authentication lifecycle")
assert marker

with tempfile.TemporaryDirectory(prefix="hermes-engineering-") as name:
    tmp = Path(name)
    shutil.copytree(app / "src", tmp / "src")
    for filename in ("package.json", "vite.config.ts", "tsconfig.json"):
        shutil.copy2(app / filename, tmp / filename)
    (tmp / "node_modules").symlink_to(app / "node_modules", target_is_directory=True)
    (tmp / "tests").mkdir()
    for filename, source in blocks:
        header = common if filename == "App.probe.test.tsx" else ""
        (tmp / "tests" / filename).write_text(header + source)
    subprocess.run(["./node_modules/.bin/vitest", "run", "--reporter=verbose"], cwd=tmp, check=True)
PYRUN
```

<details>
<summary>展开可执行的隔离探针</summary>

<!-- probe: App.probe.test.tsx -->
```tsx
it('reconnect followed by one transient project-list rejection discards dirty project text', async () => {
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  const project = {id:'project', name:'审查项目', ownerProfile:'default', primaryPath:'/workspace', folders:1, sessions:0, color:'#888'}
  let failed = false
  backend.api.listProjects.mockImplementation(async (profile: string) => {
    if (profile !== 'default') return []
    if (failed) throw new Error('project list temporarily unavailable')
    return [project]
  })
  window.history.replaceState(null, '', '#/projects/default/project?file=%2Fworkspace%2Fa.md')
  render(<App />)
  fireEvent.click(await screen.findByRole('button', {name:'编辑文件',exact:true}))
  const input = screen.getByRole('textbox',{name:'编辑文件 /workspace/a.md'})
  fireEvent.change(input, {target:{value:'only in unsaved editor'}})
  expect((input as HTMLTextAreaElement).value).toBe('only in unsaved editor')
  failed = true
  act(() => { for (const handler of backend.stateHandlers) handler('closed') })
  fireEvent.click(screen.getByRole('button', {name:'重新连接',exact:true}))
  await screen.findByText('这个项目不存在或已删除。')
  expect(screen.queryByRole('textbox',{name:'编辑文件 /workspace/a.md'})).toBeNull()
  expect(confirm).not.toHaveBeenCalled()
  expect(backend.api.writeFile).not.toHaveBeenCalled()
  failed = false
  act(() => { for (const handler of backend.stateHandlers) handler('closed') })
  fireEvent.click(screen.getByRole('button', {name:'重新连接',exact:true}))
  fireEvent.click(await screen.findByRole('button', {name:'编辑文件',exact:true}))
  expect((screen.getByRole('textbox',{name:'编辑文件 /workspace/a.md'}) as HTMLTextAreaElement).value).toBe('磁盘原文')
})

it('a ready BOT deep link waits for a still-pending Kanban response', async () => {
  const boards=deferred<unknown[]>()
  backend.api.listBoards.mockReturnValueOnce(boards.promise)
  window.history.replaceState(null, '', '#/bots/designer')
  render(<App />)
  await waitFor(()=>expect(backend.api.listBoards).toHaveBeenCalled())
  expect(backend.api.listBots).toHaveBeenCalledOnce()
  expect(screen.queryByRole('button', {name:'去聊天'})).toBeNull()
  await act(async()=>boards.resolve([]))
  expect((await screen.findAllByRole('button', {name:'去聊天'})).length).toBeGreaterThan(0)
})
```

<!-- probe: index.probe.test.tsx -->
```tsx
// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react'
import { expect, it } from 'vitest'
import { useSessionIndex } from '../src/app/hooks/useSessionIndex'

it('an externally archived row survives polling a profile with more than one page', async () => {
  let ids = Array.from({length:102}, (_, i)=>String(i))
  const api = {listSessionPage: async (_p: string, offset = 0) => ({
    sessions: ids.slice(offset, offset+100).map(id=>({id,title:id,preview:''})),
    total: ids.length, nextOffset: offset+100<ids.length ? offset+100 : undefined
  })}
  const {result,unmount} = renderHook(()=>useSessionIndex(api, {enabled:true,profiles:['audit']}))
  await waitFor(()=>expect(result.current.statesByProfile.audit?.loaded).toBe(true))
  await act(async ()=>{await result.current.loadMore('audit')})
  ids = ids.filter(id=>id!=='0')
  await act(async ()=>{await result.current.refresh('audit')})
  expect(result.current.statesByProfile.audit.total).toBe(101)
  expect(result.current.sessionsByProfile.audit.length).toBe(102)
  expect(result.current.sessionsByProfile.audit.some(x=>x.id==='0')).toBe(true)
  unmount()
})
```

<!-- probe: group.probe.test.ts -->
```ts
import { expect, it, vi } from 'vitest'
import { HermesDomainApi } from '../src/services/gateway/domain-api'

it('an explicit retry of an accepted but unacknowledged message appends another event under native event-id deduplication', async () => {
  const accepted = new Set()
  let calls = 0
  const request = vi.fn(async (_method: string, params: Record<string,unknown>)=>{
    accepted.add(params.event_id)
    if (++calls===1) throw new Error('receipt lost')
    return {accepted:true}
  })
  const api = new HermesDomainApi({ request } as any)
  await expect(api.sendGroupMessage('bot','audit','same draft')).rejects.toThrow('receipt lost')
  await api.sendGroupMessage('bot','audit','same draft')
  expect(accepted.size).toBe(2)
})

it('a second unchanged poll of 1000 group events repeats all five pages', async () => {
  const cursors: number[] = []
  const request = vi.fn(async (_method: string, params: {since_seq:number})=>{
    const from = params.since_seq
    cursors.push(from)
    return {cursor:from+200,latest_seq:1000,has_more:from+200<1000,events:
      Array.from({length:200},(_,i)=>({event_id:String(from+i+1),kind:'message.member',payload:{text:'a'}}))}
  })
  const api = new HermesDomainApi({ request } as any)
  await api.groupLog('bot','audit')
  await api.groupLog('bot','audit')
  expect(cursors).toEqual([0,200,400,600,800,0,200,400,600,800])
})

it('room member failure with a native error payload disappears from the group activity projection', async () => {
  const request = async () => ({events:[
    { event_id:'user', kind:'message.user', payload:{text:'test'} },
    { event_id:'start', kind:'turn.started', payload:{ member_id:'test-member', task_id:'task-1'} },
    { event_id:'fail', kind:'turn.failed', payload:{ member_id:'test-member', task_id:'task-1', error:'provider unavailable'} }
  ],cursor:3, latest_seq:3, has_more:false})
  const api = new HermesDomainApi({ request } as any)
  expect((await api.groupLog('bot','audit')).map(e=>e.id)).toEqual(['user'])
})
```

</details>

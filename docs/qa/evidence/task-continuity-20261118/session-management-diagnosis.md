---
_id: 01MA13XNHRAKEAVD
---
# 首轮全量编辑输入框时序诊断

状态：测试同步修正；生产源码未改，未确认生产根因。

`full-first.log/json` 是首轮 `full-final.log/json` 的逐字节原样拷贝：78 文件，逐 assertion 999 通过 / 1 失败。唯一失败是 `App.session-management.test.tsx` 的 `does not clear an edited file when title changes, preserves it while archiving, and blocks deleting its conversation`，栈在原第 179 行：单次点击“编辑文件”后立即通过同步 `field/getByRole` 读取 textarea。失败 DOM 仍有“编辑文件”按钮，没有 textarea 或“取消编辑”；测试尚未执行改名、归档或删除相关动作，不能将其归为这些业务操作丢草稿。

修正前直接运行原测试文件，8/8 通过（`session-management-before.log/json`）。随后一次临时探针运行也为 8/8（`session-management-probe.log/json`）：点击前按钮 `isConnected=true`，为当前查询节点，文件 `aria-busy=false`；点击被原节点接收一次，点击后同节点仍连接，textarea 与取消编辑动作都出现。没有复现 detached button、点击丢失或身份变化，无法据此确认首轮失败是某个特定 React 机制。探针补丁保留在 `session-management-probe.patch`，已从测试源码移除。

对照前轮 `message-reading-20261118/navigation-diagnosis.md`，两者都在单次点击后的同步 UI 读取处失败，定向未复现；相同形态不是相同生产根因的证据。FileEditor 使用外部状态订阅驱动渲染，测试要验证的是编辑 UI 可用后输入并保稿，而不是点击函数返回时 React 必须已经提交全部 UI。

最终仅将该 case 第一次获取编辑 textarea 改为 `await screen.findByRole(...)`，等待可观察 UI 结果；使用默认时限、不重复点击、不延长超时。后续 beforeunload、改名、归档保稿、删除禁用、取消离开、无文件写入和原生变更数断言完全保留。若点击确实丢失，默认等待仍会失败；没有新增重试操作掩盖它。

修正后定向证据为 `session-management-targeted.log/json`。此更改消除了测试额外要求同步渲染的假设，不宣称修复了已确认的生产 bug。最终全量与构建由根 Agent 另行执行。

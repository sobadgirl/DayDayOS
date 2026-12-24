---
_id: 01MA13XNS86FFQTC
---
# App.navigation 首轮偶发失败诊断

状态：AUTO 诊断与测试同步修正；没有修改生产源码，没有确认生产根因。

首轮全量 `full-first.json` 的逐项结果为 960 通过 / 1 失败，共 76 个文件、961 个测试。唯一失败位于 `App.navigation.test.tsx` 的 `preserves an edited conversation file while same-identity reconnect reloads metadata-only cwd`：点击“编辑文件”后立即读取 textarea 失败，尚未执行断线或重连动作。原始失败日志/JSON 保留，不改写为通过。

修正前独立执行该测试文件，48/48 通过，见 `navigation-diagnosis-first.log/json`。随后临时包装真实 file-editor-state 的 create / subscribe / update，仅记录 store 身份、订阅数和点击对象连接状态：4 文件 86/86 通过（`navigation-probe.log/json`）；同一 case 重复 24 次仍全部通过（`navigation-probe-repeat.log/json`）。所有观测均为同一个 store、按钮仍连接且为当前节点、点击时已有一个订阅、editing 正常更新并出现 textarea。没有捕获到 detached button、重挂或未订阅状态，不能据此确认全量失败成因。

临时探针完整补丁保存在 `navigation-probe.patch`，已经从测试源码移除。重复诊断次数不计入正式场景或全量测试数量。

最终只将该 case 点击后的 `screen.getByRole('textbox', ...)` 改为 `await screen.findByRole('textbox', ...)`，等待可观察的编辑 UI 结果；保留默认等待时限、不重复点击、不修改其他重连、草稿保留和无写入断言。此修正移除了测试对同步提交的额外假设，不能称为生产缺陷修复。修正后定向结果见 `navigation-targeted.log/json`，最终全量由根 Agent 另行执行。

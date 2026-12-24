---
_id: 01MA4DG6S670H7G0
---
# DayDayOS Profile / BOT 标签协议

DayDayOS 的 BOT 目录页支持按标签筛选与备注，**不依赖本地浏览器存储，也不使用原生分组（`sectionName` / `hermes-bots`）**。

## 真源位置与数据结构

- **唯一真源**：每个 profile 目录下 `profile.yaml` 中的 `ui_meta['daydayos'].tags`，类型为字符串数组：
  ```yaml
  ui_meta:
    daydayos:
      tags:
        - "研发"
        - "日常"
  ```
- **全局标签列表**：由全部 BOT（profile）的 `tags` 合并去重得出，不单独保存一份标签字典；没有任何 BOT 使用的标签即不存在。

## 读写与隔离规则

1. **命名空间隔离**：只能读写 `ui_meta['daydayos']`，**严禁修改或覆盖 `ui_meta['hermes-bots']`**（原生 BOT 分组归属）或 `sectionName`。
2. **通过 Hermes 原生接口读写**：
   - 读取：`profiles.list`
   - 写入：`profiles.configure`（逐个 profile 提交，携带 `ui_meta_expected_revisions` 做并发版本校验；若版本冲突需重读后重试）。
3. **无业务逻辑**：标签仅用于前端筛选与备注展示，不绑定自动授权、路由或调度逻辑。

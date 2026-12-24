---
_id: 01MA4DG6S9TECEZ0
---
# DayDayOS 项目成员与快速访问固定协议

DayDayOS 尽可能复用 Hermes 原生项目（`projects.db`），仅在以下两处增加了轻量元数据，**均不自建独立数据库**。

## 1. 项目成员（`projectMembers`）

这是 DayDayOS **唯一新增的持久化业务关系**。

- **存储位置**：项目 **owner** 所在 profile 的 `profile.yaml` 中：
  ```yaml
  ui_meta:
    daydayos:
      projectMembers:
        <projectId>:
          - profileId: "<member_profile_id>"
  ```
- **版本校验**：写入时需经 `profiles.configure` 携带 `ui_meta_expected_revisions` 校验版本，只写 `daydayos` 命名空间，不改动 `hermes-bots`。
- **关键边界（勿误解）**：
  - **只有 owner 和 member**，没有“管理者”角色；owner 沿用 Hermes 原生 `profile-project` 归属，不强制迁回 `default`。
  - **仅表达参与关系**：不代表自动授权、跨 BOT 权限放行或自动任务调度；多人协作讨论应使用原生 **Bot Group**。

## 2. 快速访问固定（`pinnedProject`）

- **存储位置**：Hermes 整机界面偏好接口 `/api/ui-preferences`，每个固定项目对应一个键：
  ```text
  daydayos.pinnedProject.<profile>.<projectId>
  ```
- **不要**把固定状态写进浏览器 `localStorage` 或 `profile.yaml`；侧栏「快速访问」只为已固定项目单独成组，其余最近对话归入「其他对话」。

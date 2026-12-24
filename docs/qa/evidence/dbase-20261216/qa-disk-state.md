---
_id: 01MA13XNVJNZFD25
---
# .dbase 真实验收：隔离项目的磁盘状态（2026-12-16，记录后删除该项目）

## 文件树
.
.index.jsonl
README.md
旧库
旧库/.index.jsonl
旧库/任务
旧库/任务/.index.jsonl
旧库/任务/任务
旧库/任务/任务.dbase
旧库/任务/任务/_config.yaml
旧库/任务/任务/v439vw23b_order.jsonl
旧库/任务/导入,二.md
旧库/任务/导入一.md
旧库/任务/未命名 2.md
旧库/任务/未命名 3.md
旧库/任务/未命名.md
旧库/旧库.base
旧库/旧库.dbase
旧库/旧记录一.md
旧库/旧记录二.md

## 旧库/任务/任务.dbase
_id: 01M9ZKPQRQZY5CFA
schema:
  version: 1
  properties:
    - name: 状态
      type: status
      options:
        - name: 未开始
          color: gray
          group: todo
        - name: 进行中
          color: blue
          group: doing
        - name: 已完成
          color: green
          group: done
        - name: 搁置
          color: red
          group: todo
    - name: 标签
      type: multi_select
      options: []
    - name: 日期
      type: date
    - name: 价格
      type: number
    - name: 数量
      type: number
    - name: 总价
      type: formula
      formula: prop("价格") * prop("数量")
    - name: 备注
      type: text
  automations:
    - name: 自动化 1
      on: change
      property: 状态
      value: 已完成
      actions:
        - set: 日期
          value: "@today"
filters:
  and:
    - file.folder == this.file.folder
    - file.ext == "md"
views:
  - type: table
    name: 表格
    order: &ref_0
      - file.name
      - 状态
      - 标签
      - 日期
      - 价格
      - 数量
      - 总价
    summaries:
      总价: Sum
    id: v439vw23b
  - type: kanban
    name: 看板
    groupBy:
      property: 状态
      direction: ASC
    order:
      - file.name
      - 标签
      - 日期
    id: v61ewy77g
  - type: calendar
    name: 日历
    order:
      - file.name
    start: 日期
    id: vshrfyufn
  - type: chart
    name: 图表
    order:
      - file.name
    id: vhjtzdybs
    x: 状态
    measure: sum
    y: 总价
  - type: feed
    name: 动态
    order: *ref_0
    id: vmd8ej5zz

## 旧库/任务/任务/v439vw23b_order.jsonl
{"组":"","顺序":["01M9ZKQRXB3DFTP9","01M9ZKQYS4MVGDFD","01M9ZKQVTY57K17W"]}

## 旧库/任务/任务/_config.yaml
属于: "01M9ZKPQRQZY5CFA"

## 旧库/任务/未命名.md
---
_id: 01M9ZKQRXB3DFTP9
价格: 3
数量: 2
状态: 进行中
日期: 2026-12-17
icon: 📌
---

## 旧库/任务/导入,二.md
---
_id: 01M9ZMBPQ2E79QS2
价格: 5
数量: 4
状态: 搁置
备注: 带,逗号
---

## 旧库/旧库.dbase
_id: 01M9ZMEJHESCPEKC
schema:
  version: 1
  properties:
    - name: 状态
      type: select
      options:
        - name: 待办
          color: gray
        - name: 完成
          color: green
    - name: 金额
      type: number
filters:
  and:
    - file.folder == this.file.folder
    - file.ext == "md"
views:
  - type: table
    name: 全部
    order:
      - file.name
      - 状态
      - 金额
    id: vjjr8s7jg

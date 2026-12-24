import type { FilterOperator } from '@type32/obsidian-bases-parser'

export const FILTER_LABELS: Record<FilterOperator, string> = {
  equals: '等于', notEquals: '不等于', lessThan: '小于', lessOrEqual: '小于等于', greaterThan: '大于', greaterOrEqual: '大于等于', startsWith: '开头是', endsWith: '结尾是',
  contains: '包含', containsAny: '包含任一', containsAll: '全部包含', isEmpty: '为空', notStartsWith: '开头不是', notEndsWith: '结尾不是', notContains: '不包含',
  notContainsAny: '不含任一', notContainsAll: '未全部包含', isNotEmpty: '不为空', linksTo: '链接到', inFolder: '在文件夹', hasTag: '带标签', hasProperty: '有属性',
  notLinksTo: '未链接到', notInFolder: '不在文件夹', notHasTag: '不带标签', notHasProperty: '没有属性',
}

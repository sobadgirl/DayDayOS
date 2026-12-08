import { useBase } from '../session'

/** 日历、甘特图缺少日期属性时的提示。 */
export function DateFieldHint() {
  const { editable } = useBase()
  return <p className="base-empty">还没有日期属性。{editable ? '在右上角“设置”里选择开始日期，或先给笔记添加一个日期属性。' : '这个视图需要一个日期属性。'}</p>
}

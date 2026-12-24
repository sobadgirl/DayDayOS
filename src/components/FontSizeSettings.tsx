import { useState } from 'react'
import {
  DEFAULT_FONT_SIZES,
  FONT_SIZE_RANGES,
  formatFontSize,
  isDefaultFontSizes,
  readFontSizes,
  saveFontSizes,
  type FontSizeSettings,
} from '../features/appearance/font-size'
import './system-settings.css'

const ITEMS: Array<{
  key: keyof FontSizeSettings
  label: string
  description: string
  preview: string
}> = [
  {
    key: 'system',
    label: '系统文字',
    description: '控制侧边栏、目录树、菜单、按钮与弹窗文字。',
    preview: '侧边栏导航 · 目录树文件夹 · 菜单选项',
  },
  {
    key: 'chat',
    label: '对话文字',
    description: '控制对话消息正文与输入框文字。',
    preview: '你好，这段回复会按对话文字大小显示。',
  },
  {
    key: 'editor',
    label: '编辑器文字',
    description: '控制 Markdown 实时预览、阅读视图与源码正文。',
    preview: '文档正文段落与标题会按此大小等比缩放。',
  },
]

export function FontSizeSettingsSection() {
  const [sizes, setSizes] = useState<FontSizeSettings>(() => readFontSizes())

  const update = (key: keyof FontSizeSettings, value: number) => {
    setSizes(current => saveFontSizes({ ...current, [key]: value }))
  }

  const reset = () => {
    setSizes(saveFontSizes({ ...DEFAULT_FONT_SIZES }))
  }

  return (
    <section className="sys-settings-section" aria-label="文字大小">
      <div className="sys-settings-section-head">
        <h3>文字大小</h3>
        <button type="button" className="sys-font-reset" disabled={isDefaultFontSizes(sizes)} onClick={reset}>恢复默认</button>
      </div>
      <div className="sys-font-list">
        {ITEMS.map(({ key, label, description, preview }) => {
          const range = FONT_SIZE_RANGES[key]
          const value = sizes[key]
          const id = `sys-font-${key}`
          return (
            <div key={key} className="sys-font-item">
              <div className="sys-font-head">
                <label htmlFor={id}>{label}</label>
                <span className="sys-font-value" aria-live="polite">{formatFontSize(value)}</span>
              </div>
              <p className="sys-font-desc">{description}</p>
              <div className="sys-font-slider-row">
                <span className="sys-font-bound" aria-hidden="true">{range.min}</span>
                <input
                  id={id}
                  type="range"
                  min={range.min}
                  max={range.max}
                  step={range.step}
                  value={value}
                  aria-label={label}
                  onChange={event => update(key, Number(event.target.value))}
                />
                <span className="sys-font-bound" aria-hidden="true">{range.max}</span>
              </div>
              <p className={`sys-font-preview is-${key}`}>{preview}</p>
            </div>
          )
        })}
      </div>
    </section>
  )
}

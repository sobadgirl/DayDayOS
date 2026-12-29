/* 只读地显示一个属性值。 */
import { useEffect, useState } from 'react'
import { readImageUrl } from '../../../services/file-image'
import { toText } from '@type32/obsidian-bases-parser'
import { parseMarkdownImageList, type MarkdownImageRef } from '../../../components/markdown-image-syntax'
import { buildLightboxImages, PropertyImageList, PropertyImageThumb } from '../../../components/PropertyImages'
import { formatDate } from '../model/dates'
import type { Value } from '../model/properties'
import { COLORS, type Color } from '../model/schema'
import { useBase } from '../session'

const TONES = 8
/** 同一个文字总是同一种标签颜色。 */
export const toneOf = (text: string) => [...text].reduce((sum, char) => (sum * 31 + char.codePointAt(0)!) >>> 0, 7) % TONES

export const Chip = ({ text }: { text: string }) => <span className="base-chip" data-tone={toneOf(text)}>{text}</span>

/** 定义过的选项用它的颜色；不在定义里的值显示成灰色。 */
export const OptionChip = ({ text, color }: { text: string; color?: Color }) => <span className="base-chip" data-tone={color ? COLORS.indexOf(color) : 0}>{text}</span>

export const noteName = (path: string) => path.split('/').at(-1)!.replace(/\.md$/i, '')

const IMAGE = /\.(avif|bmp|gif|jpe?g|png|svg|webp)$/i
/** 只显示库里的图片和 data: 图片；网络图片不自动加载。 */
export function VaultImage({ source, from, className }: { source: string; from: string; className?: string }) {
  const { vault, owner } = useBase()
  const direct = source.startsWith('data:image/') ? source : undefined
  const path = direct || /^[a-z][a-z0-9+.-]+:/i.test(source) ? null : vault.host.resolve(source, from)
  const [url, setUrl] = useState(direct)
  useEffect(() => {
    setUrl(direct)
    if (!path || !IMAGE.test(path)) return
    const controller = new AbortController()
    void readImageUrl(`${vault.root}/${path}`, owner, controller.signal)
      .then(url => { if (!controller.signal.aborted) setUrl(url) })
      .catch(() => undefined)
    return () => controller.abort()
  }, [path, direct, owner, vault.root])
  return url ? <img className={className} src={url} alt="" loading="lazy" draggable={false} /> : null
}

function FileLink({ path, label }: { path: string | null; label: string }) {
  const { openFile } = useBase()
  return path
    ? <button type="button" className="base-link" title={path} onClick={event => { event.stopPropagation(); openFile(path, event.altKey || event.shiftKey ? { newTab: true } : undefined) }}>{label}</button>
    : <span className="base-link is-missing" title="找不到链接目标">{label}</span>
}

export function ValueView({ value, from, inList = false }: { value: Value; from: string; inList?: boolean }) {
  const { vault, owner } = useBase()
  const filePath = `${vault.root}/${from}`
  switch (value.type) {
    case 'Null': return null
    case 'Boolean': return <input type="checkbox" className="base-check" checked={value.value} readOnly tabIndex={-1} aria-label={value.value ? '是' : '否'} />
    case 'Number': return <span className="base-number">{Number.isFinite(value.value) ? String(value.value) : toText(value)}</span>
    case 'String': {
      if (!value.value) return null
      if (!value.tag) {
        const images = parseMarkdownImageList(value.value)
        if (images) {
          return <PropertyImageList compact images={images} filePath={filePath} root={vault.root} profile={owner} />
        }
      }
      return value.tag ? <Chip text={value.value.replace(/^#/, '')} /> : inList ? <Chip text={value.value} /> : <span className="base-text">{value.value}</span>
    }
    case 'Date': return <span>{value.relative ? toText(value) : formatDate(value.ms, value.time)}</span>
    case 'URL': return /^(https?|mailto|obsidian):/i.test(value.value)
      ? <a className="base-link" href={value.value} target="_blank" rel="noreferrer" onClick={event => event.stopPropagation()}>{value.value}</a>
      : <span>{value.value}</span>
    case 'Link': return <FileLink path={vault.host.resolve(value.path.split('#')[0], value.from)} label={value.display ?? noteName(value.path)} />
    case 'File': return <FileLink path={value.path} label={noteName(value.path)} />
    case 'List': {
      const allImages: MarkdownImageRef[] = []
      const parsedAt = value.items.map(item => {
        if (item.type !== 'String' || item.tag) return null
        const images = parseMarkdownImageList(item.value)
        if (!images) return null
        const start = allImages.length
        allImages.push(...images)
        return { start, images }
      })
      if (!allImages.length) {
        return <span className="base-list-value">{value.items.map((item, index) => <ValueView key={index} value={item} from={from} inList />)}</span>
      }
      const lightboxImages = buildLightboxImages(allImages, filePath, vault.root, owner)
      return (
        <span className="base-list-value md-prop-images is-compact">
          {value.items.map((item, index) => {
            const parsed = parsedAt[index]
            if (!parsed) return <ValueView key={index} value={item} from={from} inList />
            return parsed.images.map((image, subIndex) => (
              <PropertyImageThumb
                key={`${index}:${subIndex}:${image.raw}`}
                image={image}
                filePath={filePath}
                root={vault.root}
                profile={owner}
                lightboxImages={lightboxImages}
                lightboxIndex={parsed.start + subIndex}
              />
            ))
          })}
        </span>
      )
    }
    case 'Image': return <VaultImage source={value.src} from={from} className="base-inline-image" />
    case 'Error': return <span className="base-error-value" title={value.message}>公式出错</span>
    default: return <span className="base-text">{toText(value)}</span>
  }
}

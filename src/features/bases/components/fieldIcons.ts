/* 字段类型与内置属性的统一图标映射：表头、记录属性、模板、字段菜单与视图设置共用。 */
import {
  AlignLeft,
  ArrowUpRight,
  Calendar,
  CalendarClock,
  CalendarPlus,
  CaseSensitive,
  CircleDot,
  CornerDownLeft,
  ExternalLink,
  FileCode2,
  FileText,
  Fingerprint,
  Folder,
  HardDrive,
  Hash,
  History,
  Link2,
  ListChecks,
  Loader,
  Mail,
  MousePointerClick,
  Paperclip,
  Phone,
  Sigma,
  SquareCheck,
  Tags,
  Users,
  type LucideIcon,
} from 'lucide-react'
import { isName } from '../model/properties'
import type { FieldType } from '../model/schema'

export const FIELD_TYPE_ICONS: Record<FieldType, LucideIcon> = {
  text: AlignLeft,
  number: Hash,
  select: CircleDot,
  multi_select: ListChecks,
  status: Loader,
  checkbox: SquareCheck,
  date: Calendar,
  datetime: CalendarClock,
  url: Link2,
  email: Mail,
  phone: Phone,
  relation: ArrowUpRight,
  person: Users,
  files: Paperclip,
  id: Fingerprint,
  button: MousePointerClick,
  formula: Sigma,
  created_time: CalendarPlus,
  updated_time: History,
}

const FILE_PROPERTY_ICONS: Record<string, LucideIcon> = {
  'file.tags': Tags,
  'file.folder': Folder,
  'file.size': HardDrive,
  'file.ext': FileCode2,
  'file.ctime': CalendarPlus,
  'file.mtime': History,
  'file.links': ExternalLink,
  'file.backlinks': CornerDownLeft,
}

const LEGACY_TYPE_ALIASES: Record<string, LucideIcon> = {
  list: ListChecks,
  created: CalendarPlus,
  updated: History,
}

export function fieldIcon(kind: string): LucideIcon {
  return FIELD_TYPE_ICONS[kind as FieldType] ?? LEGACY_TYPE_ALIASES[kind] ?? AlignLeft
}

export function propertyIcon(property: string, kind: string): LucideIcon {
  if (isName(property)) return CaseSensitive
  if (property === 'tags') return Tags
  if (property in FILE_PROPERTY_ICONS) return FILE_PROPERTY_ICONS[property]
  if (property.startsWith('file.')) return FileText
  return fieldIcon(kind)
}

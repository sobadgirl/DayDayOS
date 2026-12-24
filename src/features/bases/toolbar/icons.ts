import { Calendar, ChartColumn, GanttChart, Kanban, LayoutGrid, List, Table2, Newspaper } from 'lucide-react'
import type { Layout } from '../model/config'

export const LAYOUT_ICONS: Record<Layout, typeof Table2> = { table: Table2, kanban: Kanban, cards: LayoutGrid, list: List, calendar: Calendar, timeline: GanttChart, chart: ChartColumn, feed: Newspaper }

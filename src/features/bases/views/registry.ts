import type { ComponentType } from 'react'
import type { BaseView } from '@type32/obsidian-bases-parser'
import { layoutOf, type Layout } from '../model/config'
import { BoardView } from './BoardView'
import { CalendarView } from './CalendarView'
import { CardsView } from './CardsView'
import { ChartView } from './ChartView'
import { FeedView } from './FeedView'
import { ListView } from './ListView'
import { TableView } from './TableView'
import { TimelineView } from './TimelineView'

const VIEWS: Record<Layout, ComponentType> = { table: TableView, kanban: BoardView, cards: CardsView, list: ListView, calendar: CalendarView, timeline: TimelineView, chart: ChartView, feed: FeedView }

/** 看板没有分组属性时退回表格。 */
export function viewComponent(view: BaseView) {
  const layout = layoutOf(view)
  return layout === 'kanban' && !view.groupBy ? TableView : VIEWS[layout]
}

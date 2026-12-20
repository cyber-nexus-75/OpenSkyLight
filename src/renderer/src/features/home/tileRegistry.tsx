import type { ComponentType } from 'react'
import type { CalendarViewKind, HomeTileType } from '@shared/types'
import { TILE_CATALOG } from '@shared/home'
import {
  BirdNetTile,
  CameraTile,
  TimerTile,
  ChoresProgressTile,
  ClockTile,
  ListTile,
  MealsTile,
  NewsTile,
  PhotoTile,
  StarBalancesTile,
  TodayEventsTile,
  WeatherTile,
  WeekAgendaTile,
  BirthdaysTile,
  WallNoteTile,
  WhiteboardTile,
  RemindersTile,
  RewardsTile,
  GroceriesTile,
  TasksTile,
  AssistantTile,
  type TileProps
} from './tiles'

export interface TileMeta {
  label: string
  description: string
  component: ComponentType<TileProps>
  /** view-mode tap navigates here */
  navTarget?: CalendarViewKind
}

/** The words come from `TILE_CATALOG`, the drawing from here: the phone's
 * editor shows the same labels without a renderer to import. */
export const TILE_REGISTRY: Record<HomeTileType, TileMeta> = {
  todayEvents: { ...TILE_CATALOG.todayEvents, component: TodayEventsTile, navTarget: 'day' },
  weekAgenda: { ...TILE_CATALOG.weekAgenda, component: WeekAgendaTile, navTarget: 'agenda' },
  weather: { ...TILE_CATALOG.weather, component: WeatherTile },
  choresProgress: { ...TILE_CATALOG.choresProgress, component: ChoresProgressTile, navTarget: 'chores' },
  starBalances: { ...TILE_CATALOG.starBalances, component: StarBalancesTile, navTarget: 'chores' },
  list: { ...TILE_CATALOG.list, component: ListTile, navTarget: 'lists' },
  meals: { ...TILE_CATALOG.meals, component: MealsTile, navTarget: 'week' },
  clock: { ...TILE_CATALOG.clock, component: ClockTile },
  photo: { ...TILE_CATALOG.photo, component: PhotoTile },
  news: { ...TILE_CATALOG.news, component: NewsTile },
  camera: { ...TILE_CATALOG.camera, component: CameraTile },
  birdnet: { ...TILE_CATALOG.birdnet, component: BirdNetTile },
  timer: { ...TILE_CATALOG.timer, component: TimerTile },
  birthdays: { ...TILE_CATALOG.birthdays, component: BirthdaysTile },
  wallnote: { ...TILE_CATALOG.wallnote, component: WallNoteTile },
  whiteboard: { ...TILE_CATALOG.whiteboard, component: WhiteboardTile },
  rewards: { ...TILE_CATALOG.rewards, component: RewardsTile, navTarget: 'rewards' },
  groceries: { ...TILE_CATALOG.groceries, component: GroceriesTile, navTarget: 'groceries' },
  tasks: { ...TILE_CATALOG.tasks, component: TasksTile, navTarget: 'tasks' },
  reminders: { ...TILE_CATALOG.reminders, component: RemindersTile, navTarget: 'reminders' },
  assistant: { ...TILE_CATALOG.assistant, component: AssistantTile, navTarget: 'assistant' }
}

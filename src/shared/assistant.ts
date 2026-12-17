import type { AssistantAction } from './types'

/**
 * How a proposed action reads before anyone confirms it. Shared (not in the
 * view) so the wording is testable and the same everywhere it is shown.
 */
export function describeAssistantAction(
  action: AssistantAction,
  lists: { id: string; name: string }[]
): string {
  switch (action.kind) {
    case 'event': {
      const when = action.startTime ? `${action.date} at ${action.startTime}` : `${action.date} (all day)`
      return `Calendar: “${action.title}” on ${when}`
    }
    case 'chore':
      return `Chore: “${action.title}” · ★${action.starsValue}`
    case 'reward':
      return `Reward: “${action.title}” for ★${action.costStars}`
    case 'reminder':
      return `Reminder: “${action.title}” at ${action.atTime}, from ${action.anchorDate}`
    case 'listItem': {
      const list = lists.find((l) => l.id === action.listId)
      return `Add “${action.text}” to ${list ? list.name : 'a list'}`
    }
  }
}

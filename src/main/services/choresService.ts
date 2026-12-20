import { and, asc, eq, isNull, or } from 'drizzle-orm'
import { DateTime } from 'luxon'
import type { AppDb } from '../db/client'
import { choreCompletions, choreLinks, chores, starLedger } from '../db/schema'
import { uuidv7 } from '@shared/uuid'
import { sanitizeEmoji } from '@shared/emoji'
import { isoUtc } from '@shared/dates'
import { buildRRuleString, parseRRuleString } from '@shared/recurrence/build'
import { expandOccurrences } from '@shared/recurrence/expand'
import type {
  ChoreCreateInput,
  ChoreDto,
  ChoreUpdateInput,
  DayChoreDto,
  StarBalanceDto,
  StreakDto,
  TaskItemDto
} from '@shared/types'
import { invalid, notFound } from './errors'

type ChoreRow = typeof chores.$inferSelect
type Tx = Parameters<Parameters<AppDb['transaction']>[0]>[0]

export function createChoresService(db: AppDb, deviceTz: () => string) {
  function linksFor(choreId: string, linkRows: (typeof choreLinks.$inferSelect)[]): string[] {
    const ids = new Set<string>()
    for (const l of linkRows) {
      if (l.choreId === choreId) ids.add(l.linkedChoreId)
      else if (l.linkedChoreId === choreId) ids.add(l.choreId)
    }
    ids.delete(choreId)
    return [...ids]
  }


  /** 2+ ids = rotation chore. null = fixed assignment. */
  function rotationOf(row: ChoreRow): string[] | null {
    if (!row.rotationPersonIds) return null
    try {
      const parsed = JSON.parse(row.rotationPersonIds) as string[]
      return Array.isArray(parsed) && parsed.length >= 2 ? parsed : null
    } catch {
      return null
    }
  }

  /** The multi-assign list: the people who each owe this chore. [] = not multi-assigned. */
  function assigneesOf(row: ChoreRow): string[] {
    if (!row.assigneeIds) return []
    try {
      const parsed = JSON.parse(row.assigneeIds) as string[]
      return Array.isArray(parsed) ? [...new Set(parsed.filter((id) => typeof id === 'string'))] : []
    } catch {
      return []
    }
  }

  /**
   * Everyone who owes this chore on this date: a rotation picks one by ISO week,
   * a multi-assign lists them all, otherwise the fixed person.
   */
  function assigneesFor(row: ChoreRow, date: string): string[] {
    const rotation = rotationOf(row)
    if (rotation) {
      const week = Math.floor(DateTime.fromISO(date, { zone: deviceTz() }).startOf('week').toMillis() / (7 * 24 * 3600 * 1000))
      return [rotation[Math.abs(week) % rotation.length]!]
    }
    const multi = assigneesOf(row)
    if (multi.length > 0) return multi
    return row.personId ? [row.personId] : []
  }

  /** Who owes this chore on this date when one answer is enough (fixed/rotation contexts). */
  function assigneeFor(row: ChoreRow, date: string): string | null {
    return assigneesFor(row, date)[0] ?? null
  }

  function toDto(row: ChoreRow, linkRows: (typeof choreLinks.$inferSelect)[]): ChoreDto {
    const zone = deviceTz()
    return {
      id: row.id,
      title: row.title,
      icon: row.icon,
      personId: row.personId,
      rotationPersonIds: rotationOf(row) ?? [],
      assigneeIds: assigneesOf(row),
      starsValue: row.starsValue,
      recurrence: row.scheduleRrule ? parseRRuleString(row.scheduleRrule, zone) : null,
      anchorDate: row.dueDate ?? DateTime.fromISO(row.createdAt).setZone(zone).toISODate()!,
      routine: row.routine,
      upForGrabs: row.upForGrabs,
      repeatAfter: row.repeatAfter,
      recurFrom: row.recurFrom ?? 'scheduled',
      recurDelayDays: row.recurDelayDays,
      linkedChoreIds: linksFor(row.id, linkRows),
      active: row.active,
      sortOrder: row.sortOrder
    }
  }

  /** Replace the symmetric link set of a chore (stored in both directions). */
  function setLinks(tx: Tx, choreId: string, linkedIds: string[]): void {
    tx.delete(choreLinks).where(or(eq(choreLinks.choreId, choreId), eq(choreLinks.linkedChoreId, choreId))).run()
    const unique = [...new Set(linkedIds.filter((id) => id !== choreId))]
    const now = isoUtc(DateTime.utc())
    for (const other of unique) {
      tx.insert(choreLinks).values({ id: uuidv7(), choreId, linkedChoreId: other, createdAt: now }).run()
      tx.insert(choreLinks).values({ id: uuidv7(), choreId: other, linkedChoreId: choreId, createdAt: now }).run()
    }
  }

  function allLinks(): (typeof choreLinks.$inferSelect)[] {
    return db.select().from(choreLinks).all()
  }

  function list(): ChoreDto[] {
    const linkRows = allLinks()
    return db
      .select()
      .from(chores)
      .where(isNull(chores.deletedAt))
      .orderBy(asc(chores.sortOrder), asc(chores.createdAt))
      .all()
      .map((row) => toDto(row, linkRows))
  }

  /** Dedupe a multi-assign list; 0 or 1 id means "not multi-assigned". */
  function normalizeAssignees(ids: string[] | undefined): string[] {
    if (!ids || ids.length === 0) return []
    return [...new Set(ids)]
  }

  /**
   * The assignment-mode rules, in one place so create and update cannot drift:
   * multi-assign (2+ ids) excludes up-for-grabs, weekly rotation and
   * recur-from-completion — "three days after you last did it" has no meaning
   * when several people each owe the chore.
   */
  function checkAssignmentMode(mode: {
    upForGrabs: boolean
    personId: string | null
    rotation: string[] | null
    multi: string[]
    recurFrom: string
  }): void {
    const multi = mode.multi.length >= 2
    if (multi && mode.upForGrabs) throw invalid('A chore cannot be both up for grabs and assigned to specific people')
    if (multi && mode.rotation) throw invalid('A chore cannot both rotate weekly and be assigned to several people at once')
    if (multi && mode.recurFrom === 'completed') {
      throw invalid('A chore shared by several people cannot recur from completion — pick a schedule or an every-day repeat')
    }
    if (!mode.upForGrabs && !multi && !mode.personId && !mode.rotation) {
      throw invalid('Chore needs a person (or mark it up for grabs, or assign several people)')
    }
  }

  function create(input: ChoreCreateInput): ChoreDto {
    const zone = deviceTz()
    const anchor = input.anchorDate ?? DateTime.now().setZone(zone).toISODate()!
    const upForGrabs = input.upForGrabs ?? false
    const multi = normalizeAssignees(input.assigneeIds)
    const rotation = input.rotationPersonIds && input.rotationPersonIds.length >= 2 ? input.rotationPersonIds : null
    // a single assignee id is just the fixed person
    const personId = multi.length >= 2 ? null : upForGrabs ? null : multi.length === 1 ? multi[0]! : input.personId
    checkAssignmentMode({
      upForGrabs,
      personId,
      rotation,
      multi,
      recurFrom: input.recurFrom ?? 'scheduled'
    })
    const id = uuidv7()
    db.transaction((tx) => {
      tx.insert(chores)
        .values({
          id,
          title: input.title,
          icon: sanitizeEmoji(input.icon),
          personId,
          assigneeIds: multi.length >= 2 ? JSON.stringify(multi) : null,
          starsValue: input.starsValue,
          scheduleRrule: input.recurrence ? buildRRuleString(input.recurrence, zone) : null,
          dueDate: anchor,
          routine: input.routine ?? null,
          upForGrabs,
          repeatAfter: input.repeatAfter ?? false,
          recurFrom: input.recurFrom ?? 'scheduled',
          recurDelayDays: input.recurDelayDays ?? 1,
          active: true,
          createdAt: isoUtc(DateTime.utc())
        })
        .run()
      if (input.linkedChoreIds?.length) setLinks(tx, id, input.linkedChoreIds)
    })
    const [row] = db.select().from(chores).where(eq(chores.id, id)).all()
    return toDto(row, allLinks())
  }

  function update(input: ChoreUpdateInput): ChoreDto {
    const zone = deviceTz()
    const [existing] = db.select().from(chores).where(and(eq(chores.id, input.id), isNull(chores.deletedAt))).all()
    if (!existing) throw notFound('Chore')
    const patch: Partial<typeof chores.$inferInsert> = {}
    if (input.title !== undefined) patch.title = input.title
    if (input.icon !== undefined) patch.icon = sanitizeEmoji(input.icon)
    if (input.personId !== undefined) patch.personId = input.personId
    if (input.rotationPersonIds !== undefined) {
      patch.rotationPersonIds =
        input.rotationPersonIds.length >= 2 ? JSON.stringify(input.rotationPersonIds) : null
    }
    if (input.starsValue !== undefined) patch.starsValue = input.starsValue
    if (input.recurrence !== undefined) {
      patch.scheduleRrule = input.recurrence ? buildRRuleString(input.recurrence, zone) : null
    }
    if (input.anchorDate !== undefined) patch.dueDate = input.anchorDate
    if (input.routine !== undefined) patch.routine = input.routine
    if (input.upForGrabs !== undefined) {
      patch.upForGrabs = input.upForGrabs
      if (input.upForGrabs) patch.personId = null
    }
    if (input.repeatAfter !== undefined) patch.repeatAfter = input.repeatAfter
    if (input.recurFrom !== undefined) patch.recurFrom = input.recurFrom
    if (input.recurDelayDays !== undefined) patch.recurDelayDays = input.recurDelayDays
    if (input.active !== undefined) patch.active = input.active

    // Assignment mode: whichever mode the input names wins and clears the others,
    // the same way up-for-grabs already cleared the fixed person.
    if (input.assigneeIds !== undefined) {
      const multi = normalizeAssignees(input.assigneeIds)
      if (multi.length >= 2) {
        patch.assigneeIds = JSON.stringify(multi)
        patch.personId = null
        patch.rotationPersonIds = null
        patch.upForGrabs = false
      } else {
        patch.assigneeIds = null
        if (multi.length === 1) patch.personId = multi[0]!
      }
    } else if (input.upForGrabs === true) {
      patch.assigneeIds = null
      patch.rotationPersonIds = null
    } else if (input.personId !== undefined && input.personId !== null) {
      patch.assigneeIds = null
    } else if (input.rotationPersonIds !== undefined && input.rotationPersonIds.length >= 2) {
      patch.assigneeIds = null
    }

    // validate the state the patch produces, not just the patch itself
    const nextMulti = patch.assigneeIds !== undefined ? normalizeAssignees(patch.assigneeIds ? JSON.parse(patch.assigneeIds) : []) : assigneesOf(existing)
    checkAssignmentMode({
      upForGrabs: (patch.upForGrabs ?? existing.upForGrabs) === true,
      personId: patch.personId !== undefined ? patch.personId : existing.personId,
      rotation:
        patch.rotationPersonIds !== undefined
          ? patch.rotationPersonIds
            ? (JSON.parse(patch.rotationPersonIds) as string[])
            : null
          : rotationOf(existing),
      multi: nextMulti,
      recurFrom: (patch.recurFrom ?? existing.recurFrom ?? 'scheduled') as string
    })

    if (Object.keys(patch).length > 0) {
      const result = db
        .update(chores)
        .set(patch)
        .where(and(eq(chores.id, input.id), isNull(chores.deletedAt)))
        .run()
      if (result.changes === 0) throw notFound('Chore')
    }
    if (input.linkedChoreIds !== undefined) {
      db.transaction((tx) => setLinks(tx, input.id, input.linkedChoreIds!))
    }
    const [row] = db.select().from(chores).where(eq(chores.id, input.id)).all()
    return toDto(row, allLinks())
  }

  function remove(id: string): void {
    const result = db
      .update(chores)
      .set({ deletedAt: isoUtc(DateTime.utc()) })
      .where(and(eq(chores.id, id), isNull(chores.deletedAt)))
      .run()
    if (result.changes === 0) throw notFound('Chore')
    db.delete(choreLinks).where(or(eq(choreLinks.choreId, id), eq(choreLinks.linkedChoreId, id))).run()
  }

  /** Is this chore due on the given local calendar date? */
  /**
   * The dates inside [fromIso, toIso) this chore is due on. The single place
   * the schedule rule lives: `isDueOn` asks for one day, streaks ask for a
   * year, and they cannot disagree about what "every Tuesday" means.
   */
  function dueDatesIn(row: ChoreRow, fromIso: string, toIso: string): string[] {
    const zone = deviceTz()
    const anchor = row.dueDate ?? DateTime.fromISO(row.createdAt).setZone(zone).toISODate()!
    const from = DateTime.fromISO(fromIso, { zone }).startOf('day')
    const to = DateTime.fromISO(toIso, { zone }).startOf('day')
    if (from >= to) return []

    // "three days after you last did it": the completion is the schedule, so a
    // chore nobody has done yet is due on its anchor and after that it drifts.
    if (row.recurFrom === 'completed') {
      const completions = db
        .select()
        .from(choreCompletions)
        .where(eq(choreCompletions.choreId, row.id))
        .all()
      const delay = Math.max(0, row.recurDelayDays)
      const dates: string[] = []
      if (completions.length === 0) {
        const anchorDay = DateTime.fromISO(anchor, { zone }).startOf('day')
        return anchorDay >= from && anchorDay < to ? [anchorDay.toISODate()!] : []
      }
      for (const completion of completions) {
        const next = DateTime.fromISO(completion.dueDate, { zone }).startOf('day').plus({ days: delay })
        if (next >= from && next < to) dates.push(next.toISODate()!)
      }
      return [...new Set(dates)].sort()
    }

    if (!row.scheduleRrule) {
      const anchorDay = DateTime.fromISO(anchor, { zone }).startOf('day')
      if (!row.repeatAfter) {
        return anchorDay >= from && anchorDay < to ? [anchorDay.toISODate()!] : []
      }
      // one-time chore that comes back every day after its anchor
      const out: string[] = []
      for (let d = anchorDay > from ? anchorDay : from; d < to; d = d.plus({ days: 1 })) {
        out.push(d.toISODate()!)
      }
      return out
    }

    const anchorDay = DateTime.fromISO(anchor, { zone }).startOf('day')
    const rangeStart = anchorDay > from ? anchorDay : from
    if (rangeStart >= to) return []
    const occurrences = expandOccurrences(
      {
        id: row.id,
        startAt: isoUtc(anchorDay),
        endAt: isoUtc(anchorDay.plus({ days: 1 })),
        tz: zone,
        allDay: true,
        rrule: row.scheduleRrule,
        rdates: null,
        exdates: null
      },
      [],
      isoUtc(rangeStart),
      isoUtc(to)
    )
    return occurrences.map((o) => DateTime.fromISO(o.start, { zone: 'utc' }).setZone(zone).toISODate()!)
  }

  function isDueOn(row: ChoreRow, date: string): boolean {
    const next = DateTime.fromISO(date, { zone: deviceTz() }).plus({ days: 1 }).toISODate()!
    return dueDatesIn(row, date, next).length > 0
  }

  /**
   * Completions on a date, keyed two ways: by chore+person (an assigned chore is
   * finished per person — each assignee checks their own) and by chore alone
   * (an up-for-grabs chore has at most one claimer).
   */
  function completionsOn(date: string): {
    byPair: Map<string, typeof choreCompletions.$inferSelect>
    byChore: Map<string, typeof choreCompletions.$inferSelect>
  } {
    const byPair = new Map<string, typeof choreCompletions.$inferSelect>()
    const byChore = new Map<string, typeof choreCompletions.$inferSelect>()
    for (const c of db.select().from(choreCompletions).where(eq(choreCompletions.dueDate, date)).all()) {
      byPair.set(`${c.choreId}|${c.personId}`, c)
      if (!byChore.has(c.choreId)) byChore.set(c.choreId, c)
    }
    return { byPair, byChore }
  }

  function getDay(date: string): DayChoreDto[] {
    const rows = db
      .select()
      .from(chores)
      .where(and(isNull(chores.deletedAt), eq(chores.active, true)))
      .orderBy(asc(chores.sortOrder), asc(chores.createdAt))
      .all()
    const { byPair, byChore } = completionsOn(date)
    const routineOrder = { morning: 0, afternoon: 1, null: 2, evening: 3 } as Record<string, number>
    return rows
      .filter((row) => (row.upForGrabs || assigneesFor(row, date).length > 0) && isDueOn(row, date))
      .flatMap((row): DayChoreDto[] => {
        if (row.upForGrabs) {
          const completion = byChore.get(row.id)
          return [
            {
              choreId: row.id,
              title: row.title,
              icon: row.icon,
              personId: null,
              upForGrabs: true,
              claimerId: completion?.personId ?? null,
              starsValue: row.starsValue,
              routine: row.routine,
              completed: completion !== undefined
            }
          ]
        }
        // one row per assignee: each person sees the chore on their own day and
        // checks it off for themselves
        return assigneesFor(row, date).map((personId) => ({
          choreId: row.id,
          title: row.title,
          icon: row.icon,
          personId,
          upForGrabs: false,
          claimerId: null,
          starsValue: row.starsValue,
          routine: row.routine,
          completed: byPair.has(`${row.id}|${personId}`)
        }))
      })
      .sort((a, b) => routineOrder[String(a.routine)] - routineOrder[String(b.routine)])
  }

  /** All active chores with today/overdue state — the all-tasks view's data. */
  function getTasks(date: string): TaskItemDto[] {
    const zone = deviceTz()
    const rows = db
      .select()
      .from(chores)
      .where(and(isNull(chores.deletedAt), eq(chores.active, true)))
      .orderBy(asc(chores.sortOrder), asc(chores.createdAt))
      .all()
    const { byPair, byChore } = completionsOn(date)
    const completionsAll = db.select().from(choreCompletions).all()
    const completedAnchors = new Set(completionsAll.map((c) => `${c.choreId}|${c.personId}|${c.dueDate}`))
    const completedChoreAnchors = new Set(completionsAll.map((c) => `${c.choreId}|${c.dueDate}`))
    return rows.flatMap((row): TaskItemDto[] => {
      const anchor = row.dueDate ?? DateTime.fromISO(row.createdAt).setZone(zone).toISODate()!
      const base = {
        choreId: row.id,
        title: row.title,
        icon: row.icon,
        upForGrabs: row.upForGrabs,
        starsValue: row.starsValue,
        routine: row.routine,
        recurrence: row.scheduleRrule ? parseRRuleString(row.scheduleRrule, zone) : null,
        anchorDate: anchor,
        dueToday: isDueOn(row, date)
      }
      if (row.upForGrabs) {
        const completion = byChore.get(row.id)
        return [
          {
            ...base,
            personId: null,
            claimerId: completion?.personId ?? null,
            completedToday: completion !== undefined,
            overdue: !row.scheduleRrule && !row.repeatAfter && anchor < date && !completedChoreAnchors.has(`${row.id}|${anchor}`)
          }
        ]
      }
      return assigneesFor(row, date).map((personId) => ({
        ...base,
        personId,
        claimerId: null,
        completedToday: byPair.has(`${row.id}|${personId}`),
        overdue:
          !row.scheduleRrule && !row.repeatAfter && anchor < date && !completedAnchors.has(`${row.id}|${personId}|${anchor}`)
      }))
    })
  }

  /** Days a streak walks back over — long enough for a year, bounded. */
  const STREAK_LOOKBACK_DAYS = 400
  const STREAK_MILESTONES = [3, 7, 14, 21, 30, 60, 100, 200, 365]

  /**
   * Habit streaks, one per person and routine.
   *
   * A day counts when every chore of that routine assigned to that person was
   * finished. Days with nothing due step over without breaking anything — a
   * Tuesday-only routine does not lose six days a week — and today is allowed
   * to be unfinished, because the day is not over yet.
   *
   * Up-for-grabs chores are left out: a habit is something you own, not
   * something you happened to grab.
   */
  function streaks(todayIso: string): StreakDto[] {
    const zone = deviceTz()
    const today = DateTime.fromISO(todayIso, { zone }).startOf('day')
    const windowStartIso = today.minus({ days: STREAK_LOOKBACK_DAYS }).toISODate()!
    const tomorrowIso = today.plus({ days: 1 }).toISODate()!

    const routineChores = db
      .select()
      .from(chores)
      .where(and(isNull(chores.deletedAt), eq(chores.active, true), eq(chores.upForGrabs, false)))
      .all()
      .filter((row) => row.routine !== null)

    // due[person|routine] = date -> how many chores were owed that day
    const due = new Map<string, Map<string, number>>()
    const routineOf = new Map(routineChores.map((row) => [row.id, row.routine!]))
    for (const row of routineChores) {
      for (const date of dueDatesIn(row, windowStartIso, tomorrowIso)) {
        for (const personId of assigneesFor(row, date)) {
          const key = `${personId}|${row.routine}`
          const byDate = due.get(key) ?? new Map<string, number>()
          byDate.set(date, (byDate.get(date) ?? 0) + 1)
          due.set(key, byDate)
        }
      }
    }

    // done[person|routine] = date -> how many of those were finished by them
    const done = new Map<string, Map<string, number>>()
    const completions = db.select().from(choreCompletions).all()
    for (const completion of completions) {
      const routine = routineOf.get(completion.choreId)
      if (!routine) continue
      if (completion.dueDate < windowStartIso || completion.dueDate >= tomorrowIso) continue
      const key = `${completion.personId}|${routine}`
      const byDate = done.get(key) ?? new Map<string, number>()
      byDate.set(completion.dueDate, (byDate.get(completion.dueDate) ?? 0) + 1)
      done.set(key, byDate)
    }

    const out: StreakDto[] = []
    for (const [key, byDate] of due) {
      const [personId, routine] = key.split('|') as [string, StreakDto['routine']]
      const finished = done.get(key)
      let days = 0
      let todayDone = false
      for (let i = 0; i <= STREAK_LOOKBACK_DAYS; i++) {
        const date = today.minus({ days: i }).toISODate()!
        const owed = byDate.get(date) ?? 0
        if (owed === 0) continue
        const complete = (finished?.get(date) ?? 0) >= owed
        if (complete) {
          days += 1
          if (i === 0) todayDone = true
          continue
        }
        // an unfinished today is not a broken streak yet; any other day is
        if (i === 0) continue
        break
      }
      if (days === 0) continue
      out.push({
        personId,
        routine,
        days,
        todayDone,
        milestone: todayDone && STREAK_MILESTONES.includes(days) ? days : null
      })
    }
    return out.sort((a, b) => b.days - a.days)
  }

  function balanceOf(personId: string): number {
    const rows = db.select().from(starLedger).where(eq(starLedger.personId, personId)).all()
    return rows.reduce((acc, r) => acc + r.delta, 0)
  }

  function balances(): StarBalanceDto[] {
    const totals = new Map<string, number>()
    for (const row of db.select().from(starLedger).all()) {
      totals.set(row.personId, (totals.get(row.personId) ?? 0) + row.delta)
    }
    return [...totals.entries()].map(([personId, balance]) => ({ personId, balance }))
  }

  function linkedChoreIds(choreId: string): string[] {
    const linkRows = db
      .select()
      .from(choreLinks)
      .where(or(eq(choreLinks.choreId, choreId), eq(choreLinks.linkedChoreId, choreId)))
      .all()
    return linksFor(choreId, linkRows)
  }

  /** Insert a completion + star ledger row inside an existing transaction. */
  function recordCompletion(tx: Tx, chore: ChoreRow, personId: string, date: string): void {
    // one completion per person per day: a shared chore is finished by each
    // assignee separately, so the guard must name the person too
    const existing = tx
      .select()
      .from(choreCompletions)
      .where(
        and(
          eq(choreCompletions.choreId, chore.id),
          eq(choreCompletions.personId, personId),
          eq(choreCompletions.dueDate, date)
        )
      )
      .all()
    if (existing.length > 0) return
    const completionId = uuidv7()
    const now = isoUtc(DateTime.utc())
    tx.insert(choreCompletions)
      .values({
        id: completionId,
        choreId: chore.id,
        personId,
        dueDate: date,
        completedAt: now,
        starsAwarded: chore.starsValue
      })
      .run()
    if (chore.starsValue > 0) {
      tx.insert(starLedger)
        .values({ id: uuidv7(), personId, delta: chore.starsValue, reason: 'chore', refId: completionId, createdAt: now })
        .run()
    }
  }

  function complete(choreId: string, date: string, claimerId?: string): { balance: number } {
    const [chore] = db.select().from(chores).where(and(eq(chores.id, choreId), isNull(chores.deletedAt))).all()
    if (!chore) throw notFound('Chore')
    const multi = assigneesOf(chore)
    let personId: string | null
    if (chore.upForGrabs) {
      personId = claimerId ?? null
      if (!personId) throw invalid('Pick who grabbed this chore')
      // a grab is done once: a second claim, by anyone, changes nothing
      const [already] = db
        .select()
        .from(choreCompletions)
        .where(and(eq(choreCompletions.choreId, choreId), eq(choreCompletions.dueDate, date)))
        .all()
      if (already) return { balance: balanceOf(personId) }
    } else if (multi.length >= 2) {
      // a shared chore is checked off by one of its people, for themselves
      if (!claimerId || !multi.includes(claimerId)) {
        throw invalid('Pick one of the people this chore is assigned to')
      }
      personId = claimerId
    } else {
      personId = assigneeFor(chore, date)
      if (!personId) throw invalid('Chore has no person')
    }
    db.transaction((tx) => {
      recordCompletion(tx, chore, personId, date)
      // linked chores complete together with this one, for the same person
      for (const otherId of linkedChoreIds(choreId)) {
        const [other] = tx.select().from(chores).where(and(eq(chores.id, otherId), isNull(chores.deletedAt))).all()
        if (other && isDueOn(other, date)) recordCompletion(tx, other, personId, date)
      }
    })
    return { balance: balanceOf(personId) }
  }

  function uncomplete(choreId: string, date: string, personId?: string): { balance: number } {
    const [chore] = db.select().from(chores).where(eq(chores.id, choreId)).all()
    if (!chore) throw notFound('Chore')
    const multi = assigneesOf(chore)
    // whose completion row comes off: the person named on the row being unticked
    let targetPerson: string | null
    if (chore.upForGrabs) {
      targetPerson = personId ?? null // null → the (single) claimer row below
    } else if (multi.length >= 2) {
      if (!personId || !multi.includes(personId)) {
        throw invalid('Pick one of the people this chore is assigned to')
      }
      targetPerson = personId
    } else {
      targetPerson = personId ?? assigneeFor(chore, date)
    }
    const [completion] = db
      .select()
      .from(choreCompletions)
      .where(
        and(
          eq(choreCompletions.choreId, choreId),
          eq(choreCompletions.dueDate, date),
          ...(targetPerson ? [eq(choreCompletions.personId, targetPerson)] : [])
        )
      )
      .all()
    const ownerId = completion?.personId ?? targetPerson
    db.transaction((tx) => {
      if (completion) {
        tx.delete(starLedger).where(eq(starLedger.refId, completion.id)).run()
        tx.delete(choreCompletions).where(eq(choreCompletions.id, completion.id)).run()
      }
      for (const otherId of linkedChoreIds(choreId)) {
        const [linkCompletion] = tx
          .select()
          .from(choreCompletions)
          .where(
            and(
              eq(choreCompletions.choreId, otherId),
              eq(choreCompletions.dueDate, date),
              ...(ownerId ? [eq(choreCompletions.personId, ownerId)] : [])
            )
          )
          .all()
        if (linkCompletion) {
          tx.delete(starLedger).where(eq(starLedger.refId, linkCompletion.id)).run()
          tx.delete(choreCompletions).where(eq(choreCompletions.id, linkCompletion.id)).run()
        }
      }
    })
    return { balance: ownerId ? balanceOf(ownerId) : 0 }
  }

  return {
    list,
    create,
    update,
    remove,
    getDay,
    getTasks,
    streaks,
    complete,
    uncomplete,
    balances,
    balanceOf
  }
}

export type ChoresService = ReturnType<typeof createChoresService>

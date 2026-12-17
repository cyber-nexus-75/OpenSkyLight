import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type DbHandle } from '../../src/main/db/client'
import { createChoresService, type ChoresService } from '../../src/main/services/choresService'
import { createRewardsService, type RewardsService } from '../../src/main/services/rewardsService'

const CHI = 'America/Chicago'

describe('rewards service', () => {
  let handle: DbHandle
  let chores: ChoresService
  let rewards: RewardsService

  beforeEach(() => {
    handle = openDatabase(':memory:')
    chores = createChoresService(handle.db, () => CHI)
    rewards = createRewardsService(handle.db, chores)
    handle.sqlite
      .prepare(
        "INSERT INTO people (id, name, color, role, sort_order, created_at) VALUES ('kid1','Emma','#46A758','child',0,'2026-01-01T00:00:00Z')"
      )
      .run()
    // 20 stars to spend
    handle.sqlite
      .prepare(
        "INSERT INTO star_ledger (id, person_id, delta, reason, ref_id, created_at) VALUES ('l1','kid1',20,'manual_adjust',NULL,'2026-01-01T00:00:00Z')"
      )
      .run()
  })

  describe('the catalogue', () => {
    it('shows only live rewards in the store, and paused ones to the parent', () => {
      const movie = rewards.create({ title: 'Movie night', costStars: 5 })
      const trip = rewards.create({ title: 'Zoo trip', costStars: 15 })
      rewards.update({ id: trip.id, active: false })

      expect(rewards.list().map((r) => r.title)).toEqual(['Movie night'])
      expect(rewards.list(true).map((r) => r.title)).toEqual(['Movie night', 'Zoo trip'])
      expect(rewards.list(true).find((r) => r.id === trip.id)?.active).toBe(false)
      expect(movie.costStars).toBe(5)
    })

    it('orders by cost so the cheapest thing is the first thing they can get', () => {
      rewards.create({ title: 'Big', costStars: 50 })
      rewards.create({ title: 'Small', costStars: 5 })
      expect(rewards.list().map((r) => r.costStars)).toEqual([5, 50])
    })

    it('hides a deleted reward from both views', () => {
      const r = rewards.create({ title: 'Gone', costStars: 5 })
      rewards.remove(r.id)
      expect(rewards.list(true)).toHaveLength(0)
      expect(() => rewards.update({ id: r.id, title: 'x' })).toThrow(/not found/i)
    })
  })

  describe('redeeming', () => {
    it('refuses a paused reward instead of charging for something withdrawn', () => {
      const r = rewards.create({ title: 'Zoo trip', costStars: 15 })
      rewards.update({ id: r.id, active: false })
      expect(() => rewards.redeem(r.id, 'kid1')).toThrow(/paused/i)
      expect(chores.balanceOf('kid1')).toBe(20) // nothing was charged
    })

    it('refuses when the stars are not there, and charges nothing', () => {
      const r = rewards.create({ title: 'Zoo trip', costStars: 50 })
      expect(() => rewards.redeem(r.id, 'kid1')).toThrow(/30 more to go/)
      expect(chores.balanceOf('kid1')).toBe(20)
    })

    it('charges the stars and queues the request for a parent', () => {
      const r = rewards.create({ title: 'Movie night', costStars: 5 })
      const redemption = rewards.redeem(r.id, 'kid1')
      expect(redemption).toMatchObject({ rewardTitle: 'Movie night', starsSpent: 5, status: 'pending' })
      expect(chores.balanceOf('kid1')).toBe(15)
      expect(rewards.pendingRedemptions().map((x) => x.id)).toEqual([redemption.id])
    })
  })

  describe('history', () => {
    it('keeps granted redemptions visible after they leave the queue', () => {
      const r = rewards.create({ title: 'Movie night', costStars: 5 })
      const redemption = rewards.redeem(r.id, 'kid1')
      rewards.grant(redemption.id)

      expect(rewards.pendingRedemptions()).toHaveLength(0)
      const history = rewards.history()
      expect(history).toHaveLength(1)
      expect(history[0]).toMatchObject({ id: redemption.id, status: 'granted', rewardTitle: 'Movie night' })
    })

    it('lists newest first and honours the limit', () => {
      handle.sqlite
        .prepare("INSERT INTO rewards (id, title, cost_stars, active, sort_order) VALUES ('r1','Old',5,1,0), ('r2','New',5,1,0)")
        .run()
      handle.sqlite
        .prepare(
          `INSERT INTO reward_redemptions (id, reward_id, person_id, stars_spent, redeemed_at, status) VALUES
             ('x-old','r1','kid1',5,'2026-01-01T10:00:00Z','granted'),
             ('x-new','r2','kid1',5,'2026-02-01T10:00:00Z','pending')`
        )
        .run()

      expect(rewards.history().map((h) => h.id)).toEqual(['x-new', 'x-old'])
      expect(rewards.history(1).map((h) => h.id)).toEqual(['x-new'])
    })

    it('keeps the picture a child recognises it by, and drops a word in that column', () => {
      const movie = rewards.create({ title: 'Movie night', costStars: 5, icon: '🍿' })
      expect(movie.icon).toBe('🍿')
      expect(rewards.list()[0].icon).toBe('🍿')

      // undefined leaves it alone, null clears it, and text is not a picture
      expect(rewards.update({ id: movie.id, costStars: 6 }).icon).toBe('🍿')
      expect(rewards.update({ id: movie.id, icon: 'Dishes' }).icon).toBeNull()
      expect(rewards.update({ id: movie.id, icon: '🎮' }).icon).toBe('🎮')
      expect(rewards.update({ id: movie.id, icon: null }).icon).toBeNull()
    })

    it('cannot hand the same reward over twice', () => {
      const r = rewards.create({ title: 'Movie night', costStars: 5 })
      const redemption = rewards.redeem(r.id, 'kid1')
      rewards.grant(redemption.id)
      expect(() => rewards.grant(redemption.id)).toThrow(/not found/i)
    })
  })
})

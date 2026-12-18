import { randomInt, timingSafeEqual } from 'node:crypto'

/**
 * Short-lived codes that pair a computer with the companion app.
 *
 * A QR code is a dead end on a desktop: there is no camera to scan it, and the
 * pairing URL carries a 43-character token nobody wants to retype from a wall.
 * So the wall shows six digits and the computer types them — a credential that
 * is short enough to read across a room and only good for a few minutes.
 *
 * One code is live at a time: minting a new one replaces the old, so a code left
 * on screen from yesterday morning cannot pair anything. Redemption is single
 * use, and the comparison is timing-safe because six digits is a small enough
 * space that a byte-by-byte oracle would matter.
 */

/** Long enough to walk to the computer, short enough to be stale by dinner. */
export const PAIR_CODE_TTL_MS = 5 * 60_000

export interface PairCode {
  code: string
  /** ISO instant */
  expiresAt: string
}

export type TakeResult = 'paired' | 'wrong' | 'none'

export function createPairCodes(now: () => number = Date.now) {
  let live: { code: string; expiresAt: number } | null = null

  function issue(): PairCode {
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0')
    const expiresAt = now() + PAIR_CODE_TTL_MS
    live = { code, expiresAt }
    return { code, expiresAt: new Date(expiresAt).toISOString() }
  }

  /**
   * Spend a code. `none` means nothing is live (never minted, already spent, or
   * expired) and `wrong` means a live code exists but this is not it — the two
   * are separate so the route can log a real failure without telling the caller
   * whether a code is currently on the wall's screen.
   */
  function take(input: unknown): TakeResult {
    if (live === null) return 'none'
    if (now() > live.expiresAt) {
      live = null
      return 'none'
    }
    const given = Buffer.from(String(input ?? '').trim())
    const expected = Buffer.from(live.code)
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return 'wrong'
    live = null // single use: a shoulder-surfed code is already dead
    return 'paired'
  }

  /** How long the live code has left, in seconds — the wall counts it down. */
  function secondsLeft(): number {
    if (live === null) return 0
    return Math.max(0, Math.round((live.expiresAt - now()) / 1000))
  }

  return { issue, take, secondsLeft }
}

export type PairCodes = ReturnType<typeof createPairCodes>

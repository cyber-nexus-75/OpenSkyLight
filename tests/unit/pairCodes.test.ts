import { describe, expect, it } from 'vitest'
import { createPairCodes, PAIR_CODE_TTL_MS } from '../../src/main/companion/pairCodes'

/** A clock we move by hand, so five minutes can pass in a test. */
function clock(start = 1_700_000_000_000) {
  let now = start
  return {
    now: () => now,
    advance: (ms: number) => {
      now += ms
    }
  }
}

describe('the code that pairs a computer', () => {
  it('is six digits, and reads back as one', () => {
    const codes = createPairCodes()
    for (let i = 0; i < 50; i++) {
      expect(codes.issue().code).toMatch(/^\d{6}$/)
    }
  })

  it('spends once: the second attempt at the same digits fails', () => {
    const codes = createPairCodes()
    const { code } = codes.issue()
    expect(codes.take(code)).toBe('paired')
    expect(codes.take(code)).toBe('none')
  })

  it('expires five minutes after it is shown', () => {
    const time = clock()
    const codes = createPairCodes(time.now)
    const { code, expiresAt } = codes.issue()
    expect(codes.secondsLeft()).toBe(PAIR_CODE_TTL_MS / 1000)
    expect(Date.parse(expiresAt)).toBe(time.now() + PAIR_CODE_TTL_MS)

    time.advance(PAIR_CODE_TTL_MS - 1000)
    expect(codes.secondsLeft()).toBe(1)
    expect(codes.take(code)).toBe('paired')
  })

  it('refuses the digits once they are stale, and forgets them', () => {
    const time = clock()
    const codes = createPairCodes(time.now)
    const { code } = codes.issue()
    time.advance(PAIR_CODE_TTL_MS + 1)
    expect(codes.take(code)).toBe('none')
    expect(codes.secondsLeft()).toBe(0)
    // and it stays dead even if the clock were to go backwards
    expect(codes.take(code)).toBe('none')
  })

  it('replaces the live code when a new one is minted', () => {
    const codes = createPairCodes()
    const first = codes.issue()
    const second = codes.issue()
    expect(codes.take(first.code)).toBe('wrong')
    expect(codes.take(second.code)).toBe('paired')
  })

  it('tells a wrong guess apart from having nothing to guess at', () => {
    const codes = createPairCodes()
    expect(codes.take('123456')).toBe('none')
    const { code } = codes.issue()
    const wrong = code === '000000' ? '111111' : '000000'
    expect(codes.take(wrong)).toBe('wrong')
    // a wrong guess does not consume the live code
    expect(codes.take(code)).toBe('paired')
  })

  it('ignores padding and refuses anything that is not six digits', () => {
    const codes = createPairCodes()
    const { code } = codes.issue()
    expect(codes.take(` ${code} `)).toBe('paired')

    const next = codes.issue()
    expect(codes.take('')).toBe('wrong')
    expect(codes.take(null)).toBe('wrong')
    expect(codes.take(12345)).toBe('wrong')
    expect(codes.take(`${next.code}7`)).toBe('wrong')
    expect(codes.take(next.code)).toBe('paired')
  })
})

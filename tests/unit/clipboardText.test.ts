import { describe, expect, it } from 'vitest'
import { insertAtSelection, singleLine } from '../../src/shared/clipboardText'

describe('singleLine', () => {
  it('strips the newline and indent a pasted URL arrives with', () => {
    expect(singleLine('  https://wall.lan/hook\n')).toBe('https://wall.lan/hook')
  })
  it('collapses a wrapped value into one line rather than breaking the field', () => {
    expect(singleLine('sk_live_abc\ndef')).toBe('sk_live_abc def')
  })
  it('leaves an already-clean value alone', () => {
    expect(singleLine('https://wall.lan/hook?token=1')).toBe('https://wall.lan/hook?token=1')
  })
  it('is empty for whitespace, which the caller reports as an empty clipboard', () => {
    expect(singleLine(' \n\t ')).toBe('')
  })
})

describe('insertAtSelection', () => {
  it('appends when nothing has a caret', () => {
    expect(insertAtSelection('abc', 'X', null, null)).toBe('abcX')
  })
  it('inserts at the caret', () => {
    expect(insertAtSelection('ac', 'b', 1, 1)).toBe('abc')
  })
  it('replaces a selection', () => {
    expect(insertAtSelection('aOLDz', 'B', 1, 4)).toBe('aBz')
  })
  it('does not throw on an out-of-order selection', () => {
    expect(insertAtSelection('aOLDz', 'B', 4, 1)).toBe('aBz')
  })
  it('clamps a caret past the end of a value that changed underneath it', () => {
    expect(insertAtSelection('ab', 'X', 99, 120)).toBe('abX')
  })
  it('treats a NaN caret as no caret at all', () => {
    expect(insertAtSelection('ab', 'X', Number.NaN, Number.NaN)).toBe('abX')
  })
  it('pastes into an empty field', () => {
    expect(insertAtSelection('', 'https://wall.lan/hook', 0, 0)).toBe('https://wall.lan/hook')
  })
})

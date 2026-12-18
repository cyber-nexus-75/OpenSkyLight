/**
 * Pure text handling for the wall's clipboard.
 *
 * A paste on the display lands in a single-line field — a webhook URL, a CalDAV
 * password, an API key — while what was copied may well have come from an email
 * with a trailing newline and a stray indent. Those characters are invisible in
 * the field and break the value it is pasted into, so a paste collapses them to
 * single spaces before it goes anywhere near the input.
 */

/** What a paste may put into a one-line field: whitespace runs become one space. */
export function singleLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

/**
 * Insert `insert` into `current`, replacing the selected range when there is
 * one. `start`/`end` come from a DOM input's selection and can be null (nothing
 * focused), out of order, or past the end of the value after a programmatic
 * update — all of which mean "just put it at the end" or "clamp, do not throw".
 */
export function insertAtSelection(
  current: string,
  insert: string,
  start: number | null,
  end: number | null
): string {
  const len = current.length
  const clamp = (n: number | null): number | null => {
    if (n === null || !Number.isFinite(n)) return null
    return Math.min(Math.max(Math.trunc(n), 0), len)
  }
  const a = clamp(start)
  const b = clamp(end)
  if (a === null) return current + insert
  const from = Math.min(a, b ?? a)
  const to = Math.max(a, b ?? a)
  return current.slice(0, from) + insert + current.slice(to)
}

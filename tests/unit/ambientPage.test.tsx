import * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { AmbientPage } from '../../src/companion/src/pages/AmbientPage'

/**
 * Smoke test for the TV screensaver page: before the feed arrives it must
 * still render the photo-mode shell (dark, clock ticking) rather than crash —
 * a TV sitting on this page overnight gets whatever state the last fetch left.
 * Effects (fetch, timers) do not run under renderToStaticMarkup, so this is
 * exactly the first-paint state a TV sees.
 */
describe('the ambient screensaver page', () => {
  it('renders the dark photo-mode shell with a live clock on first paint', () => {
    const html = renderToStaticMarkup(React.createElement(AmbientPage))
    expect(html).toContain('bg-[#0B0B10]')
    expect(html).toMatch(/\d{2}:\d{2}:\d{2}/) // the clock, already ticking
    expect(html).toContain('cursor:none') // no mouse pointer on a TV
  })
})

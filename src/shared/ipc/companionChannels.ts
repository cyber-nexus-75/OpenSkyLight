import type { IpcChannel } from './contract'

/**
 * The channels the companion HTTP API will dispatch: everything the kiosk's own
 * renderer can, minus the exceptions below that need a hand at the wall.
 *
 * This used to be an allowlist of family data, because a paired phone was not
 * meant to administer the kiosk. The house asked for the other way round — a
 * phone is easier than a wall for typing a CalDAV password or an API key — so
 * the rule is inverted: pairing is minted from a QR that only appears behind
 * the kiosk's PIN, so a phone holding a token is already the credential, and
 * everything the PIN unlocks travels.
 *
 * What stays out is only what cannot work without someone standing there: the
 * native file pickers (they open a dialog on the kiosk's screen, which the phone
 * cannot see) and the update install (it replaces the wall's own AppImage).
 */
export const COMPANION_REFUSED: ReadonlySet<IpcChannel> = new Set<IpcChannel>([
  // a native dialog on the kiosk's screen: the phone cannot see or dismiss it
  'screensaver:pickFolder',
  'backup:exportToFile',
  'backup:restoreFromFile',
  // pairing a NEW device is minted at the wall: a code a phone could mint would
  // let a paired phone add devices nobody standing at the display approved
  'companion:pairCode',
  // replaces the wall's own AppImage; that happens at the wall or overnight
  'app:installUpdate',
  // the wall's clipboard is the wall's: a phone already has its own, and one
  // that could read this one would be able to read whatever was pasted there
  'app:copyText',
  'app:readClipboard',
  // Google Calendar was removed as an option: no surface offers it, and
  // google:connect opens a browser sign-in on the kiosk's screen, which a
  // paired phone cannot see — the same reason the pickers above are refused
  'google:getStatus',
  'google:setCredentials',
  'google:connect',
  'google:disconnect',
  'google:listRemoteCalendars',
  'google:setCalendarSelected'
])

/**
 * Whether a channel may travel. The preload bridge's prefix list is the outer
 * guard for both transports, so this only subtracts.
 */
export function companionChannelAllowed(channel: IpcChannel): boolean {
  return !COMPANION_REFUSED.has(channel)
}

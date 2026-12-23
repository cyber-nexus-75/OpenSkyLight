import type { IpcChannel } from './contract'
import { CHANNELS } from './channels'

/**
 * Whether a channel may travel to the companion HTTP API. Derived from the
 * channel declarations (@shared/ipc/channels) — the refusal list used to be
 * hand-maintained here and could drift from the channels it governs.
 *
 * The default is allow, deliberately. The house asked for the other way round —
 * a phone is easier than a wall for typing a CalDAV password or an API key —
 * so pairing is minted from a QR that only appears behind the kiosk's PIN, and
 * a phone holding a token is already the credential: everything the PIN
 * unlocks travels. What stays out is only what cannot work without someone
 * standing there, declared `companion: false` on the channel itself:
 * the native file pickers (they open a dialog on the kiosk's screen, which the
 * phone cannot see), pairing a NEW device (a code a phone could mint would let
 * a paired phone add devices nobody at the display approved), the update
 * install (it replaces the wall's own AppImage), and the wall's clipboard.
 */
export function companionChannelAllowed(channel: IpcChannel): boolean {
  return CHANNELS[channel].companion !== false
}

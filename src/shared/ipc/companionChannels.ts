import type { IpcChannel } from './contract'

/**
 * The ONLY channels the companion HTTP API will dispatch. Everything else
 * (google, camera, unifi, updater…) returns 404 even with a valid bearer token.
 *
 * Settings and the parental PIN are included on purpose: pairing is minted from
 * a QR that only appears behind the kiosk's PIN, so the phone is already the
 * credential, and the house asked to administer the display from the sofa
 * rather than stand in front of it. What stays out is what the phone cannot do
 * anything useful with — a screensaver folder on the kiosk's disk, an updater
 * install — or what would let a paired phone reach a third-party account
 * (google, caldav).
 */
export const COMPANION_CHANNELS: ReadonlySet<IpcChannel> = new Set<IpcChannel>([
  // the display's own settings: the phone edits them wholesale, by decision
  'settings:getAll',
  'settings:set',
  'auth:getStatus',
  'auth:setPin',
  'auth:verifyPin',
  'auth:lock',
  'lists:getAll',
  'lists:create',
  'lists:update',
  'lists:delete',
  'listItems:add',
  'listItems:toggle',
  'listItems:delete',
  'listItems:clearChecked',
  'meals:getRange',
  'meals:set',
  'meals:move',
  'meals:addIngredients',
  'recipes:list',
  'chores:list',
  'chores:create',
  'chores:update',
  'chores:getDay',
  'chores:getTasks',
  'chores:complete',
  'chores:uncomplete',
  'stars:balances',
  'messages:list',
  'messages:create',
  'messages:delete',
  'events:getOccurrences',
  'events:get',
  'events:create',
  'events:update',
  'events:delete',
  'calendars:list',
  'people:list',
  'people:setAvatar',
  'ai:importEvents',
  'groceries:getState',
  'pantry:add',
  'pantry:update',
  'pantry:adjust',
  'pantry:remove',
  'shopping:add',
  'shopping:update',
  'shopping:toggle',
  'shopping:remove',
  'shopping:clearChecked',
  'shopping:addLowStock',
  'groceries:listReceipts',
  'groceries:receiptDetail',
  'groceries:applyReceipt',
  // note: groceries:scanReceipt rides the binary /api/receipt endpoint instead
  // (64 KB RPC body cap), and groceries:openFrys/copyList are kiosk-only —
  // phones open store links and use the clipboard directly in the browser
  'wallnote:get',
  'wallnote:set',
  'recipes:list',
  'recipes:importUrl',
  'recipes:delete'
])

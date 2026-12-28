// Generated from wall.json by scripts/gen-wall-declarations.mjs.
// Edit wall.json, not this file; CI fails if the two drift apart.

export const WALL_INSTALL_DIR = "/opt/openskylight"
export const WALL_PAYLOAD_FILE = "openskylight.AppImage"
export const WALL_UNIT = "openskylight-kiosk.service"
export const WALL_LAUNCHER = "/usr/local/bin/openskylight-kiosk"
export const WALL_KIOSK_USER = "kiosk"
export const WALL_APP_REPO = "cyber-nexus-75/OpenSkyLight"
export const WALL_COMPANION_PORT = 8420
export const WALL_HEALTH_PORT = 8421
export const WALL_ELF_MAGIC_HEX = "7f454c46"
export const WALL_ELF_MAGIC = [0x7f, 0x45, 0x4c, 0x46] as const
export const WALL_ROLLBACK_SUFFIX = ".good"
export const WALL_SWAP_STAGING_SUFFIX = ".new"
export const WALL_INTEGRATIONS_FILE = "/etc/openskylight/integrations.env"
export const WALL_DB_PATH = "~/.config/openskylight/openskylight.db"

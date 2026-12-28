# The camera-stream lifecycle is one module; canvas capture helpers are shared

The renderer hand-rolled the camera-stream lifecycle twice and the copies had
diverged. `CameraTile` (tiles.tsx) had the full protocol — start → session →
player → 15s no-media watchdog → 10s retry → stop, liveness declared by either
the player's media-info or the video element's `playing` event — while
`DoorbellOverlay` (KioskOverlays.tsx) had a stripped copy: no retry, no
watchdog, no listeners, errors swallowed, and a player config missing
`autoCleanupSourceBuffer`. A dead doorbell stream stayed frozen on the last
frame forever; the main side had already learned this lesson
(`cameraService.ts`'s session-generation protocol) and the renderer half never
got one. Separately, the video-frame → JPEG canvas conversion was copy-pasted
in `CameraCaptureDialog` and `GroceriesView`'s `CameraModal`, and the blob →
JPEG helper lived only in GroceriesView.

The decision, two modules. **`src/renderer/src/lib/cameraStream.ts`** holds the
lifecycle as a plain function, `attachCameraStream(opts)`, with everything
external injected — start/stop, createPlayer, isSupported, the player's event
names, status and retry callbacks — so the state machine is a unit test with a
fake player and fake timers, no mpegts.js, no IPC, no DOM beyond the video
element. **`src/renderer/src/lib/useCameraStream.ts`** is the thin React wrapper
wiring real transports (mpegts.js, `ipcInvoke`) and state to it; `CameraTile`
and `DoorbellOverlay` both consume the hook, so the overlay gains the retry,
watchdog, liveness listeners and full player config it was missing. **`src/
renderer/src/lib/image.ts`** holds `videoFrameToJpeg(video, { maxDim, mirror })`
and `imageBlobToJpeg(blob, maxDim)`; the dialog and the modal consume them.

## Considered Options

- **Extract the dialog's getUserMedia watchdog into a shared local-camera hook
  too** (dropped for now). `CameraCaptureDialog` and `CameraModal` both acquire
  a local camera, but their needs diverge (watchdog + mirror + 1920×1080 ideal
  vs none + `facingMode: 'environment'`) — one adapter means a hypothetical
  seam. The canvas helpers they share are extracted; if a third local-camera
  consumer arrives, the hook becomes real.
- **Fold `processAvatarFile` (SettingsSheet) into image.ts** (dropped). PNG
  256×256 center-crop is a different operation, not a parameter of the JPEG
  max-dim downscale; a shared `canvasToDataUrl` would be abstraction without a
  second shape.
- **Test through the hook with a rendered component** (dropped). The repo's
  renderer tests are logic-level; the injectable plain function tests the same
  state machine without a renderer, which is why the split exists.

## Consequences

- `tiles.tsx` loses ~65 lines of lifecycle and its mpegts import;
  `KioskOverlays.tsx` loses ~35; the dialog and modal lose their canvas blocks.
- Behavior changes, all in the direction of robustness: the doorbell overlay
  now retries a dead stream, watches for no-media, and surfaces errors through
  the same status path; a new ring while the overlay is up re-attaches via the
  hook's `nonce` (the old effect's `ringAt` dep).
- New tests: `tests/unit/cameraStream.test.tsx` — unsupported, media-info live,
  playing-event live (UniFi case), watchdog retry, no retry after live, start
  rejection, late-start stop after destroy, destroy disarms retry — 657 passed,
  both strict tsconfigs, build OK. (Renderer-importing tests are `.tsx` per the
  repo's tsconfig split: the web project owns the DOM lib.)

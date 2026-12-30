import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { resolve } from 'path'

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    resolve: {
      alias: {
        '@shared': resolve(__dirname, 'src/shared'),
        '@main': resolve(__dirname, 'src/main')
      }
    }
  },
  preload: {
    // NO externalizeDepsPlugin here, deliberately. The renderer runs with
    // sandbox: true (src/main/window.ts), and a sandboxed preload's require is
    // polyfilled for 'electron' and a few builtins only — any externalized
    // node_module (require("zod")) throws at load, the preload script dies
    // before contextBridge.exposeInMainWorld, and every renderer invoke fails
    // (empty tiles, dead Settings) while the main process looks healthy.
    // That regression shipped in v0.18.0 when the preload began importing
    // channels.ts; bundling the deps into the CJS output is the fix, and
    // scripts/check-preload-bundle.mjs (wired into npm run build) fails the
    // build if an external require other than 'electron' ever reappears.
    resolve: {
      alias: {
        '@shared': resolve(__dirname, 'src/shared')
      }
    }
  },
  renderer: {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@shared': resolve(__dirname, 'src/shared'),
        '@renderer': resolve(__dirname, 'src/renderer/src')
      }
    }
  }
})

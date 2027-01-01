import { readFileSync } from 'node:fs'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'
import { parseSiteHeaders } from './config/headers.ts'
import { offline } from './config/offline.ts'

const headersFile = new URL('./public/_headers', import.meta.url)

export default defineConfig({
  plugins: [react(), offline()],
  // Oldest supported phones: iOS 16.4, and Chrome from the same period.
  build: { target: ['safari16.4', 'ios16.4', 'chrome111'] },
  server: { host: 'localhost', port: 5180, strictPort: true },
  // The dev server is left without these: its hot reload needs inline scripts.
  preview: {
    host: 'localhost',
    port: 5180,
    strictPort: true,
    headers: parseSiteHeaders(readFileSync(headersFile, 'utf8')),
  },
  test: { include: ['tests/unit/**/*.test.ts'], testTimeout: 20_000 },
})

import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Dev server proxies /api to the hospital-node backend (apps/node, port 3000).
// In production, set VITE_API_BASE to the node's origin.
export default defineConfig({
  plugins: [react()],
  base: './',
  build: { chunkSizeWarningLimit: 600 },
  test: { environment: 'jsdom', testTimeout: 30000, hookTimeout: 90000 },
  server: {
    proxy: {
      '/api': { target: process.env.NODE_URL || 'http://localhost:3000', changeOrigin: true },
    },
  },
})

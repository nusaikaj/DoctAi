import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: '127.0.0.1',
    proxy: {
      '/api/ocr': { target: 'http://127.0.0.1:8000', changeOrigin: true, timeout: 190_000, proxyTimeout: 190_000 },
      '/health': { target: 'http://127.0.0.1:8000', changeOrigin: true },
    },
  },
})

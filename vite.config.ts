import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5174,
    strictPort: true,
    host: '0.0.0.0',
    allowedHosts: true,
    proxy: {
      '/api': {
        target: process.env.API_TARGET || 'https://bpservice.biz.id',
        changeOrigin: true,
        secure: false,
      },
    },
    watch: {
      ignored: [
        '**/*.pdf',
        '**/*.docx',
        '**/*.xlsx',
        '**/*.xls',
        '**/docs_assets/**',
        '**/backups/**',
        '**/data/**',
      ],
    },
  },
  build: {
    sourcemap: false,
    chunkSizeWarningLimit: 1500,
    modulePreload: {
      filter(filename) {
        return !filename.includes('vendor-xlsx')
      },
    },
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (
            id.includes('node_modules/xlsx') ||
            id.includes('node_modules/xlsx-js-style') ||
            id.includes('node_modules/jszip')
          ) {
            return 'vendor-xlsx'
          }
          if (
            id.includes('node_modules/react/') ||
            id.includes('node_modules/react-dom/') ||
            id.includes('node_modules/react-router') ||
            id.includes('node_modules/scheduler/')
          ) {
            return 'vendor-react'
          }
        },
      },
    },
  },
})

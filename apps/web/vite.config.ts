import tailwindcss from '@tailwindcss/vite'
import { tanstackRouter } from '@tanstack/router-plugin/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import rootPackage from '../../package.json' with { type: 'json' }

export default defineConfig({
  // Single version for the whole repository (see CONTRIBUTING.md).
  define: { __APP_VERSION__: JSON.stringify(rootPackage.version) },
  // The router plugin must come before the React plugin.
  plugins: [tanstackRouter({ target: 'react', autoCodeSplitting: true }), react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:3000',
      '/ws': { target: 'ws://localhost:3000', ws: true },
    },
  },
  preview: { port: 4173 },
})

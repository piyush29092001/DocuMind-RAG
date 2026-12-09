import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// In dev, forward API calls to the Express server on port 3000
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/ask': 'http://localhost:3000',
      '/upload': 'http://localhost:3000',
      '/health': 'http://localhost:3000',
    },
  },
})

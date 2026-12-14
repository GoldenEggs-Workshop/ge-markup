import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { resolve } from 'node:path'

export default defineConfig({
  root: resolve(import.meta.dirname, 'playground'),
  base: './',
  plugins: [vue()],
  resolve: {
    alias: {
      '@goldeneggs/markup': resolve(import.meta.dirname),
    },
  },
  build: {
    outDir: resolve(import.meta.dirname, 'dist-playground'),
    emptyOutDir: true,
  },
})

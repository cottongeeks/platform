import { markdownConfig } from '@cottongeeks/content/markdown'
import { defineConfig } from 'astro/config'

export default defineConfig({
  site: 'https://til.cottongeeks.com',
  build: { format: 'file' },
  trailingSlash: 'never',
  markdown: markdownConfig(),
  devToolbar: { enabled: false },
})

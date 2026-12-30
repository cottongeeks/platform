import { defineCollection } from 'astro:content'
import { glob } from 'astro/loaders'
import { entryId } from './entries'

const notes = defineCollection({
  loader: glob({
    base: '../../content/til',
    pattern: '*.md',
    generateId: ({ entry }) => entryId(entry),
  }),
})

export const collections = { notes }

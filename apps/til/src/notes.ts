import { getCollection } from 'astro:content'
import { entryDate } from './entries'

export const notes = (await getCollection('notes'))
  .sort((a, b) => b.id.localeCompare(a.id))
  .map(entry => ({ entry, ...entryDate(entry.id) }))

// Group after sorting so navigation skips months without notes.
export const months = [...Map.groupBy(notes, note => note.datetime.slice(0, 7))].map(
  ([id, entries]) => ({ id, path: `/archive/${id}`, title: entries[0].month, entries }),
)

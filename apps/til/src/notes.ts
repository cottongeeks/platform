import { getCollection } from 'astro:content'
import { entryDate } from './entries'

export const notes = (await getCollection('notes'))
  .sort((a, b) => b.id.localeCompare(a.id))
  .map(entry => {
    const monthId = entry.id.slice(0, 7)
    return { entry, ...entryDate(entry.id), monthId, archivePath: `/archive/${monthId}` }
  })

// Group after sorting so navigation skips months without notes.
export const months = [...Map.groupBy(notes, note => note.monthId)].map(([id, entries]) => ({
  id,
  path: entries[0].archivePath,
  title: entries[0].month,
  entries,
}))

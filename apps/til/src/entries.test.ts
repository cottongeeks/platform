import { expect, it } from 'vitest'
import { entryId, entryDate } from './entries'

it('orders filenames across years and preserves the local day and minute', () => {
  const ids = ['12-31-2025 23:59.md', '01-01-2026 00:01.md', '01-01-2026 00:00.md'].map(entryId)
  expect(ids.sort()).toEqual(['2025-12-31-2359', '2026-01-01-0000', '2026-01-01-0001'])
  expect(entryDate(ids[1])).toMatchObject({
    month: 'January 2026',
    datetime: '2026-01-01T00:00',
  })
  expect(() => entryId('02-29-2025 13:57.md')).toThrow()
})

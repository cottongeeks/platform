// The filename is a wall clock reading, with no time zone to convert.
export function entryId(filename: string) {
  const match = /^(\d{2})-(\d{2})-(\d{4}) (\d{2}):(\d{2})\.md$/.exec(filename)
  if (match) {
    const [, month, day, year, hour, minute] = match
    const date = `${year}-${month}-${day}`
    const stamp = `${date}T${hour}:${minute}:00.000Z`
    const parsed = new Date(stamp)
    if (Number.isFinite(parsed.valueOf()) && parsed.toISOString() === stamp) {
      return `${date}-${hour}${minute}`
    }
  }
  throw new Error(`Expected a valid MM-DD-YYYY HH:mm.md timestamp, got ${filename}`)
}

const monthYear = new Intl.DateTimeFormat('en-US', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
})
const shortDate = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
})

export function entryDate(id: string) {
  const day = id.slice(0, 10)
  const time = `${id.slice(11, 13)}:${id.slice(13)}`
  const date = new Date(day)
  return {
    datetime: `${day}T${time}`,
    date: shortDate.format(date),
    time,
    month: monthYear.format(date),
  }
}

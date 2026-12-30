import sharp from 'sharp'
import { expect, it } from 'vitest'
import { InvalidNote } from './contract.ts'
import { prepareTil } from './til.ts'

const now = new Date('2027-01-01T00:05:59+02:00')
const id = crypto.randomUUID()
const source = `attachment:${id}`
const image = `![Diagram](${source})`

it('creates a body-only UTC note and one compressed attachment per referenced image', async () => {
  const png = await sharp({ create: { width: 200, height: 100, channels: 4, background: 'teal' } })
    .png({ compressionLevel: 0 })
    .toBuffer()
  const note = await prepareTil(`**Example**\n\n${image}\n\n${image}\n\n\`${image}\``, now, key => {
    expect(key).toBe(id)
    return Promise.resolve(png)
  })
  expect(note.files.size).toBe(2)
  const embedded = '![Diagram](./attachments/2026-12-31-2205-1.png)'
  expect(note.files.get('apps/til/src/content/notes/12-31-2026 22:05.md')?.toString()).toBe(
    `**Example**\n\n${embedded}\n\n${embedded}\n\n\`${image}\`\n`,
  )
  const data = note.files.get('apps/til/src/content/notes/attachments/2026-12-31-2205-1.png')
  expect(data?.length).toBeLessThan(png.length)
  expect(await sharp(data).metadata()).toMatchObject({ format: 'png', width: 200, height: 100 })
})

it.each(['gif', 'webp'] as const)('keeps both frames of an animated %s', async format => {
  const frames = sharp(Buffer.concat([Buffer.alloc(1200, 0), Buffer.alloc(1200, 255)]), {
    raw: { width: 20, height: 40, channels: 3, pageHeight: 20 },
  })
  const input = await frames[format]({ delay: [100, 200], loop: 0 }).toBuffer()
  const note = await prepareTil(image, now, () => Promise.resolve(input))
  const data = note.files.get(`apps/til/src/content/notes/attachments/2026-12-31-2205-1.${format}`)
  expect(await sharp(data, { animated: true }).metadata()).toMatchObject({
    format,
    pages: 2,
    delay: [100, 200],
  })
})

it.each([' ', '---\ndraft: true\n---\nPrivate', '![](attachment:../key)', image])(
  'refuses invalid content or image bytes: %s',
  async markdown => {
    await expect(
      prepareTil(markdown, now, () => Promise.resolve(Buffer.from('not an image'))),
    ).rejects.toThrow(InvalidNote)
  },
)

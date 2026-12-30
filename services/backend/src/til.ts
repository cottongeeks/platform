import { format } from 'oxfmt'
import sharp from 'sharp'
import { optimize } from 'svgo/browser'
import { imageRefs, InvalidNote, maxImageBytes } from './contract.ts'

// No conversion to a common output format. Preserve animated frames and never
// replace an already smaller image with a larger encoding.
async function compress(input: Buffer) {
  if (
    input.subarray(0, 2).toString() === 'BM' &&
    input.length >= 54 &&
    input.readUInt32LE(2) === input.length
  ) {
    return { ext: 'bmp', data: input }
  }
  const image = sharp(input, { animated: true, limitInputPixels: 80_000_000 })
  const meta = await image.metadata()
  const ext = meta.format === 'heif' && meta.compression === 'av1' ? 'avif' : meta.format
  if (ext === 'svg') {
    const svg = optimize(input.toString(), { plugins: ['preset-default', 'removeScripts'] })
    return { ext, data: Buffer.from(svg.data) }
  }
  // Sharp only decodes the first frame of animated PNGs and AVIF sequences.
  if (
    (ext === 'png' && input.includes(Buffer.from('acTL'))) ||
    (ext === 'avif' && input.toString('ascii', 8, 12) === 'avis')
  ) {
    return { ext, data: input }
  }
  if (ext === 'jpeg') image.autoOrient().jpeg({ quality: 85, mozjpeg: true })
  else if (ext === 'png') image.png({ compressionLevel: 9 })
  else if (ext === 'gif') image.gif({ reuse: true })
  else if (ext === 'webp') image.webp({ quality: 85 })
  else if (ext === 'avif') image.avif({ quality: 65, effort: 3 })
  else throw new InvalidNote('Unsupported image format.')
  const encoded = await image.toBuffer()
  return { ext, data: encoded.length < input.length || meta.exif ? encoded : input }
}

export async function prepareTil(
  markdown: string,
  now: Date,
  read: (id: string) => Promise<Buffer>,
) {
  if (!markdown.trim() || markdown.trimStart().split('\n', 1)[0].trim() === '---') {
    throw new InvalidNote('Write a note without YAML frontmatter.')
  }
  const iso = now.toISOString()
  const minute = `${iso.slice(0, 10)}-${iso.slice(11, 16).replace(':', '')}`
  const stamp = `${iso.slice(5, 10)}-${iso.slice(0, 4)} ${iso.slice(11, 16)}`
  const notesDir = 'apps/til/src/content/notes'
  const path = `${notesDir}/${stamp}.md`
  const files = new Map<string, Buffer>()
  const refs = imageRefs(markdown)
  let bytes = 0
  const paths = new Map<string, string>()
  for (const { id } of refs) {
    if (paths.has(id)) continue
    const input = await read(id)
    bytes += input.length
    if (bytes > maxImageBytes) throw new InvalidNote('Attach at most 100 MiB per TIL.')
    const { data, ext } = await compress(input).catch(cause => {
      throw new InvalidNote('Check the attached image format and dimensions.', { cause })
    })
    const name = `${minute}-${paths.size + 1}.${ext}`
    // Astro leaves BMP imports unresolved. Serve those bytes as a static asset.
    paths.set(id, `${ext === 'bmp' ? '' : '.'}/attachments/${name}`)
    files.set(`${ext === 'bmp' ? 'apps/til/public' : notesDir}/attachments/${name}`, data)
  }
  for (const { from, to, id } of refs.reverse()) {
    markdown = markdown.slice(0, from) + paths.get(id) + markdown.slice(to)
  }
  // Match the repository's Markdown overrides before committing to main.
  const { code, errors } = await format(path, markdown, {
    embeddedLanguageFormatting: 'off',
    printWidth: 100,
  })
  if (errors.length || !code.trim()) throw new InvalidNote('Check the Markdown and try again.')
  files.set(path, Buffer.from(code))
  return { files, message: `Add TIL for ${stamp} UTC` }
}

import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { zipSync } from 'fflate'
import { build } from 'rolldown'

// Compile out development-only access before packaging the Web Function.
const dev = process.argv.includes('--dev')
const files: Record<string, Uint8Array> = {}
for (const [platform, input, entryFileNames] of [
  ['node', 'src/main.ts', 'index.mjs'],
  ['browser', 'src/browser.ts', 'app.js'],
] as const) {
  const { output } = await build({
    input,
    platform,
    write: dev,
    transform: { define: { 'import.meta.env.DEV': String(dev) } },
    output: {
      dir: 'dist/dev',
      format: 'esm',
      codeSplitting: false,
      entryFileNames,
      minify: platform === 'browser',
    },
  })
  for (const chunk of output) {
    files[chunk.fileName] = Buffer.from(chunk.type === 'chunk' ? chunk.code : chunk.source)
  }
}
if (dev) process.exit(0)

// Include the Markdown snapshot, never local settings or credentials.
const articles = '../website/src/content/articles'
for (const name of (await readdir(articles)).sort()) {
  if (name.endsWith('.md')) files[`articles/${name}`] = await readFile(`${articles}/${name}`)
}
await mkdir('dist', { recursive: true })
// Stable entry order and local ZIP timestamps let CI compare builds byte for byte.
await writeFile('dist/admin.zip', zipSync(files, { mtime: new Date(2000, 0, 1) }))

import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { zipSync } from 'fflate'
import { build } from 'rolldown'

// Lambda runs Linux x64. Keep native binaries beside their package loaders.
const { output } = await build({
  input: 'src/index.ts',
  platform: 'node',
  write: false,
  external: ['sharp', 'oxfmt'],
  // Lambda disables require(ESM), and Oxfmt is ESM-only.
  output: { format: 'esm', codeSplitting: false, entryFileNames: 'index.mjs' },
})
const files: Record<string, Uint8Array> = {}
for (const chunk of output)
  files[chunk.fileName] = Buffer.from(chunk.type === 'chunk' ? chunk.code : chunk.source)
for (const name of [
  'sharp',
  '@img/colour',
  'detect-libc',
  'semver',
  '@img/sharp-linux-x64',
  '@img/sharp-libvips-linux-x64',
  'oxfmt',
  '@oxfmt/binding-linux-x64-gnu',
  'tinypool',
]) {
  const dir = `node_modules/${name}`
  for (const entry of (
    await readdir(`../../${dir}`, { recursive: true, withFileTypes: true })
  ).sort((a, b) => a.parentPath.localeCompare(b.parentPath) || a.name.localeCompare(b.name))) {
    if (entry.isFile()) {
      const path = `${entry.parentPath}/${entry.name}`
      files[path.slice('../../'.length)] = await readFile(path)
    }
  }
}
await mkdir('dist', { recursive: true })
await writeFile('dist/backend.zip', zipSync(files, { mtime: new Date(2000, 0, 1), level: 4 }))

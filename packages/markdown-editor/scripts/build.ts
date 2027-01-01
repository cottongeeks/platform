import { build } from 'rolldown'
import manifest from '../package.json' with { type: 'json' }

// Ship the provider matchers, but let the host deduplicate CodeMirror.
await build({
  input: 'src/index.ts',
  platform: 'browser',
  external: Object.keys(manifest.dependencies),
  output: { file: 'dist/index.js', format: 'esm' },
})

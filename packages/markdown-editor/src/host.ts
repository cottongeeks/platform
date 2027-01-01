import { Facet } from '@codemirror/state'
import type { EditorOptions } from './index'

// Extensions read the host of this document, even when several editors are open.
export const host = Facet.define<EditorOptions, EditorOptions>({
  combine: values => values[0],
})

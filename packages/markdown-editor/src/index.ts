import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { markdownKeymap, markdownLanguage } from '@codemirror/lang-markdown'
import { HighlightStyle, syntaxHighlighting, syntaxTree } from '@codemirror/language'
import { EditorState, RangeSetBuilder } from '@codemirror/state'
import {
  Decoration,
  EditorView,
  keymap,
  placeholder,
  ViewPlugin,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view'
import { tags as t } from '@lezer/highlight'
import { attachments } from './attach'
import { host } from './host'
import { loadingTitles, pasteHandling } from './paste'

export interface EditorOptions {
  label: string
  markdown?: string
  placeholder?: string
  /** Called on edits and when waiting for pasted link titles starts or ends. */
  onChange: (markdown: string, loadingTitles: boolean) => void
  /** An empty title or failed request falls back to the pasted URL. */
  linkTitle: (url: string) => Promise<string>
  /** Retain the file for undo and return its Markdown destination, e.g. ./attachments/photo.png. */
  stageImage: (file: File, markdown: string) => string
  /** Return a Blob or trusted preview URL, null for a missing file, or undefined to leave Markdown visible. */
  resolveImage: (destination: string) => Blob | string | null | undefined
}

const highlightStyle = HighlightStyle.define([
  { tag: t.heading1, class: 'md-h1' },
  { tag: t.heading2, class: 'md-h2' },
  { tag: t.heading3, class: 'md-h3' },
  { tag: [t.heading4, t.heading5, t.heading6], class: 'md-h4' },
  { tag: t.strong, class: 'md-strong' },
  { tag: t.emphasis, class: 'md-em' },
  { tag: t.strikethrough, class: 'md-strike' },
  { tag: t.link, class: 'md-link' },
  { tag: t.url, class: 'md-url' },
  { tag: t.monospace, class: 'md-code' },
  { tag: t.quote, class: 'md-quote' },
  { tag: [t.processingInstruction, t.meta, t.contentSeparator], class: 'md-mark' },
])

// Only resize # headings so typing `-` under a paragraph doesn't make it jump.
const headingLines = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet

    constructor(view: EditorView) {
      this.decorations = headingDecorations(view)
    }

    update(update: ViewUpdate) {
      if (
        update.docChanged ||
        update.viewportChanged ||
        syntaxTree(update.startState) !== syntaxTree(update.state)
      ) {
        this.decorations = headingDecorations(update.view)
      }
    }
  },
  { decorations: plugin => plugin.decorations },
)

function headingDecorations(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>()
  for (const { from, to } of view.visibleRanges) {
    syntaxTree(view.state).iterate({
      from,
      to,
      enter(node) {
        const level = /^ATXHeading(\d)$/.exec(node.name)?.[1]
        if (!level) return
        const lineStart = view.state.doc.lineAt(node.from).from
        const className = `cm-h${Math.min(Number(level), 4)}${lineStart === 0 ? ' cm-first' : ''}`
        builder.add(lineStart, lineStart, Decoration.line({ class: className }))
        return false
      },
    })
  }
  return builder.finish()
}

/** Mount one editor without taking focus. Destroy it when its host unmounts. */
export function createEditor(parent: HTMLElement, options: EditorOptions) {
  const attach = attachments()
  const state = (doc: string) =>
    EditorState.create({
      doc,
      extensions: [
        host.of(options),
        EditorView.editorAttributes.of({ class: 'cg-markdown' }),
        options.placeholder ? placeholder(options.placeholder) : [],
        history(),
        keymap.of([...markdownKeymap, ...defaultKeymap, ...historyKeymap]),
        markdownLanguage,
        syntaxHighlighting(highlightStyle),
        headingLines,
        pasteHandling(),
        attach.extensions,
        EditorView.lineWrapping,
        // CodeMirror turns these off by default; prose on a phone needs them.
        EditorView.contentAttributes.of({
          'aria-label': options.label,
          spellcheck: 'true',
          autocorrect: 'on',
          autocapitalize: 'sentences',
        }),
        EditorView.updateListener.of(update => {
          const wasLoading = update.startState.field(loadingTitles).size > 0
          const loading = update.state.field(loadingTitles).size > 0
          if (update.docChanged || loading !== wasLoading) {
            options.onChange(update.state.doc.toString(), loading)
          }
        }),
      ],
    })
  const view = new EditorView({ parent, state: state(options.markdown ?? '') })
  return {
    get markdown() {
      return view.state.doc.toString()
    },
    attach: () => attach.attach(view),
    focus: () => view.focus(),
    /** Replace the document and discard undo history and pending title edits. */
    reset(markdown = '') {
      view.setState(state(markdown))
      options.onChange(view.state.doc.toString(), false)
    },
    destroy: () => view.destroy(),
  }
}

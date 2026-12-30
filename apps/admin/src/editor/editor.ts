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
import { loadingTitles, pasteHandling } from './paste'
import { images, submit } from './images'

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

const parent = document.querySelector('main')!
const pick = document.querySelector<HTMLButtonElement>('#attach')!
const save = document.querySelector<HTMLButtonElement>('#save')!
const label = save.querySelector('span')!
const status = document.querySelector<HTMLParagraphElement>('[role=status]')!
const attach = attachments()

// Reset the draft, undo stack and image store together after a confirmed save.
const blank = () =>
  EditorState.create({
    extensions: [
      images.of(new Map()),
      placeholder('What did you learn?'),
      history(),
      keymap.of([...markdownKeymap, ...defaultKeymap, ...historyKeymap]),
      markdownLanguage,
      syntaxHighlighting(highlightStyle),
      headingLines,
      pasteHandling,
      attach.extensions,
      EditorView.lineWrapping,
      // CodeMirror turns these off by default; prose on a phone needs them.
      EditorView.contentAttributes.of({
        'aria-label': 'TIL Markdown',
        spellcheck: 'true',
        autocorrect: 'on',
        autocapitalize: 'sentences',
      }),
      EditorView.updateListener.of(update => {
        if (update.docChanged) {
          status.replaceChildren()
          status.removeAttribute('title')
          status.className = ''
          save.className = ''
          label.textContent = 'Save'
        }
        if (!parent.inert)
          save.disabled =
            !update.state.doc.toString().trim() || update.state.field(loadingTitles).size > 0
      }),
    ],
  })
const view = new EditorView({ parent, state: blank() })
pick.onclick = () => attach.attach(view)
save.onclick = () => {
  if (save.disabled) return
  parent.inert = true
  pick.disabled = save.disabled = true
  label.textContent = 'Saving…'
  status.className = ''
  status.replaceChildren()
  void submit(view.state.doc.toString(), view.state.facet(images))
    .then(result => {
      if ('preview' in result) {
        status.textContent = 'Local preview only. Nothing published.'
        status.title = result.preview
        label.textContent = 'Save'
      } else if ('pull' in result) {
        view.setState(blank())
        save.className = 'saved'
        label.textContent = 'Saved'
        const link = document.createElement('a')
        link.href = `https://github.com/cottongeeks/platform/pull/${result.pull}`
        link.textContent = `PR #${result.pull}`
        status.append(
          link,
          result.autoMerge
            ? ' will merge after checks pass.'
            : ' needs manual merge. Check GitHub.',
        )
      }
    })
    .catch((error: unknown) => {
      label.textContent = 'Save'
      status.className = 'error'
      status.textContent = error instanceof Error ? error.message : 'Could not submit this TIL.'
    })
    .finally(() => {
      parent.inert = false
      pick.disabled = false
      save.disabled = !view.state.doc.toString().trim()
    })
}

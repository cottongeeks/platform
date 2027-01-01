import { syntaxTree } from '@codemirror/language'
import { StateEffect, StateField, type EditorState } from '@codemirror/state'
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view'
import { embeds } from './embeds'
import { host } from './host'
import { asBlock, markdownLink, planPaste } from './pasteRules'

// Inside these, a paste stays exactly as copied. Code blocks and HTML blocks
// count up to their end, since an unclosed fence runs to the end of the note.
const RAW_BLOCKS = new Set(['FencedCode', 'CodeBlock', 'HTMLBlock', 'CommentBlock'])
const RAW_INLINE = new Set(['InlineCode', 'HTMLTag', 'Comment', 'URL', 'Autolink', 'LinkTitle'])

function inRawText(state: EditorState, pos: number): boolean {
  // Typing `[label](` and pasting a URL should just paste the URL.
  if (state.sliceDoc(pos - 2, pos) === '](') return true
  let node = syntaxTree(state).resolveInner(pos, -1)
  for (;;) {
    if (RAW_BLOCKS.has(node.name) && node.from < pos && pos <= node.to) return true
    if (RAW_INLINE.has(node.name) && node.from < pos && pos < node.to) return true
    if (!node.parent) return false
    node = node.parent
  }
}

function handlePaste(event: ClipboardEvent, view: EditorView): boolean {
  const { state } = view
  const { from, to } = state.selection.main
  const data = event.clipboardData
  if (!data || state.selection.ranges.length > 1 || inRawText(state, from)) {
    return false
  }

  const images = Array.from(data.items)
    .filter(item => item.kind === 'file' && item.type.startsWith('image/'))
    .map(item => item.getAsFile())
    .filter(file => file !== null)
  const plan = planPaste({
    text: data.getData('text/plain'),
    html: data.getData('text/html'),
    hasImages: images.length > 0,
    selected: state.sliceDoc(from, to),
    lineBefore: state.sliceDoc(state.doc.lineAt(from).from, from),
    lineAfter: state.sliceDoc(to, state.doc.lineAt(to).to),
  })
  if (!plan) return false

  event.preventDefault()
  if (plan.kind === 'images') {
    attachFiles(view, images, from, to)
    return true
  }
  const insert =
    plan.kind === 'inline'
      ? plan.text
      : asBlock(state.sliceDoc(0, from), state.sliceDoc(to), plan.text)
  // The host must see the pending lookup together with the pasted link.
  const url = plan.kind === 'inline' && plan.titleUrl
  const marker = url && Decoration.widget({ widget: new LoadingTitle() })
  view.dispatch({
    changes: { from, to, insert },
    effects: marker ? showLoading.of({ marker, at: from + 1 }) : [],
    selection: { anchor: from + insert.length },
    scrollIntoView: true,
    userEvent: 'input.paste',
  })
  if (url && marker) void fillLinkTitle(view, marker, insert, url)
  return true
}

export function attachFiles(view: EditorView, files: File[], from: number, to: number) {
  const { state } = view
  const markdown = state.doc.toString()
  const options = state.facet(host)
  const embeds = files.map(file => `!${markdownLink('', options.stageImage(file, markdown))}`)
  const insert = asBlock(state.sliceDoc(0, from), state.sliceDoc(to), embeds.join('\n\n'))
  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor: from + insert.length },
    scrollIntoView: true,
    userEvent: 'input.paste',
  })
}

// Shows "..." inside a pasted [](url) while its title loads. It is a widget,
// not text, so a Save in the meantime stores [](url) and no placeholder.
class LoadingTitle extends WidgetType {
  toDOM() {
    const dots = document.createElement('span')
    dots.className = 'cm-link-loading'
    dots.textContent = '...'
    return dots
  }
}

const showLoading = StateEffect.define<{ marker: Decoration; at: number }>()
const hideLoading = StateEffect.define<Decoration>()

export const loadingTitles = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(markers, tr) {
    markers = markers.map(tr.changes)
    for (const effect of tr.effects) {
      if (effect.is(showLoading)) {
        markers = markers.update({ add: [effect.value.marker.range(effect.value.at)] })
      }
      if (effect.is(hideLoading)) {
        markers = markers.update({ filter: (_from, _to, marker) => marker !== effect.value })
      }
    }
    return markers
  },
  provide: field => EditorView.decorations.from(field),
})

// Only fill the link if its marker and original text survived subsequent edits.
async function fillLinkTitle(view: EditorView, marker: Decoration, link: string, url: string) {
  let title: string
  try {
    const result = await view.state.facet(host).linkTitle(url)
    title = result.trim().replace(/\s+/g, ' ').replaceAll('<', '&lt;') || url
  } catch {
    title = url
  }
  if (!view.dom.parentNode) return
  for (const cursor = view.state.field(loadingTitles).iter(); cursor.value; cursor.next()) {
    if (cursor.value !== marker) continue
    const from = cursor.from - 1
    const to = from + link.length
    const intact = from >= 0 && view.state.sliceDoc(from, to) === link
    view.dispatch({
      changes: intact ? { from, to, insert: markdownLink(title, url) } : [],
      effects: hideLoading.of(marker),
    })
    return
  }
}

export function pasteHandling() {
  // Ctrl+Shift+V (Cmd+Shift+V on a Mac) bypasses the rules in this editor only.
  let plainPaste = false
  return [
    EditorView.domEventHandlers({
      keydown(event) {
        plainPaste = (event.ctrlKey || event.metaKey) && event.shiftKey && event.code === 'KeyV'
      },
      keyup() {
        plainPaste = false
      },
      blur() {
        plainPaste = false
      },
      paste(event, view) {
        return !plainPaste && handlePaste(event, view)
      },
    }),
    loadingTitles,
    embeds,
  ]
}

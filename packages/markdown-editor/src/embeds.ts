// Standalone embeds reveal their Markdown when the cursor moves onto the line.
import { syntaxTree } from '@codemirror/language'
import { Prec, StateField, type EditorState, type Range } from '@codemirror/state'
import { Decoration, EditorView, keymap, WidgetType, type DecorationSet } from '@codemirror/view'
import { bareUrl } from '@cottongeeks/content/embeds/bare-url'
import { Option, Schema } from 'effect'
import { host } from './host'
import { embedTarget, parseHttpUrl, type EmbedTarget } from './pasteRules'

type Target = EmbedTarget | { kind: 'image'; preview: Blob | string | null }

// Use only the height from Instagram's frame, without running embed.js in admin.
const instagramSize = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({
      type: Schema.Literal('MEASURE'),
      details: Schema.Struct({
        height: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 10000 })),
      }),
    }),
  ),
)

interface TwitterWidgets {
  createTweet: (
    id: string,
    box: HTMLElement,
    options: { theme: 'dark'; dnt: true },
  ) => Promise<HTMLElement | undefined>
}

// All posts share the first script load, including posts pasted while it is pending.
let widgets: Promise<TwitterWidgets | undefined> | undefined
async function renderPost(id: string, box: HTMLElement) {
  const link = box.appendChild(document.createElement('a'))
  link.href = `https://x.com/i/web/status/${id}`
  link.target = '_blank'
  link.textContent = 'View post on X'
  widgets ??= new Promise(resolve => {
    const script = document.createElement('script')
    script.src = 'https://platform.twitter.com/widgets.js'
    script.onload = () => {
      const { twttr } = window as Window & { twttr?: { widgets: TwitterWidgets } }
      resolve(twttr?.widgets)
    }
    script.onerror = () => resolve(undefined)
    document.head.append(script)
  })
  const api = await widgets
  // CodeMirror may have removed the preview while the script loaded.
  if (!api || !box.isConnected) return
  try {
    if (await api.createTweet(id, box, { theme: 'dark', dnt: true })) link.remove()
  } catch {
    // Keep the link when X cannot render the post.
  }
}

function render(target: Target, box: HTMLElement) {
  switch (target.kind) {
    case 'image': {
      if (target.preview === null) return box.replaceChildren('Missing image. Attach it again.')
      const image = box.appendChild(document.createElement('img'))
      image.alt = 'Attached image'
      image.onerror = () => box.replaceChildren('Could not preview image. Try another file.')
      if (typeof target.preview === 'string') {
        image.src = target.preview
        return
      }
      const url = URL.createObjectURL(target.preview)
      image.src = url
      return () => URL.revokeObjectURL(url)
    }
    case 'github': {
      const image = box.appendChild(document.createElement('img'))
      image.alt = target.repo
      image.src = `https://opengraph.githubassets.com/1/${target.repo}`
      return
    }
    case 'instagram': {
      const link = box.appendChild(document.createElement('a'))
      link.href = target.permalink
      link.target = '_blank'
      link.textContent = 'View post on Instagram'
      const frame = box.appendChild(document.createElement('iframe'))
      frame.title = 'Instagram post'
      frame.height = '0'
      frame.allowFullscreen = true
      frame.referrerPolicy = 'no-referrer'
      frame.src = `${target.permalink}embed/captioned/?cr=1&v=14`
      const resize = (event: MessageEvent) => {
        if (event.origin !== 'https://www.instagram.com' || event.source !== frame.contentWindow)
          return
        const size = instagramSize(event.data)
        if (Option.isNone(size)) return
        frame.height = String(size.value.details.height)
        link.remove()
      }
      window.addEventListener('message', resize)
      return () => window.removeEventListener('message', resize)
    }
    case 'playlist':
    case 'youtube': {
      // The attributes of YouTube's own embed code.
      const frame = box.appendChild(document.createElement('iframe'))
      frame.src =
        target.kind === 'playlist'
          ? `https://www.youtube.com/embed/videoseries?list=${target.list}`
          : `https://www.youtube.com/embed/${target.id}${target.start ? `?start=${target.start}` : ''}`
      frame.title = 'YouTube video player'
      frame.allow =
        'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share'
      frame.referrerPolicy = 'strict-origin-when-cross-origin'
      frame.allowFullscreen = true
      if (target.kind === 'youtube' && target.vertical) frame.className = 'is-vertical'
      return
    }
    case 'x':
      void renderPost(target.id, box)
  }
}

type EmbedElement = HTMLDivElement & { cleanup?: () => void }

class EmbedWidget extends WidgetType {
  readonly target: Target
  readonly source: string
  constructor(target: Target, source: string) {
    super()
    this.target = target
    this.source = source
  }

  // The same source keeps its DOM, so a playing video survives edits elsewhere.
  override eq(other: EmbedWidget) {
    if (other.source !== this.source || other.target.kind !== this.target.kind) return false
    return (
      this.target.kind !== 'image' ||
      (other.target.kind === 'image' && other.target.preview === this.target.preview)
    )
  }

  toDOM(view: EditorView) {
    const outer: EmbedElement = document.createElement('div')
    outer.className = `cm-embed is-${this.target.kind}`
    const box = outer.appendChild(document.createElement('div'))
    // Rounds the embed up to whole rows, so the text below stays on the grid.
    const observer = new ResizeObserver(() => {
      const row = parseFloat(getComputedStyle(outer).lineHeight)
      outer.style.height = `${Math.ceil(box.offsetHeight / row) * row}px`
      view.requestMeasure()
    })
    observer.observe(box)
    const dispose = render(this.target, box)
    outer.cleanup = () => {
      observer.disconnect()
      dispose?.()
    }
    return outer
  }

  override destroy(outer: EmbedElement) {
    outer.cleanup?.()
  }

  // Clicking the embed puts the cursor on its line, which shows the Markdown.
  override ignoreEvent() {
    return false
  }
}

// Every embed in the note, with where its Markdown starts and ends.
export function findEmbeds(
  state: EditorState,
): { from: number; to: number; target: Target; source: string }[] {
  const embeds: { from: number; to: number; target: Target; source: string }[] = []
  syntaxTree(state).iterate({
    enter(node) {
      if (!['Image', 'Link', 'Autolink', 'URL'].includes(node.name)) return
      const urlNode = node.name === 'URL' ? node : node.node.getChild('URL')
      const url = urlNode && state.sliceDoc(urlNode.from, urlNode.to).replace(/^<(.*)>$/, '$1')
      if (!url) return false
      if (node.name === 'Image') {
        const preview = state.facet(host)?.resolveImage(url)
        if (preview !== undefined) {
          embeds.push({
            from: node.from,
            to: node.to,
            target: { kind: 'image', preview },
            source: url,
          })
        }
        return false
      }
      const paragraph = node.node.parent
      const topLevel =
        paragraph?.name === 'Paragraph' &&
        paragraph.parent?.name === 'Document' &&
        paragraph.from === node.from
      // A bare URL is the paragraph's whole text, as the public renderer reads
      // it, even where GFM leaves trailing punctuation out of the link. A link
      // may have trailing spaces, such as the one a phone keyboard adds after
      // inserted text; Markdown drops them.
      const text = topLevel ? state.sliceDoc(node.from, paragraph.to).replace(/[ \t]+$/, '') : ''
      const parsed =
        node.name === 'URL'
          ? bareUrl(text)
          : text === state.sliceDoc(node.from, node.to)
            ? parseHttpUrl(url)
            : null
      if (!parsed) return false
      const target = embedTarget(parsed)
      if (target)
        embeds.push({ from: node.from, to: node.from + text.length, target, source: parsed.href })
      return false
    },
  })
  return embeds
}

function embedDecorations(state: EditorState): DecorationSet {
  const decorations: Range<Decoration>[] = []
  for (const { from, to, target, source } of findEmbeds(state)) {
    const widget = new EmbedWidget(target, source)
    const line = state.doc.lineAt(from)
    const alone = to <= line.to && line.text.trim() === state.sliceDoc(from, to)
    const editing = state.selection.ranges.some(r => r.from <= line.to && r.to >= line.from)
    const end = state.doc.lineAt(to).to
    // Below the line, the widget starts the next line rather than ending this
    // one: CodeMirror drops a line break after each keystroke typed in front
    // of a block widget at the end of a line.
    const below =
      end < state.doc.length
        ? Decoration.widget({ widget, block: true, side: -1 }).range(end + 1)
        : Decoration.widget({ widget, block: true, side: 1 }).range(end)
    decorations.push(
      alone && !editing
        ? Decoration.replace({ widget, block: true }).range(line.from, line.to)
        : below,
    )
  }
  return Decoration.set(decorations, true)
}

// Block widgets change the layout, so they come from a state field.
const embedField = StateField.define<DecorationSet>({
  create: embedDecorations,
  update(decorations, transaction) {
    const reparsed = syntaxTree(transaction.startState) !== syntaxTree(transaction.state)
    return transaction.docChanged || transaction.selection || reparsed
      ? embedDecorations(transaction.state)
      : decorations
  },
  provide: field => EditorView.decorations.from(field),
})

// Up and Down would jump over a line the embed hides; stop on it instead, so
// its Markdown shows.
function moveOntoEmbed(view: EditorView, forward: boolean): boolean {
  const { state } = view
  const range = state.selection.main
  const line = state.doc.lineAt(range.head)
  const number = line.number + (forward ? 1 : -1)
  if (!range.empty || number < 1 || number > state.doc.lines) return false
  // Still inside a wrapped line: move as usual.
  const moved = view.moveVertically(range, forward)
  if (moved.head !== range.head && state.doc.lineAt(moved.head).number === line.number) return false

  const next = state.doc.line(number)
  let hidden = false
  state.field(embedField).between(next.from, next.to, (from, to) => {
    if (from === next.from && to === next.to) hidden = true
  })
  if (!hidden) return false
  view.dispatch({ selection: { anchor: next.from }, scrollIntoView: true })
  return true
}

export const embeds = [
  embedField,
  Prec.high(
    keymap.of([
      { key: 'ArrowDown', run: view => moveOntoEmbed(view, true) },
      { key: 'ArrowUp', run: view => moveOntoEmbed(view, false) },
    ]),
  ),
]

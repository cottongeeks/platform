// What a paste turns into. Plain functions with no editor or DOM, so tests can
// check them directly.

import { markdownLanguage } from '@codemirror/lang-markdown'
import { github } from '@cottongeeks/content/embeds/github'
import { instagram } from '@cottongeeks/content/embeds/instagram'
import { tweet } from '@cottongeeks/content/embeds/tweet'
import { youTube, youTubePlaylist } from '@cottongeeks/content/embeds/youtube'
import { Option } from 'effect'
import TurndownService from 'turndown'

export interface PasteInput {
  /** The clipboard's plain text. */
  text: string
  /** The clipboard's HTML, or "" when it has none. */
  html: string
  /** Whether the clipboard holds image files. */
  hasImages: boolean
  /** The selected text being replaced. */
  selected: string
  /** The text on the same line before the selection. */
  lineBefore: string
  /** The text on the same line after the selection. */
  lineAfter: string
}

export type PastePlan =
  | { kind: 'images' }
  | { kind: 'block'; text: string }
  /** `titleUrl` is set for a link with empty text, whose page title can fill it. */
  | { kind: 'inline'; text: string; titleUrl?: string }

export type EmbedTarget =
  | { kind: 'youtube'; id: string; start: number; vertical: boolean }
  | { kind: 'playlist'; list: string }
  | { kind: 'github'; repo: string }
  | { kind: 'instagram'; permalink: string }
  | { kind: 'x'; id: string }

// Decides how to handle a paste, or returns null to paste as usual.
export function planPaste({
  text,
  html,
  hasImages,
  selected,
  lineBefore,
  lineAfter,
}: PasteInput): PastePlan | null {
  const trimmed = text.trim()
  const url = parseHttpUrl(trimmed)

  // Copying an image from a browser can also put its URL on the clipboard, but
  // copying cells from a spreadsheet adds a picture of them next to the text.
  if (hasImages && (!trimmed || url)) return { kind: 'images' }

  if (url) {
    // A link label can't span paragraphs.
    if (/\n[ \t]*\n/.test(selected)) return null
    // The TIL renderer recognizes bare URLs in their own paragraphs.
    if (!selected.trim() && !lineBefore.trim() && !lineAfter.trim() && embedTarget(url)) {
      return { kind: 'block', text: url.href }
    }
    const text = markdownLink(selected, trimmed)
    return selected ? { kind: 'inline', text } : { kind: 'inline', text, titleUrl: trimmed }
  }

  const markdown = htmlMarkdown(html)
  const pasted = markdown ?? text
  if (pasted.trim() && !lineAfter.trim() && QUOTE_MARKER.test(lineBefore)) {
    // The line already starts the quote, as after Enter on a quoted line.
    const marker = `${lineBefore.trimEnd()} `
    return { kind: 'inline', text: quoteBlock(pasted, marker).slice(marker.length) }
  }
  if (pasted.trim() && !lineBefore.trim() && !lineAfter.trim()) {
    return { kind: 'block', text: quoteBlock(pasted) }
  }
  return markdown ? { kind: 'inline', text: markdown } : null
}

const QUOTE_MARKER = /^[ \t]*(?:>[ \t]?)+$/

// Only these elements carry something the plain text loses. Copies from
// editors such as VS Code are HTML too, but only styled lines, and their plain
// text keeps the indentation that HTML conversion would collapse. <code> counts
// only outside a code block, whose plain text is exact.
const FORMATTED = /<(?:a|b|strong|i|em|ul|ol|blockquote)\b/i
const CODE_BLOCK = /<pre\b/i
const INLINE_CODE = /<code\b/i

const turndown = new TurndownService({ bulletListMarker: '-', emDelimiter: '*', br: '\\' })
turndown.remove(['script', 'style'])
// Paragraphs, links, bold, italics, inline code, lists and quotes convert.
// Everything else, such as headings, code blocks, images and tables, keeps
// only its text.
turndown.addRule('plainBlock', {
  filter: ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'pre', 'tr'],
  replacement: content => `\n\n${content}\n\n`,
})
turndown.addRule('plainInline', {
  filter: ['td', 'th'],
  replacement: content => `${content} `,
})
turndown.addRule('dropped', { filter: ['img', 'hr'], replacement: () => '' })
// Code text skips Markdown escaping, which it needs once it is plain text.
turndown.addRule('codeBlock', {
  filter: node => node.nodeName === 'CODE' && node.parentNode?.nodeName === 'PRE',
  replacement: content => turndown.escape(content),
})
turndown.addRule('link', {
  filter: node => node.nodeName === 'A',
  replacement(content, node) {
    const href = node.getAttribute('href')?.trim() ?? ''
    return parseHttpUrl(href) && content.trim() ? markdownLink(content, href) : content
  },
})
turndown.addRule('strong', {
  filter: ['strong', 'b'],
  replacement(content, node) {
    // Google Docs wraps the whole copy in <b style="font-weight:normal">.
    const normal = /font-weight:\s*(?:normal|[1-5]00)\b/.test(node.getAttribute('style') ?? '')
    return normal || !content.trim() ? content : `**${content}**`
  },
})
turndown.addRule('listItem', {
  filter: 'li',
  replacement(content, node) {
    const list = node.parentNode as HTMLElement | null
    const start = Number(list?.getAttribute('start') ?? 1) || 1
    const index = list ? Array.prototype.indexOf.call(list.children, node) : 0
    const prefix = list?.nodeName === 'OL' ? `${start + index}. ` : '- '
    const body = content.replace(/^\n+/, '').replace(/\n+$/, content.endsWith('\n\n') ? '\n' : '')
    const indented = body.replace(/\n(?=[^\n])/g, `\n${' '.repeat(prefix.length)}`)
    return `${prefix}${indented}${node.nextSibling ? '\n' : ''}`
  },
})

// The clipboard's HTML as Markdown, or null when its plain text says as much.
export function htmlMarkdown(html: string): string | null {
  if (!FORMATTED.test(html) && (CODE_BLOCK.test(html) || !INLINE_CODE.test(html))) return null
  const markdown = turndown.turndown(html).replace(/[ \t]+$/gm, '')
  return markdown.trim() ? markdown : null
}

export function parseHttpUrl(text: string): URL | null {
  if (!text || /\s/.test(text)) return null
  try {
    const url = new URL(text)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url : null
  } catch {
    return null
  }
}

// Match the same URLs as the public renderer, without running its HTML in admin.
export function embedTarget(url: URL): EmbedTarget | null {
  const video = youTube.match(url)
  if (Option.isSome(video))
    return {
      kind: 'youtube',
      id: video.value.id,
      start: Option.getOrElse(video.value.start, () => 0),
      vertical: url.pathname.startsWith('/shorts/'),
    }
  const playlist = youTubePlaylist.match(url)
  if (Option.isSome(playlist)) return { kind: 'playlist', list: playlist.value }
  const post = tweet.match(url)
  if (Option.isSome(post)) return { kind: 'x', id: post.value.id }
  const permalink = instagram.match(url)
  if (Option.isSome(permalink)) return { kind: 'instagram', permalink: permalink.value }
  const repo = github.match(url)
  return Option.isSome(repo) ? { kind: 'github', repo: repo.value } : null
}

// [label](url), keeping whitespace around the label outside the brackets.
export function markdownLink(label: string, url: string): string {
  const [, lead = '', text = '', trail = ''] = /^(\s*)([\s\S]*?)(\s*)$/.exec(label) ?? []
  return `${lead}[${text.replace(/(?<!\\)[[\]]/g, '\\$&')}](${linkDestination(url)})${trail}`
}

// Unbalanced parentheses would end the link early, so wrap those URLs in <>.
function linkDestination(url: string): string {
  const safe = url.replaceAll('<', '%3C').replaceAll('>', '%3E')
  let depth = 0
  for (const char of safe) {
    if (char === '(') depth++
    else if (char === ')' && --depth < 0) break
  }
  return depth === 0 && !/\s/.test(safe) ? safe : `<${safe}>`
}

// Quotes every line as is with `marker`. Blank lines become the bare marker so
// the paragraphs stay in one quote; blank lines at the start and end are
// dropped.
export function quoteBlock(text: string, marker = '> '): string {
  const lines = text.replace(/\r\n?/g, '\n').replace(/^(?:[ \t]*\n)+|(?:\n[ \t]*)+$/g, '')
  return keepLineBreaks(lines)
    .split('\n')
    .map(line => (line.trim() ? `${marker}${line}` : marker.trimEnd()))
    .join('\n')
}

// Inside these, a backslash before a line break is a literal backslash.
const NO_HARD_BREAK = new Set(['HardBreak', 'InlineCode', 'HTMLTag', 'Comment', 'URL', 'Autolink'])

// Ends every line that runs on into the same paragraph with `\`, Markdown's
// line break, since a single line break in copied text is meant as one. The
// last line of a paragraph, list item, heading or code block keeps its end,
// where a `\` would show as is.
function keepLineBreaks(text: string): string {
  const tree = markdownLanguage.parser.parse(text)
  let result = ''
  let last = 0
  for (let at = text.indexOf('\n'); at !== -1; at = text.indexOf('\n', at + 1)) {
    for (let node = tree.resolveInner(at, 1); node.parent; node = node.parent) {
      if (NO_HARD_BREAK.has(node.name)) break
      if (node.name === 'Paragraph' && at < node.to) {
        result += `${text.slice(last, at)}\\`
        last = at
        break
      }
    }
  }
  return result + text.slice(last)
}

// The text to insert so `block` stands alone, with a blank line between it
// and the text before and after it.
export function asBlock(before: string, after: string, block: string): string {
  const newlines = (space: string) => space.split('\n').length - 1
  const lead = before.trim() ? 2 - Math.min(2, newlines(/\s*$/.exec(before)?.[0] ?? '')) : 0
  const trail = 2 - Math.min(2, newlines(/^\s*/.exec(after)?.[0] ?? ''))
  return '\n'.repeat(lead) + block + '\n'.repeat(trail)
}

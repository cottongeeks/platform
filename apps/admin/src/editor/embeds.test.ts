import { markdownLanguage } from '@codemirror/lang-markdown'
import { ensureSyntaxTree } from '@codemirror/language'
import { EditorState } from '@codemirror/state'
import { markdownConfig } from '@cottongeeks/content/markdown'
import { expect, it } from 'vitest'
import { findEmbeds } from './embeds'

const renderer = await markdownConfig().processor.createRenderer({ syntaxHighlight: false })
const providers = [
  'https://x.com/jack/status/20?t=AbC_',
  'https://www.instagram.com/p/DUk0SS4k_U6/',
  'https://youtu.be/dQw4w9WgXcQ?si=AbC',
  'https://www.youtube.com/playlist?list=PL_a-12',
  'https://github.com/org/repo',
]

// The editor previews exactly the links the published note embeds, whatever
// typed or inserted them.
it.each([
  ...providers.flatMap(url => [
    url,
    `${url} `,
    `${url}\t\n\nNext`,
    `Text\n\n  <${url}>  \n\nNext`,
    `[Post](${url}) `,
    `[Post](${url}) `,
    `![](${url})`,
    // One paragraph with the text around it.
    `Text\n${url}`,
    `${url}  \nText`,
    `${url}_`,
    `${url}'`,
    `${url}.`,
    `> ${url}`,
  ]),
  'www.x.com/jack/status/20',
])('previews the published embeds of %j', async note => {
  const state = EditorState.create({ doc: note, extensions: markdownLanguage })
  ensureSyntaxTree(state, state.doc.length, 5000)
  const { code } = await renderer.render(note)
  const published = code.match(/twitter-tweet|instagram-media|youtube-embed|class="repo"/g) ?? []
  expect(findEmbeds(state).length).toBe(published.length)
})

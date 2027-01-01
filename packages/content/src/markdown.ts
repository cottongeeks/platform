import { satteri, type SatteriResolvedOptions } from '@astrojs/markdown-satteri'
import { Array, Option } from 'effect'
import { defineHastPlugin, type Features } from 'satteri'
import { bareUrl } from './embeds/bare-url.ts'
import { github } from './embeds/github.ts'
import { instagram } from './embeds/instagram.ts'
import { tweet } from './embeds/tweet.ts'
import { youTube, youTubePlaylist } from './embeds/youtube.ts'
import { headingAnchorsPlugin } from './heading-anchors.ts'
import { mathPlugin } from './math-plugin.ts'

// The article type checker must parse the same syntax as Astro.
export const markdownFeatures = { math: true } satisfies Features
const embeds = [youTube, youTubePlaylist, tweet, instagram, github]

// Keep the original link as a fallback. Only a standalone link gets a
// preview, never a citation in prose, a quote or a list.
const links = defineHastPlugin({
  name: 'cottongeeks-embeds',
  // Bare URLs read their paragraph's source.
  options: { position: true },
  element: {
    filter: ['p'],
    visit(node, ctx) {
      const [link, ...rest] = node.children
      if (ctx.parent(node)?.type !== 'root' || link?.type !== 'element' || link.tagName !== 'a')
        return
      // GFM leaves trailing punctuation, such as the `_` ending some share
      // tokens, outside a bare link. A provider URL alone in its paragraph
      // keeps it, as the editor's preview does.
      const { start, end } = node.position ?? {}
      const source = start && end ? ctx.source.slice(start.offset, end.offset).trim() : ''
      const whole = rest.length ? bareUrl(source) : null
      const keep = whole && embeds.some(embed => Option.isSome(embed.html(whole)))
      if (rest.length && !keep) return
      if (keep) {
        const text = { type: 'text' as const, value: source }
        const properties = { href: whole.href }
        ctx.setField(node, 'children', [
          { type: 'element', tagName: 'a', properties, children: [text] },
        ])
      }
      const url = keep ? whole : URL.parse(String(link.properties.href))
      if (!url || !['https:', 'http:'].includes(url.protocol)) return
      ctx.setProperty(node, 'data-source', url.hostname.replace(/^(www|mobile|m|music)\./, ''))
      const html = Array.findFirst(embeds, provider => provider.html(url))
      if (Option.isSome(html)) ctx.insertAfter(node, { type: 'raw', value: html.value })
    },
  },
})

export const markdownConfig = (...plugins: SatteriResolvedOptions['mdastPlugins']) => ({
  processor: satteri({
    features: markdownFeatures,
    mdastPlugins: [mathPlugin, ...plugins],
    hastPlugins: [links, headingAnchorsPlugin],
  }),
  shikiConfig: { langAlias: { sshconfig: 'ssh-config' } },
})

import { satteri, type SatteriResolvedOptions } from '@astrojs/markdown-satteri'
import { Array, Option } from 'effect'
import { defineHastPlugin, type Features } from 'satteri'
import { github } from './embeds/github.ts'
import { tweet } from './embeds/tweet.ts'
import { youTube, youTubePlaylist } from './embeds/youtube.ts'
import { headingAnchorsPlugin } from './heading-anchors.ts'
import { mathPlugin } from './math-plugin.ts'

// The article type checker must parse the same syntax as Astro.
export const markdownFeatures = { math: true } satisfies Features
const embeds = [youTube, youTubePlaylist, tweet, github]

// Keep the original link as a fallback. Only a standalone link gets a
// preview, never a citation in prose, a quote or a list.
const links = defineHastPlugin({
  name: 'cottongeeks-embeds',
  element: {
    filter: ['p'],
    visit(node, ctx) {
      if (ctx.parent(node)?.type !== 'root' || node.children.length !== 1) return
      const link = node.children[0]
      if (link.type !== 'element' || link.tagName !== 'a') return
      const url = URL.parse(String(link.properties.href))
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

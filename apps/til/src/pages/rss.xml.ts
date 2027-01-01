import rss from '@astrojs/rss'
import type { APIContext } from 'astro'
import { experimental_AstroContainer as AstroContainer } from 'astro/container'
import { render } from 'astro:content'
import { notes } from '../notes'
import { rssContent, rssTitle } from '../rss'

export async function GET(context: APIContext) {
  const site = context.site ?? context.url.origin
  const container = await AstroContainer.create()
  const items = notes.slice(0, 50).map(async ({ entry, archivePath, datetime }) => {
    const link = new URL(`${archivePath}#${entry.id}`, site).href
    // RSS requires a zone. Preserve the filename's clock time on every build host.
    const pubDate = new Date(`${datetime}Z`)
    // Render through Astro so local images use the same optimized assets as the archive.
    const { Content } = await render(entry)
    return {
      title: rssTitle(pubDate),
      link,
      pubDate,
      content: rssContent(await container.renderToString(Content), link),
    }
  })

  return rss({
    title: 'Things I learned · cottongeeks',
    description: 'Short notes from cottongeeks',
    site,
    trailingSlash: false,
    items: await Promise.all(items),
    customData: '<language>en-us</language>',
  })
}

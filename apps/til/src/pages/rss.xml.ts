import rss from '@astrojs/rss'
import type { APIContext } from 'astro'
import { experimental_AstroContainer as AstroContainer } from 'astro/container'
import { render } from 'astro:content'
import { notes } from '../notes'
import { rssContent } from '../rss'

export async function GET(context: APIContext) {
  const site = context.site ?? context.url.origin
  const container = await AstroContainer.create()
  const items = notes.slice(0, 50).map(async ({ entry, archivePath, datetime, date, time }) => {
    const link = new URL(`${archivePath}#${entry.id}`, site).href
    // Render through Astro so local images use the same optimized assets as the archive.
    const { Content } = await render(entry)
    const { title, content } = rssContent(await container.renderToString(Content), link)
    return {
      title: title ?? `${date} ${time}`,
      link,
      // RSS requires a zone. Preserve the filename's clock time on every build host.
      pubDate: new Date(`${datetime}Z`),
      content,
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

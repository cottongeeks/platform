import { markdownConfig } from '@cottongeeks/content/markdown'
import { expect, it } from 'vitest'
import { rssContent, rssTitle } from './rss'

const renderer = await markdownConfig().processor.createRenderer({ syntaxHighlight: false })

it.each([
  ['https://x.com/example/status/123', 'twitter-tweet'],
  ['https://www.instagram.com/p/DUk0SS4k_U6/', 'instagram-media'],
  ['https://youtu.be/AE4wxt70aUM?t=90', 'youtube.com/embed/AE4wxt70aUM?start=90'],
  ['https://www.youtube.com/playlist?list=PL_a-12', 'youtube.com/embed/videoseries?list=PL_a-12'],
  ['https://github.com/example/project', 'opengraph.githubassets.com/1/example/project'],
])('keeps the source link, preview and commentary in order for %s', async (url, preview) => {
  const { code: html } = await renderer.render(`[Original](${url})\n\nMy **notes**.`)
  const link = html.indexOf(`<a href="${url}">Original</a>`)
  expect(link).toBeGreaterThan(-1)
  expect(html.indexOf(preview)).toBeGreaterThan(link)
  expect(html.indexOf('My <strong>notes</strong>.')).toBeGreaterThan(html.indexOf(preview))

  const content = rssContent(html, 'https://til.cottongeeks.com/archive/2026-12#2026-12-30-1250')
  expect(content).toContain(`href="${url}"`)
  expect(content).toContain('My <strong>notes</strong>.')
  expect(content).not.toContain(preview)
  expect(content).not.toContain('<script')
})

it.each([
  ['https://www.instagram.com/hobonichi_global/p/DUk0SS4k_U6/?img_index=2', 'p/DUk0SS4k_U6'],
  ['https://instagram.com/reel/Ab-c_D?igsh=share_', 'reel/Ab-c_D'],
])('embeds the captioned Instagram permalink while preserving %s', async (url, path) => {
  const { code } = await renderer.render(url)
  expect(code).toContain(`<a href="${url}">${url}</a>`)
  expect(code).toContain(`data-instgrm-permalink="https://www.instagram.com/${path}/"`)
  expect(code).toContain('data-instgrm-captioned')
  expect(code).toContain('https://www.instagram.com/embed.js')
})

it('leaves profiles, stories, malformed posts and lookalike hosts as links', async () => {
  const { code } = await renderer.render(
    [
      'https://instagram.com/example/',
      'https://instagram.com/stories/example/123/',
      'https://instagram.com/p/abc/extra/',
      'https://notinstagram.com/p/DUk0SS4k_U6/',
    ].join('\n\n'),
  )
  expect(code).not.toContain('instagram-media')
  expect(code).not.toContain('<script')
})

it('keeps trailing punctuation in a provider URL alone in its paragraph', async () => {
  const { code: html } = await renderer.render(
    'https://youtu.be/AE4wxt70aUM?si=AbC_\n\nhttps://example.org_',
  )
  expect(html).toContain('<a href="https://youtu.be/AE4wxt70aUM?si=AbC_">')
  expect(html).toContain('youtube.com/embed/AE4wxt70aUM')
  expect(html).toContain('<a href="https://example.org">https://example.org</a>_')
})

it('titles RSS items with the publication date and four-digit UTC time', () => {
  expect(rssTitle(new Date('2026-01-24T14:30Z'))).toBe('24 Jan 2026 1430')
  expect(rssTitle(new Date('2026-01-01T00:01Z'))).toBe('1 Jan 2026 0001')
})

it('uses absolute URLs for RSS links and images', () => {
  const content = rssContent(
    `<pre><a href="/archive">Earlier notes</a></pre>
    <img src="/_astro/my diagram.webp" alt="Diagram">`,
    'https://til.cottongeeks.com/archive/2026-12#2026-12-30-1250',
  )
  expect(content).toContain('href="https://til.cottongeeks.com/archive"')
  expect(content).toContain('src="https://til.cottongeeks.com/_astro/my%20diagram.webp"')
})

it('renders heading links and math without enabling article components', async () => {
  const { code } = await renderer.render('## Example\n\n$x^2$\n\n<Counter />')
  expect(code).toContain('href="#example"')
  expect(code).toContain('class="katex"')
  expect(code).not.toContain('cg-component')
})

it('marks ordinary bookmarks without embedding citations or GitHub issues', async () => {
  const repo = '[project](https://github.com/example/project)'
  const { code: html } = await renderer.render(
    `https://example.org\n\nSee ${repo}.\n\n- ${repo}\n\n> ${repo}\n\nhttps://github.com/example/project/issues/1`,
  )
  expect(html.match(/data-source="[^"]+"/g)).toEqual([
    'data-source="example.org"',
    'data-source="github.com"',
  ])
  expect(html).not.toContain('<img')
})

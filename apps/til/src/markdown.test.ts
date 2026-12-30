import { markdownConfig } from '@cottongeeks/content/markdown'
import { expect, it } from 'vitest'

const renderer = await markdownConfig().processor.createRenderer({ syntaxHighlight: false })

it.each([
  ['https://x.com/example/status/123', 'twitter-tweet'],
  ['https://youtu.be/AE4wxt70aUM?t=90', 'youtube.com/embed/AE4wxt70aUM?start=90'],
  ['https://www.youtube.com/playlist?list=PL_a-12', 'youtube.com/embed/videoseries?list=PL_a-12'],
  ['https://github.com/example/project', 'opengraph.githubassets.com/1/example/project'],
])('keeps the source link, preview and commentary in order for %s', async (url, preview) => {
  const { code: html } = await renderer.render(`[Original](${url})\n\nMy **notes**.`)
  const link = html.indexOf(`<a href="${url}">Original</a>`)
  expect(link).toBeGreaterThan(-1)
  expect(html.indexOf(preview)).toBeGreaterThan(link)
  expect(html.indexOf('My <strong>notes</strong>.')).toBeGreaterThan(html.indexOf(preview))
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

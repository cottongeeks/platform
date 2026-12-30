import { describe, expect, it } from 'vitest'
import { articleMarkdown } from './processor'

const renderer = await articleMarkdown.processor.createRenderer({ syntaxHighlight: false })
const compile = async (markdown: string) => (await renderer.render(markdown)).code.trim()

// The player URL in a compiled YouTube embed.
const playerOf = (html: string) => /<iframe src="([^"]+)"/.exec(html)?.[1]

describe('embeds', () => {
  it.each([
    ['https://www.youtube.com/watch?v=AE4wxt70aUM', 'https://www.youtube.com/embed/AE4wxt70aUM'],
    [
      'https://m.youtube.com/watch?feature=share&v=AE4wxt70aUM',
      'https://www.youtube.com/embed/AE4wxt70aUM',
    ],
    ['https://youtu.be/AE4wxt70aUM?si=abc', 'https://www.youtube.com/embed/AE4wxt70aUM'],
    ['<https://youtu.be/AE4wxt70aUM>', 'https://www.youtube.com/embed/AE4wxt70aUM'],
    ['https://www.youtube.com/shorts/AE4wxt70aUM', 'https://www.youtube.com/embed/AE4wxt70aUM'],
    ['https://youtu.be/AE4wxt70aUM?t=1m30s', 'https://www.youtube.com/embed/AE4wxt70aUM?start=90'],
    ['[The talk](https://youtu.be/AE4wxt70aUM)', 'https://www.youtube.com/embed/AE4wxt70aUM'],
    [
      'https://www.youtube.com/playlist?list=PL_a-12',
      'https://www.youtube.com/embed/videoseries?list=PL_a-12',
    ],
    [
      'https://www.youtube.com/watch?v=AE4wxt70aUM&t=42',
      'https://www.youtube.com/embed/AE4wxt70aUM?start=42',
    ],
  ])('embeds the YouTube video %s', async (url, player) => {
    const html = await compile(`Before.\n\n${url}\n\nAfter.`)
    expect(playerOf(html)).toBe(player)
    expect(html).toContain('<div class="youtube-embed"><iframe')
    expect(html).toContain('<p>Before.</p>')
    expect(html).toContain('<p>After.</p>')
  })

  it.each([
    'https://x.com/vikhyatk/status/1915356257164419168',
    'https://twitter.com/vikhyatk/status/1915356257164419168/photo/1',
  ])('keeps the original URL above the dark X widget for %s', async url => {
    const html = await compile(url)
    expect(html).toContain(`<a href="${url}">${url}</a>`)
    expect(html.indexOf('class="twitter-tweet"')).toBeGreaterThan(html.indexOf(url))
    expect(html).toContain('data-theme="dark" data-dnt="true"')
    expect(html).toContain('https://platform.twitter.com/widgets.js')
  })

  it.each([
    ['inside text', 'Watch https://youtu.be/AE4wxt70aUM now.'],
    ['in a quote', '> https://youtu.be/AE4wxt70aUM'],
    ['in a list', '- https://youtu.be/AE4wxt70aUM'],
    ['a channel', 'https://www.youtube.com/@cottongeeks'],
    ['a malformed video id', 'https://youtu.be/AE4wxt70aU'],
    ['a profile', 'https://x.com/vikhyatk'],
    ['a post id that is not a number', 'https://x.com/vikhyatk/status/abc'],
    ['another host', 'https://example.com/watch?v=AE4wxt70aUM'],
  ])('leaves a URL %s as a link', async (_, markdown) => {
    const html = await compile(markdown)
    expect(html).not.toContain('<iframe')
    expect(html).not.toContain('twitter-tweet')
    expect(html).toContain('<a href=')
  })

  it('renders a labeled repository card alongside an article component', async () => {
    const html = await compile('[Source](https://github.com/example/project)\n\n<Counter />')
    expect(html).toContain('<a href="https://github.com/example/project">Source</a>')
    expect(html.indexOf('opengraph.githubassets.com')).toBeGreaterThan(html.indexOf('Source'))
    expect(html).toContain('<cg-component')
  })
})

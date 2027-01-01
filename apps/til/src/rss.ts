import { parse } from 'node-html-parser'

const timestamp = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'UTC',
})

export function rssTitle(pubDate: Date) {
  return timestamp.format(pubDate).replace(',', '').replace(':', '')
}

export function rssContent(html: string, link: string) {
  // Astro can render links inside <pre>, which the parser otherwise treats as plain text.
  const body = parse(html, { blockTextElements: { script: true, style: true } })
  // Keep the original source links instead of browser-only previews.
  for (const preview of body.querySelectorAll(
    'script, .twitter-tweet, .instagram-media, .youtube-embed, .repo, .heading-anchor',
  )) {
    preview.remove()
  }
  for (const element of body.querySelectorAll('a[href], img[src]')) {
    const key = element.localName === 'img' ? 'src' : 'href'
    element.setAttribute(key, new URL(element.attributes[key], link).href)
  }
  return body.innerHTML
}

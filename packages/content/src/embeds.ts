import { Option } from 'effect'

// One kind of embed, such as a YouTube video: the HTML it writes for a URL it
// recognizes, or none for any other URL.
export interface Embed<A> {
  readonly name: string
  readonly match: (url: URL) => Option.Option<A>
  readonly html: (url: URL) => Option.Option<string>
}

// An embed from `match`, which reads what the embed needs from a URL it
// recognizes, such as a video id, and `render`, which writes the HTML for it.
// `A` ties the two together, so `render` gets exactly what `match` read.
export const defineEmbed = <A>(embed: {
  readonly name: string
  readonly match: (url: URL) => Option.Option<A>
  readonly render: (data: A) => string
}): Embed<A> => ({
  name: embed.name,
  match: embed.match,
  html: url => Option.map(embed.match(url), embed.render),
})

export const escapeHtml = (text: string) =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')

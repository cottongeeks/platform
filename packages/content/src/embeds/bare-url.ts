// The URL a paragraph stands for when its whole text is one bare URL. GFM
// leaves trailing punctuation out of the link, such as the `_` that ends some
// share tokens, but alone in a paragraph it belongs to the URL.
export const bareUrl = (text: string): URL | null => {
  const token = text.trim()
  if (!token || /\s/.test(token)) return null
  // GFM links a bare www. address to http://.
  const url = URL.parse(token.startsWith('www.') ? `http://${token}` : token)
  return url && ['https:', 'http:'].includes(url.protocol) ? url : null
}

// Adapted from Cloud Under's public-domain lambda-edge-nice-urls and the original live function.
// CloudFront calls this global entry point before looking up the cache key.
/** @param {{request: {uri: string, headers: {host: {value: string}}}}} event */
// oxlint-disable-next-line no-unused-vars
function handler(event) {
  const request = event.request
  const host = request.headers.host.value
  const uri = request.uri

  // Canonicalize the host first. As on the original site, redirects omit the query string.
  if (host === 'cottongeeks.com') {
    return {
      statusCode: 301,
      statusDescription: 'Moved Permanently',
      headers: {
        'cloudfront-functions': { value: 'generated-by-CloudFront-Functions' },
        location: { value: 'https://www.cottongeeks.com' + uri },
      },
    }
  }

  if (uri.length > 1 && uri.endsWith('/')) {
    // Keep the redirect relative on www, without allowing a network-path redirect.
    const path = uri.slice(0, -1).replace(/^[/\\]+/, '/')
    return {
      statusCode: 301,
      statusDescription: 'Moved Permanently',
      headers: { location: { value: path } },
    }
  }

  // Forward admin routes to the Web Function exactly as the Effect router expects.
  if (uri === '/admin' || uri.startsWith('/admin/') || uri.startsWith('/api/admin/')) return request

  // Astro emits /articles.html. Leave the root, file extensions and query parameters alone.
  if (/\/[^/.]+$/.test(uri)) request.uri += '.html'
  return request
}

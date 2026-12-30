import { HttpServerResponse } from 'effect/http'

// Each page loads only its own client and third-party resources.
export const page = (options: {
  title: string
  script: string
  policy: string[]
  style: string
  body: string
}) =>
  HttpServerResponse.text(
    `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content">
<meta name="robots" content="noindex">
<title>${options.title} · cottongeeks</title>
<style>${options.style}</style>
<script type="module" src="${options.script}"></script>
</head>
<body>${options.body}</body>
</html>`,
    {
      contentType: 'text/html; charset=utf-8',
      headers: {
        'Content-Security-Policy': [
          "default-src 'none'",
          "frame-ancestors 'none'",
          "base-uri 'none'",
          ...options.policy,
        ].join('; '),
        'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
        'Referrer-Policy': 'no-referrer-when-downgrade',
      },
    },
  )

export const homePage = page({
  title: 'Admin',
  script: '/app.js',
  policy: [
    "style-src 'unsafe-inline' https://accounts.google.com/gsi/style",
    "script-src 'self' https://accounts.google.com/gsi/client",
    "connect-src 'self' https://accounts.google.com/gsi/",
    'frame-src https://accounts.google.com/gsi/',
    'img-src https://*.googleusercontent.com data:',
  ],
  body: '<noscript>Enable JavaScript to sign in with Google.</noscript>',
  style: `
:root { color-scheme: dark; background: #1e1e2e; color: #cdd6f4; font: 16px/1.55 ui-monospace, Menlo, Consolas, monospace; }
body { margin: 0; }
main { max-width: 46ch; margin: 18vh auto 2lh; padding: 0 2ch; }
header { border-bottom: 1px solid #585b70; padding-bottom: .5lh; color: #a6adc8; }
strong { color: #94e2d5; }
h1 { font-size: 1.4em; margin: 1lh 0 .5lh; }
h1::before { content: '> '; color: #a6e3a1; }
p { margin: 0; color: #bac2de; overflow-wrap: anywhere; }
.google { color-scheme: light; margin: 1lh 0 .5lh; width: fit-content; }
.google[aria-disabled=true] { opacity: .6; pointer-events: none; }
.session { display: flex; align-items: center; flex-wrap: wrap; gap: 1ch; margin: 1lh 0; }
.session img { border-radius: 50%; }
.session div { min-width: 0; }
button { margin-left: auto; background: none; border: none; padding: 0; cursor: pointer; font: inherit; }
a, button { color: #89b4fa; text-decoration: underline; text-underline-offset: .2em; }
a:hover, button:hover { color: #cdd6f4; }
:focus-visible { outline: 2px solid #89b4fa; outline-offset: 4px; }
.warning { color: #f9e2af; }
`,
})

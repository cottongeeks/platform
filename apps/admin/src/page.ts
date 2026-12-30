import { HttpServerResponse } from 'effect/http'

// The shell never contains session data or articles. The Effect UI app checks
// the session before requesting the private article list.
export const page = HttpServerResponse.text(
  `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Admin · cottongeeks</title>
<style>
:root { color-scheme: dark; background: #1e1e2e; color: #cdd6f4; font: 16px/1.55 ui-monospace, Menlo, Consolas, monospace; }
body { margin: 0; }
main { max-width: 88ch; margin: 2lh auto; padding: 0 2ch; }
.login { max-width: 42ch; margin-top: 18vh; }
header { border-bottom: 1px solid #585b70; padding-bottom: .5lh; color: #a6adc8; }
strong { color: #94e2d5; }
h1 { font-size: 1.4em; margin: 1lh 0 .5lh; }
h1::before { content: '> '; color: #a6e3a1; }
p { margin: 0; color: #bac2de; overflow-wrap: anywhere; }
.google { color-scheme: light; margin: 1lh 0 .5lh; width: fit-content; }
.google[aria-disabled=true] { opacity: .6; pointer-events: none; }
.session { display: flex; align-items: center; flex-wrap: wrap; gap: 1ch; margin: 1lh 0 .5lh; }
.session img { border-radius: 50%; }
.session div { min-width: 0; }
.session button { margin-left: auto; }
small { color: #a6adc8; }
table { border-collapse: collapse; width: 100%; }
th, td { text-align: left; vertical-align: top; padding: .5lh 2ch .5lh 0; border-bottom: 1px solid #45475a; }
th { color: #a6adc8; font-weight: normal; }
td:first-child { white-space: nowrap; }
td:last-child, th:last-child { padding-right: 0; text-align: right; }
button { background: none; border: none; padding: 0; cursor: pointer; font: inherit; }
a, button { color: #89b4fa; text-decoration: underline; text-underline-offset: .2em; }
a:hover, button:hover { color: #cdd6f4; }
:focus-visible { outline: 2px solid #89b4fa; outline-offset: 4px; }
.warning { color: #f9e2af; }
@media (max-width: 65ch) {
  thead { position: absolute; clip-path: inset(50%); }
  tr { display: grid; grid-template-columns: 1fr auto; border-bottom: 1px solid #45475a; padding: .5lh 0; }
  td { padding: 0; border: none; font-size: .85em; color: #bac2de; }
  td:nth-child(2) { grid-area: 1 / 1 / 2 / 3; font-size: 1rem; overflow-wrap: anywhere; }
}
</style>
<script type="module" src="/admin/app.js"></script>
</head>
<body><noscript>Enable JavaScript to sign in with Google.</noscript></body>
</html>`,
  {
    contentType: 'text/html; charset=utf-8',
    headers: {
      'Content-Security-Policy': [
        "default-src 'none'",
        "frame-ancestors 'none'",
        "base-uri 'none'",
        "style-src 'unsafe-inline' https://accounts.google.com/gsi/style",
        "script-src 'self' https://accounts.google.com/gsi/client",
        "connect-src 'self' https://accounts.google.com/gsi/",
        'frame-src https://accounts.google.com/gsi/',
        'img-src https://*.googleusercontent.com data:',
      ].join('; '),
      'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
      'Referrer-Policy': 'no-referrer-when-downgrade',
    },
  },
)

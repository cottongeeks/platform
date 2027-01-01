import { page } from '../page.ts'

export const editorPage = (readOnly: boolean) =>
  page({
    title: 'New TIL',
    script: '/til.js',
    policy: [
      "style-src 'unsafe-inline'",
      "script-src 'self' https://platform.twitter.com/widgets.js https://platform.twitter.com/js/",
      `connect-src 'self' ${process.env.UPLOAD_ORIGIN ?? ''}`,
      'frame-src https://www.youtube.com https://platform.twitter.com https://www.instagram.com/p/ https://www.instagram.com/reel/',
      'img-src https://opengraph.githubassets.com data: blob:',
    ],
    body: `
<header>
  <h1>New TIL</h1>
  <p role="status">${readOnly ? 'Agent access · Read only' : ''}</p>
  <button id="attach" ${readOnly ? 'disabled' : ''} aria-label="Attach image" title="Attach image">
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24">
      <path d="M20.5 11.5 12.3 19.7a5 5 0 0 1-7-7l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4l7.8-7.8"/>
    </svg>
  </button>
  <button id="save" disabled title="${import.meta.env.DEV ? 'Test locally without publishing' : 'Save and publish TIL'}">
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24">
      <path d="M5 3h11l5 5v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm2 0v6h9V3M7 21v-8h10v8"/>
    </svg>
    <span>Save</span>
  </button>
</header>
<main${readOnly ? ' inert' : ''}><noscript>Enable JavaScript to write a TIL.</noscript></main>`,
    style: `
:root {
  --row: 28px;
  --fg: #e4e1f5;
  --mark: #6c5f9a;
  --pink: #ff2a6d;
  --cyan: #05d9e8;
  --violet: #b967ff;
  --mint: #01ffc3;
  color-scheme: dark;
  background: #0b0a12;
  color: var(--fg);
  font: 17px/var(--row) -apple-system, BlinkMacSystemFont, 'Segoe UI', Inter, Roboto, 'Helvetica Neue', sans-serif;
  -webkit-text-size-adjust: 100%;
  text-size-adjust: 100%;
}
/* Only the note scrolls. Long errors must leave both controls on screen. */
body {
  position: fixed; inset: 0; margin: 0; padding-top: env(safe-area-inset-top);
  display: grid; grid-template: auto minmax(0, 1fr) / minmax(0, 1fr);
}
header {
  display: flex; align-items: center; gap: 1.5ch; min-height: 2lh;
  padding: 0 calc(env(safe-area-inset-right) + 2.5ch) 0 calc(env(safe-area-inset-left) + 2.5ch);
  border-bottom: 1px solid rgb(108 95 154 / .35); font-size: 14px;
}
h1 { flex: none; margin: 0; color: var(--mark); font: inherit; font-weight: 600; }
[role=status] { flex: 1; min-width: 0; margin: .5lh 0; font-size: 13px; line-height: 16px; text-align: right; overflow-wrap: anywhere; color: var(--mint); }
[role=status].error { color: var(--pink); }
a { color: var(--cyan); }
button {
  display: flex; flex: none; align-items: center; justify-content: center; gap: .75ch;
  height: 32px; min-width: 32px; padding: 0; border: 0; border-radius: 999px;
  background: transparent; color: var(--mark); font: inherit; cursor: pointer;
}
svg { fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linejoin: round; stroke-linecap: round; }
#save { min-width: 80px; padding: 0 1.5ch; border: 1px solid var(--mark); color: var(--fg); font-size: 13px; font-weight: 600; }
button:disabled { opacity: .45; cursor: default; }
button:hover:enabled, #save:hover:enabled { color: var(--cyan); border-color: currentColor; }
#save.saved { color: var(--mint); border-color: currentColor; opacity: 1; }
.error ~ #save { color: var(--pink); border-color: currentColor; }
:focus-visible { outline: 2px solid var(--cyan); outline-offset: 2px; }
main .cm-editor { height: 100%; }
main .cm-editor.cm-focused { outline: none; }
.cm-editor .cm-scroller { font: inherit; }
.cm-editor .cm-content {
  box-sizing: border-box; width: 100%; max-width: 760px; margin: 0 auto;
  padding: 1lh calc(env(safe-area-inset-right) + 2.5ch) 40vh calc(env(safe-area-inset-left) + 2.5ch);
  caret-color: var(--cyan);
}
main .cm-content ::selection { background: rgb(255 42 109 / .35); }
/* Keep headings, wrapped lines and previews on Logger's baseline grid. */
main .cm-line:is(.cm-h1,.cm-h2,.cm-h3,.cm-h4) { font-weight: 700; }
main .cm-line.cm-h1 { font-size: 26px; }
main .cm-line.cm-h2 { font-size: 22px; }
main .cm-line.cm-h3 { font-size: 19px; }
main .cm-line:is(.cm-h1,.cm-h2):not(.cm-first) { padding-top: 1lh; }
.md-h1 { color: var(--pink); text-shadow: 0 0 12px rgb(255 42 109 / .55); }
.md-h2 { color: var(--cyan); text-shadow: 0 0 12px rgb(5 217 232 / .5); }
.md-h3 { color: var(--violet); text-shadow: 0 0 12px rgb(185 103 255 / .5); }
.md-h4 { color: var(--mint); text-shadow: 0 0 12px rgb(1 255 195 / .4); }
.md-strong { color: #fffb96; font-weight: 700; }
.md-em { color: #ffb3e6; font-style: italic; }
.md-quote { color: #c9a8ff; font-style: italic; }
.md-strike { color: #9a93b8; text-decoration: line-through; }
.md-link { color: var(--cyan); }
.md-url { color: rgb(5 217 232 / .6); }
.md-code { font: .9em/1 ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', monospace; color: var(--mint); }
.md-mark, .cm-link-loading, .cm-editor .cm-placeholder { color: var(--mark); text-shadow: none; }
.cm-link-loading { animation: pulse 1.2s ease-in-out infinite; }
@keyframes pulse { 50% { opacity: .3; } }
.cm-editor.is-file-drag { box-shadow: inset 0 0 0 1px rgb(5 217 232 / .25); }
.cm-attach-drop-marker { position: absolute; z-index: 2; height: 2px; margin-top: -1px; background: var(--cyan); box-shadow: 0 0 8px rgb(5 217 232 / .7); pointer-events: none; }
.cm-embed { padding: 0 2px 0 6px; }
.cm-embed img, .cm-embed iframe { display: block; max-width: 100%; border: 0; border-radius: 6px; box-shadow: 0 0 16px rgb(185 103 255 / .25); }
.cm-embed img { max-height: 12lh; }
.cm-embed.is-instagram iframe { width: 540px; color-scheme: normal; }
.cm-embed:is(.is-youtube, .is-playlist) iframe { width: 100%; aspect-ratio: 16 / 9; }
.cm-embed iframe.is-vertical { width: auto; height: 18lh; aspect-ratio: 9 / 16; }
/* Include the widget's margins in the measured height and keep its corners transparent. */
.cm-embed.is-x > div { display: flow-root; color-scheme: normal; }
@media (max-width: 720px) {
  header, .cm-editor .cm-content { padding-inline: calc(env(safe-area-inset-left) + 1rem) calc(env(safe-area-inset-right) + 1rem); }
}
`,
  })

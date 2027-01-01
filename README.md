# Cottongeeks

[Cottongeeks](https://www.cottongeeks.com) is Deepak Jois’s software consultancy. This repository contains the main website, a collection of short notes, and the private app for writing notes.

## What to read

- [Articles](https://www.cottongeeks.com/articles) are longer pieces. You can also follow the [RSS feed](https://www.cottongeeks.com/rss.xml).
- [Things I learned](https://til.cottongeeks.com) collects short, timestamped notes. The [TIL RSS feed](https://til.cottongeeks.com/rss.xml) includes the 50 newest notes.

## How the sites fit together

Both public sites keep Markdown alongside their code. The [main website](apps/website/) stores [articles](apps/website/src/content/articles/) and the [Things I learned app](apps/til/) stores [notes](apps/til/src/content/notes/). Each note’s filename gives its date and time.

The sites share a [Markdown renderer](packages/content/src/markdown.ts) for math, heading links, and embedded previews, and a [design package](packages/design/) for typography and layout. Articles can also include interactive examples that run in the browser.

Astro builds each public site into static pages. CloudFront serves each site from its own private S3 bucket. The [admin app](apps/admin/) runs separately on AWS Lambda and delegates publishing to a [private backend](services/backend/). The [infrastructure code](infra/) defines all three sites using AWS CDK.

## Create a TIL

Sign in at [admin](https://admin.cottongeeks.com/) and follow **New TIL**. Paste a URL over selected text to link it. Paste on an empty line to quote text or preview a supported embed. Shift-paste skips the smart rules.

To embed an Instagram post or Reel, paste its link in a paragraph of its own. The account must be public and allow embeds. Readers who block Instagram can still follow the link.

Use the paperclip beside **Save**, drop images or paste them. Move the cursor onto an image to edit its alt text. Reloading discards the draft and its attachments.

**Save** commits the UTC-stamped note and images directly to `main` and links to the commit. CI builds and deploys the site after checks pass. If another note took that UTC minute, submit again next minute. Check GitHub before retrying an interrupted request.

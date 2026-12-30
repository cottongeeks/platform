# Cottongeeks

[Cottongeeks](https://www.cottongeeks.com) is Deepak Jois’s software consultancy. This repository contains the main website, a collection of short notes, and the private app that lists articles and drafts.

## What to read

- [Articles](https://www.cottongeeks.com/articles) are longer pieces. You can also follow the [RSS feed](https://www.cottongeeks.com/rss.xml).
- [Things I learned](https://til.cottongeeks.com) collects short, timestamped notes. The [TIL RSS feed](https://til.cottongeeks.com/rss.xml) includes the 50 newest notes.

## How the sites fit together

Both public sites start with Markdown. The [main website](apps/website/) keeps its [articles](apps/website/src/content/articles/) alongside the site code. The [Things I learned app](apps/til/) reads [notes](content/til/) from a separate folder, using each filename as the entry’s date and time.

The sites share a [Markdown renderer](packages/content/src/markdown.ts) for math, heading links, and embedded previews, and a [design package](packages/design/) for typography and layout. Articles can also include interactive examples that run in the browser.

Astro builds each public site into static pages. CloudFront serves each site from its own private S3 bucket. The [admin app](apps/admin/) runs separately on AWS Lambda and reads a snapshot of the same articles. The [infrastructure code](infra/) defines all three sites using AWS CDK.

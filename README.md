# Cottongeeks platform

[www.cottongeeks.com](https://www.cottongeeks.com) is a static Astro site served by CloudFront from a private S3 bucket. The [website](apps/website/) owns the articles and a local admin server. The [CDK app](infra/) defines the production infrastructure.

## Run the site

Use Node.js 24 and npm 11. Run commands from the repository root. Local development and tests need no AWS credentials.

```sh
npm ci
npm run dev
```

Run `npm run build` to write the site to `apps/website/dist/`, then `npm run preview` to serve that build locally. The preview does not run the CloudFront function.

Install dependencies with `npm install -w apps/website <package>` or `npm install -w infra <package>`. The workspaces share one root lockfile and manage their TypeScript versions separately.

## Write an article

Add a Markdown file to [apps/website/src/content/articles](apps/website/src/content/articles/). Use a unique lowercase slug with hyphens between words.

```yaml
---
title: My first article
slug: my-first-article
date: 2026-01-15
draft: true
description: A short summary for readers and the RSS feed.
---
```

**Drafts are public by URL.** This example builds at `/articles/2026-01-15-my-first-article`. Set `draft: false` to include it in [the article list](https://www.cottongeeks.com/articles) and [RSS](https://www.cottongeeks.com/rss.xml). Changing the date or slug changes the URL.

Put a YouTube or X URL in its own paragraph to embed it. See [the demo article](apps/website/src/content/articles/demo.md) for math and interactive components such as `<Counter initial={5} />`.

### Article images

Store images in `apps/website/src/content/articles/attachments/<slug>/`, using the article's `slug` from its frontmatter. Keep site-wide assets such as favicons in `apps/website/public/`.

Use a relative path and descriptive alt text in the article, as in `demo.md`:

```md
![Neovim start screen with shortcuts and recent files](./attachments/demo/nvim_scratch.png)
```

Astro optimizes the image at build time and writes the generated `/_astro/` URL into the HTML. A path starting with `/` bypasses this processing.

## Run the local admin

`npm run admin` starts a separate Effect server on `localhost:4322`. It reads the Markdown files on each request, including drafts. Override `HOST`, `PORT` or `ARTICLES_DIR` as needed. The admin is not deployed.

Set `ADMIN_SESSION_SECRET` to a local secret of at least 32 characters and `ADMIN_EMAILS` to a comma-separated allowlist. With the same secret in your shell, run `node apps/website/scripts/admin-session.ts you@example.com` for an allowed address. Send the resulting token as the `cg_admin_session` cookie to `GET /admin`. Without a valid session, the server returns 401.

## Publish the website

[CI](.github/workflows/ci.yml) checks pull requests and pushes to `main`. To reproduce the required `checks` job after `npm ci`:

```sh
npm run fmt:check
npm run lint
npm run typecheck
npm test
npm run build
npm run synth
```

On `main`, a successful run uploads hashed assets first and keeps older ones for cached pages. It then syncs pages and removes obsolete files. CloudFront caches pages for up to five minutes. To republish, run [CI](https://github.com/cottongeeks/platform/actions/workflows/ci.yml) manually on `main`.

## Infrastructure

CI generates the CloudFormation template but **does not deploy infrastructure**. Changes to the [viewer request function](infra/functions/viewer-request.js) also require a stack deployment. It redirects the apex domain to `www`, removes trailing slashes except at the root, and maps extensionless paths to `.html` files. Redirects drop query strings.

Run `npm run synth` and review `infra/cdk.out/CottongeeksProduction.template.json`. To deploy, sign the AWS CLI into the hosting account, verify it with `aws sts get-caller-identity`, then run `npm run deploy:production -w infra`. The stack runs in `us-east-1` and needs no CDK bootstrap.

The [stack](infra/lib/website.ts) uses the existing Route 53 zone and GitHub OIDC provider. It manages the apex and `www` records, certificate, distribution, bucket and publishing role. The role trusts only this repository's `main` branch and can list the bucket and write or delete its objects. If the stack is recreated, refresh these GitHub Actions variables:

| Repository variable   | Stack output       |
| --------------------- | ------------------ |
| `PRODUCTION_BUCKET`   | `ProductionBucket` |
| `PRODUCTION_ROLE_ARN` | `PublisherArn`     |

## Dependency updates

[Dependabot](.github/dependabot.yml) checks npm and GitHub Actions weekly. [Auto-merge](.github/workflows/dependabot-automerge.yml) waits for required checks on minor and patch updates. Review major and unclassified updates manually.

Keep the `require-ci` ruleset, repository auto-merge and the `cottongeeks-deps` GitHub App enabled. The workflow uses `DEPS_APP_CLIENT_ID` and `DEPS_APP_PRIVATE_KEY` from **Dependabot secrets** so merges trigger CI on `main`.

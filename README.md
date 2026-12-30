# Cottongeeks platform

[www.cottongeeks.com](https://www.cottongeeks.com) is a static Astro site served by CloudFront from a private S3 bucket. The [website](apps/website/) owns the Markdown. It shares [article schemas and formatting](packages/content/) with the [Effect admin](apps/admin/). The [CDK app](infra/) defines the production infrastructure.

## Run the site

Use Node.js 24 and npm 11. Run commands from the repository root. Local development and tests need no AWS credentials.

```sh
npm ci
npm run dev
```

Run `npm run build` to write the site to `apps/website/dist/`, then `npm run preview` to serve that build locally. The preview does not run the CloudFront function.

Install dependencies with `npm install -w apps/website <package>` or `npm install -w infra <package>`. The workspaces share one root lockfile and manage their TypeScript versions separately.

## Shared design

Both sites use [@cottongeeks/design](packages/design/), a CSS-only workspace. Import `@cottongeeks/design` first, then override the [article palette](packages/design/index.css) in `:root` as [TIL](apps/til/src/styles.css) does. Use `.page` for the 80-character column, `.site-bar` for navigation, `.masthead` for the title and `.entry` for a date followed by content. On narrow screens the date moves above the content.

For long-form text, import `@cottongeeks/design/prose.css` and wrap the body in `.prose`. Use `ch` for horizontal spacing and `lh` for vertical spacing. Use `rlh` to align smaller labels to the body text's line height. The Markdown renderer supplies embed icons and math styles separately.

## Things I learned

The [TIL site](apps/til/) reads `content/til/` from the repository root. Keep the content checkout in `content/`, which Git ignores here. Each file contains just the Markdown body. Use the local time as written, a unique minute per entry, and relative image links such as `![Diagram](./attachments/diagram.png)`.

The homepage shows the six latest notes in full. `/archive` lists months. For example, `02-26-2025 13:57.md` appears in `/archive/2025-02`. Put a link in its own paragraph to show a source icon and, for X posts, YouTube videos or playlists, and GitHub repositories, a preview below it. Links in prose, quotes and lists stay inline.

Run `npm run til` for development. `npm run build` also builds `apps/til/dist/`; serve it with `npm run preview -w apps/til`. Without the content checkout the index and archive are empty. Every entry in the directory is included in the build. The website deployment does not publish TIL.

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

Articles and TIL notes share the [Markdown renderer](packages/content/src/markdown.ts). Put a bare URL or a labeled link such as `[The talk](https://youtu.be/4RUiVAlJE2w)` in its own paragraph. Both sites keep the link above the X post, YouTube video or playlist, or GitHub repository card. Both support math and heading links. Only articles support interactive components such as `<Counter initial={5} />`. See [the demo article](apps/website/src/content/articles/demo.md).

### Article images

Store images in `apps/website/src/content/articles/attachments/<slug>/`, using the article's `slug` from its frontmatter. Keep site-wide assets such as favicons in `apps/website/public/`.

Use a relative path and descriptive alt text in the article, as in `demo.md`:

```md
![Neovim start screen with shortcuts and recent files](./attachments/demo/nvim_scratch.png)
```

Astro optimizes the image at build time and writes the generated `/_astro/` URL into the HTML. A path starting with `/` bypasses this processing.

## Run the local admin

Run `npm run admin` and open `/admin` on `localhost:3000`. The Effect server reads the website's Markdown on each request, including drafts. Override `HOST`, `PORT` or `ARTICLES_DIR` as needed. Without `ADMIN_SESSION_SECRET`, development uses a random key that lasts until restart. `DEV_ADMIN_BYPASS=true npm run admin` starts a local test session without Google. The production bundle excludes this bypass and requires a secret of at least 32 characters.

### Google sign-in

The public web client ID lives in [contract.ts](apps/admin/src/contract.ts). In [Google Cloud](https://console.cloud.google.com/auth/clients), register `http://localhost`, `http://localhost:3000` and `https://www.cottongeeks.com` as authorized JavaScript origins. For another origin, set `ADMIN_ORIGIN` to its exact origin without a trailing slash and register it with Google. Use HTTPS outside localhost.

Allow both [admin accounts](apps/admin/src/session-token.ts) in the Google consent screen audience. The Google Identity Services button or One Tap returns an ID token to the browser, which posts it to `/api/admin/session`. The server verifies the token and accepts only the two verified addresses in `AdminEmail`. No redirect URI or Google client secret is required.

The server checks the signed HttpOnly cookie and allowlist on every session and article read. Sessions last 30 days and renew on the first authenticated request after a day. The browser remembers the last email as a Google login hint. Sign out clears the cookie and hint, disables automatic selection and skips One Tap until the next page load.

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

On `main`, CI compares both synthesized CloudFormation templates and the admin ZIP against the last successful deployment. After checks and static publishing succeed, CI calls [Deploy infrastructure](.github/workflows/infrastructure.yml) only if those outputs changed. The workflow serializes production updates and skips superseded commits. To retry, run **CI** manually on `main`.

CI assumes `CottongeeksInfrastructure` in the account identified by `PRODUCTION_ROLE_ARN`. The static publisher stays limited to the site bucket. The [deployment role](infra/github-deployer.yml) trusts GitHub OIDC only for this repository's `main` branch. Its separate `CottongeeksGitHubDeployer` stack must be provisioned by an operator in `us-east-1` with `CAPABILITY_NAMED_IAM` and the production stack's `DistributionId` output as the `DistributionId` parameter. CI cannot update its own permissions. The first run without a `DeploymentDigest` stack output deploys the full build.

Run `npm run synth` to package `apps/admin/dist/admin.zip` and review the templates in `infra/cdk.out/`. For a manual AWS deployment, sign the AWS CLI into the hosting account, verify it with `aws sts get-caller-identity`, then run `npm run deploy:production -w infra` while CI is idle. Both stacks run in `us-east-1` and need no CDK bootstrap.

The command deploys `CottongeeksAdminCode` first, uploads the ZIP to its private versioned bucket and pins the Lambda Web Function in `CottongeeksProduction` to that version. The production stack generates a signing key in Secrets Manager. CloudFront signs requests to the IAM-protected endpoint for `/admin`, `/admin/*` and `/api/admin/*`, forwards the session cookie and disables caching.

The ZIP includes the Markdown snapshot, so article edits refresh the admin list. Website-only changes such as CSS or images skip infrastructure deployment. The [viewer request function](infra/functions/viewer-request.js) is part of the production template. It redirects the apex domain to `www`, removes trailing slashes except at the root, and maps extensionless static paths to `.html` files. Redirects drop query strings.

The [stack](infra/lib/website.ts) uses the existing Route 53 zone and GitHub OIDC provider. It manages the apex and `www` records, certificate, distribution, bucket and publishing role. The role trusts only this repository's `main` branch and can list the bucket and write or delete its objects. If the stack is recreated, refresh these GitHub Actions variables:

| Repository variable   | Stack output       |
| --------------------- | ------------------ |
| `PRODUCTION_BUCKET`   | `ProductionBucket` |
| `PRODUCTION_ROLE_ARN` | `PublisherArn`     |

## Dependency updates

[Dependabot](.github/dependabot.yml) checks npm and GitHub Actions weekly. [Auto-merge](.github/workflows/dependabot-automerge.yml) waits for required checks on minor and patch updates. Review major and unclassified updates manually.

Keep the `require-ci` ruleset, repository auto-merge and the `cottongeeks-deps` GitHub App enabled. The workflow uses `DEPS_APP_CLIENT_ID` and `DEPS_APP_PRIVATE_KEY` from **Dependabot secrets** so merges trigger CI on `main`.

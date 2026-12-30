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

The [TIL site](apps/til/) reads [content/til/](content/til/) from the repository root. Each file contains just the Markdown body. Use the local time as written, a unique minute per entry, and relative image links such as `![Diagram](./attachments/diagram.png)`.

The homepage shows the six latest notes in full. `/archive` lists months. For example, `02-26-2025 13:57.md` appears in `/archive/2025-02`. Put a link in its own paragraph to show a source icon and, for X posts, YouTube videos or playlists, and GitHub repositories, a preview below it. Links in prose, quotes and lists stay inline.

Run `npm run til` for development. `npm run build` also builds `apps/til/dist/`; serve it with `npm run preview -w apps/til`. Every entry in the directory is public on [til.cottongeeks.com](https://til.cottongeeks.com). Run `npm run fmt` before committing. Both sites format Markdown without applying language-specific formatters to embedded examples or YAML frontmatter.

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

Run `npm run admin` and open `/` on `localhost:3000`. The Effect server reads the website's Markdown on each request, including drafts. Override `HOST`, `PORT` or `ARTICLES_DIR` as needed. Without `ADMIN_SESSION_SECRET`, development uses a random key that lasts until restart. `DEV_ADMIN_BYPASS=true npm run admin` starts a local test session without Google. The production bundle excludes this bypass and requires a secret of at least 32 characters.

### Google sign-in

The public web client ID lives in [contract.ts](apps/admin/src/contract.ts). In [Google Cloud](https://console.cloud.google.com/auth/clients), register `http://localhost`, `http://localhost:3000` and `https://admin.cottongeeks.com` as authorized JavaScript origins. For another origin, set `ADMIN_ORIGIN` to its exact origin without a trailing slash and register it with Google. Use HTTPS outside localhost.

Allow both [admin accounts](apps/admin/src/session-token.ts) in the Google consent screen audience. The Google Identity Services button or One Tap returns an ID token to the browser, which posts it to `/api/session`. The server verifies the token and accepts only the two verified addresses in `AdminEmail`. No redirect URI or Google client secret is required.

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

A separate [TIL job](.github/scripts/publish-til.sh) compares the paths and bytes in the tested build against the last successful upload. An unchanged build reads the marker under `_deploy/` without writing to S3. Changed output from shared CSS or Markdown counts, even when no notes changed.

## Infrastructure

The [shared CDK stack](infra/lib/website.ts) gives each site its own CloudFront distribution, certificate and DNS record. `www` and `til` serve private S3 buckets. Only `www` handles the apex redirect. [Admin](https://admin.cottongeeks.com/) serves a Lambda Web Function at the root.

All deployment jobs assume [CottongeeksInfrastructure](infra/github-deployer.yml) via GitHub OIDC on this repository's `main` branch. The comparison session can only describe the three site stacks. It reads the static sites' `ProductionBucket` outputs. Each publishing session can only list, write and delete in its own bucket. Only the infrastructure job uses the full deployment policy. The admin Lambda runs under its own execution role.

On `main`, CI compares the website template, TIL template and admin build independently. The admin digest covers both admin templates and the ZIP. The serialized [infrastructure workflow](.github/workflows/infrastructure.yml) skips superseded commits and rechecks all three digests before deploying only the changed stacks. To retry, run **CI** manually on `main`.

### First deployment

Run CDK from the orb with operator credentials while CI is idle. All stacks use `us-east-1` and need no CDK bootstrap. Before pushing a new site's workflow, run the checks above and review the synthesized templates. For TIL:

1. Verify `aws sts get-caller-identity` against the account hosting `CottongeeksProduction`. Run `npm run deploy:til -w infra` to create `CottongeeksTil` without touching `www`.
2. Read `ProductionBucket` from `aws cloudformation describe-stacks --region us-east-1 --stack-name CottongeeksTil`. Set `BUCKET` to that output and run `bash .github/scripts/publish-til.sh` from the root with the tested build. Verify the homepage and a monthly archive over HTTPS.
3. Deploy [infra/github-deployer.yml](infra/github-deployer.yml) as `CottongeeksGitHubDeployer` with `CAPABILITY_NAMED_IAM`. Use the `DistributionId` and `ProductionBucket` outputs of `CottongeeksProduction` for the parameters of the same names. Pass the equivalent outputs of `CottongeeksTil` as `TilDistributionId` and `TilBucket`, and the `DistributionId` of `CottongeeksAdmin` as `AdminDistributionId`. Repeat this step if a site is recreated.
4. Set the GitHub Actions repository variable `PRODUCTION_ROLE_ARN` to the `DeployerArn` output of `CottongeeksGitHubDeployer`. Use CI for subsequent publishes and infrastructure updates. CI cannot update its own permissions. Review and apply any changes to the role separately before shipping.

### Main website and admin

For the initial website deployment, `npm run deploy:production -w infra` creates `CottongeeksProduction`. For admin, register the [Google origin](#google-sign-in) and run `npm run deploy:admin -w infra`. This deploys `CottongeeksAdminCode`, uploads the ZIP to its private versioned bucket and pins the Lambda Web Function in `CottongeeksAdmin` to that version. The admin stack generates a signing key in Secrets Manager. CloudFront signs all requests to the IAM-protected endpoint, forwards the session cookie and disables caching. Verify sign-in at the root and check `/api/session` before enabling CI.

The ZIP includes the Markdown snapshot, so article edits refresh the admin list. Website-only changes such as CSS or images skip infrastructure deployment. The [viewer request function](infra/functions/viewer-request.js) is part of the production template. It redirects the apex domain to `www`, removes trailing slashes except at the root, and maps extensionless static paths to `.html` files. Redirects drop query strings.

## Dependency updates

[Dependabot](.github/dependabot.yml) checks npm and GitHub Actions weekly. [Auto-merge](.github/workflows/dependabot-automerge.yml) waits for required checks on minor and patch updates. Review major and unclassified updates manually.

Keep the `require-ci` ruleset, repository auto-merge and the `cottongeeks-deps` GitHub App enabled. The workflow uses `DEPS_APP_CLIENT_ID` and `DEPS_APP_PRIVATE_KEY` from **Dependabot secrets** so merges trigger CI on `main`.

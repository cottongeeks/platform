# Cottongeeks platform

## Documentation

- Keep `README.md` user-friendly. Explain what Cottongeeks offers, where to read articles and notes, and how to use the editor in plain language.
- Keep technical instructions for agents in `AGENTS.md`, including setup, testing, deployment and maintenance. Update them when workflows change.

## Work from the repository root

- Use Node.js 24 and npm 11. Run `npm ci` once. Install dependencies in the owning workspace, e.g. `npm install -w apps/website <package>`. Keep one root lockfile and independent TypeScript versions.
- Try Jujutsu (`jj`) first. In a worktree, check `.jj/repo` for the colocated Git repository. Fall back to Git only when there is no Jujutsu checkout.
- Start the website with `npm run dev`, Things I learned (TIL) with `npm run til`, or the admin with `npm run admin`. Local development and tests need no AWS credentials.
- Run `npm run build` to generate `apps/website/dist/` and `apps/til/dist/`. Serve them with `npm run preview` and `npm run preview -w apps/til` respectively. Preview skips CloudFront routing.
- After code changes, run `npm run fmt`, `npm run lint`, `npm run typecheck`, `npm test` and `npm run build`. For infrastructure changes, also run `npm run synth` and inspect `infra/cdk.out/`. The [CI checks](.github/workflows/ci.yml) use `npm run fmt:check` instead of formatting and always run synth.
- Add terse comments explaining the purpose of data structures and the behavior of intricate logic.
- Keep workflow YAML declarative. Put nontrivial shell logic in `.github/scripts/` and call it from a step.

## Public sites

### Articles

- Add Markdown files to [apps/website/src/content/articles/](apps/website/src/content/articles/). Follow [demo.md](apps/website/src/content/articles/demo.md) for YAML frontmatter: `title`, `slug`, `date` (`YYYY-MM-DD`), `draft` (boolean) and `description` for the listing and RSS. Use a unique slug of lowercase letters and digits with hyphens between words.
- **Drafts are public by URL.** Changing the date or slug changes `/articles/YYYY-MM-DD-<slug>`. Set `draft: false` to include an article in the production listing and RSS. The dev listing includes drafts.
- Store article images in `attachments/<slug>/` beside the Markdown. Use descriptive alt text and relative paths like `./attachments/demo/nvim_scratch.png` so Astro optimizes images into `/_astro/`. Leading `/` bypasses optimization. Keep site-wide assets in `apps/website/public/`.
- Keep `ArticleFrontmatter`, YAML settings, URLs and date formatting in `@cottongeeks/content`. Preserve the duplicate-slug check in `apps/website/src/content.config.ts`: Astro can silently replace entries on a cold build.

### TIL notes

- Every note in [apps/til/src/content/notes/](apps/til/src/content/notes/) is public. Write only the Markdown body, without frontmatter. Name new files `MM-DD-YYYY HH:mm.md` in UTC, one entry per minute. Display timestamps as written. For example, `02-26-2025 13:57.md` appears in `/archive/2025-02`.
- Link images with relative paths such as `./attachments/diagram.png`. Keep the six latest notes in full on the homepage and all months in `/archive`.

### Shared Markdown

- Register shared Sätteri plugins in [packages/content/src/markdown.ts](packages/content/src/markdown.ts) and article-only plugins in [apps/website/src/markdown/processor.ts](apps/website/src/markdown/processor.ts). Add providers with `defineEmbed` in `packages/content/src/embeds/`. Render previews without fetching at build time.
- Only a bare URL or labeled link alone in a top-level paragraph gets source styling. Keep the original link above previews for Instagram posts and Reels, X posts, YouTube videos or playlists, and GitHub repositories. Leave links in prose, quotes and lists inline.
- Run `npm run fmt` before committing Markdown. Keep embedded language formatting off for examples and YAML frontmatter.

### Interactive articles (`apps/website/`)

- Allow standalone, self-closing component tags such as `<Counter initial={5} />` only in articles. Accept quoted strings, `{JSON}` and bare boolean attributes, without JSX expressions or imports.
- Define each Effect UI component and its props Schema in `src/components/`. Test with `HtmlScene` as in `Counter.test.ts` and add a lazy import to `src/content/articles/components.ts`.
- Keep `<cg-component>` placeholders empty at build time. Only articles with components should load `MountComponents.astro`. Decode props before mounting inside each placeholder in the browser.
- Keep the Markdown mapper in `tsconfig.check.json`. It checks frontmatter and tags against the schema and component map. It needs `tsc --runExternalCode`, which type-aware Oxlint cannot pass. Keep `tsconfig.json` free of the mapper.

### Styling

- Import `@cottongeeks/design` first for shared typography and layout. Keep artwork and `:root` palette overrides in each app, as in [TIL](apps/til/src/styles.css). Use plain CSS with `ch` for horizontal spacing, `lh` for vertical rhythm and `rlh` to align smaller labels to the body line height.
- Use `.page` for the 80-character column, `.site-bar` for navigation, `.masthead` for the title and `.entry` for dated content. Import `@cottongeeks/design/prose.css` for `.prose` bodies. The Markdown renderer supplies math styles and embed icons separately.

## Admin

- Keep the Effect server, Effect UI client, `/til` toolbar, draft files and session types in `apps/admin/`. Bundle separately from Astro. Validate `POST /api/til` before invoking [the private backend](services/backend/) via IAM. Keep file naming, image processing and GitHub publishing in the backend.
- The local server defaults to `http://localhost:3000/`. Override `HOST` or `PORT` as needed. Use `DEV_ADMIN_BYPASS=true npm run admin` to test locally without Google. Local saves preview the files with in-memory uploads and no AWS, GitHub or LinkPreview requests. Exclude the bypass and preview from production. Development generates a temporary key on restart if `ADMIN_SESSION_SECRET` is unset; production requires at least 32 characters.

### Shared Markdown editor

- Keep CodeMirror, paste rules, previews and scoped styles in [packages/markdown-editor](packages/markdown-editor/). Admin uses the `cottongeeks` export condition to build from source. Run `npm test -w packages/markdown-editor` and `npm run build -w apps/admin` when changing the editor.
- To use it outside this repo without publishing to a registry, run `npm pack -w packages/markdown-editor`. Copy the tarball into the consuming app's `vendor/` and install it there with `npm install ./vendor/cottongeeks-markdown-editor-<version>.tgz`. Bump the package version for each replacement. The tarball includes the provider matchers, ESM, types and CSS. Do not commit it here.
- Import `createEditor` from `@cottongeeks/markdown-editor` and load `@cottongeeks/markdown-editor/style.css`. Follow the [TIL adapter](apps/admin/src/editor/editor.ts) for the callbacks. Each app owns title lookup, image destinations, trusted preview URLs and saving. Keep staged files for undo, reset only when replacing the document and call `destroy()` on unmount. Review the [embed origins](apps/admin/src/editor/page.ts) before enabling previews in a private app.

### Google sign-in and sessions

- For the [web client](apps/admin/src/contract.ts), register `http://localhost`, `http://localhost:3000` and `https://admin.cottongeeks.com` as JavaScript origins in [Google Cloud](https://console.cloud.google.com/auth/clients). For other origins, register the exact `ADMIN_ORIGIN` without a trailing slash. Use HTTPS outside localhost. Include the [AdminEmail accounts](apps/admin/src/session-token.ts) in the consent screen audience.
- Verify the Google ID token from the button or One Tap at `POST /api/session`. Require a verified `AdminEmail` address. No redirect URI or client secret is needed. Check the signed HttpOnly cookie and allowlist on every protected browser request. Require the admin origin for writes.
- Accept `X-Admin-Token` instead of a cookie for protected GET requests only. Reject writes with that header even when a cookie is present. Use an origin-scoped proxy placeholder for `admin.cottongeeks.com`. Never issue an agent cookie. Generate a token as 32 random bytes encoded as lowercase hex. Store only the lowercase SHA-256 hex digest of that text (no newline) in the standard SSM `SecureString` `/cottongeeks/admin/agent-api-token-sha256`. Use `ADMIN_AGENT_TOKEN_SHA256` for local tests.
- Renew the 30-day session on the first authenticated read after a day. Use the last email only as a login hint. On sign-out, clear the cookie and hint, disable automatic selection and skip One Tap until reload.
- Keep responses `private, no-store`. Route all `admin.cottongeeks.com` paths directly to the IAM-protected Lambda Web Function without Astro rewrites. CloudFront must sign requests, disable caching and forward only the session cookie named in [server.ts](apps/admin/src/server.ts).

## Infrastructure and deployment

- Use AWS Systems Manager (SSM) Parameter Store for runtime secrets. Store each secret as a standard `SecureString` encrypted with `aws/ssm`. Do not use AWS Secrets Manager.
- Use the AWS CLI in `us-east-1`. First verify `aws sts get-caller-identity` against the account hosting `CottongeeksProduction`. If signed out, stop and ask the user to sign in separately. Prefer `aws logs start-query` for log searches, especially UUIDs.
- Keep Astro’s `build.format: 'file'` in sync with [CloudFront routing](infra/functions/viewer-request.js). Redirect the apex to `www`, strip trailing slashes except at `/`, drop query strings on redirects and map extensionless static paths to `.html`. Test in `infra/test/website.test.ts`.
- Upload `_astro/` first and exclude it from the page sync’s `--delete`. CloudFront caches pages for up to five minutes, so old hashed assets must remain available.

### Releases from main

- Use [CI](.github/workflows/ci.yml) on `main` after the first deployment. To retry, [run CI manually](https://github.com/cottongeeks/platform/actions/workflows/ci.yml) on `main`. The [publisher](.github/scripts/publish-site.sh) compares each tested build’s paths and bytes with the `_deploy/` marker in its site bucket. Remove that marker before any manual repair so CI won’t skip a needed sync.
- Keep [infrastructure deployments](.github/workflows/infrastructure.yml) serialized. Skip superseded commits and [recheck digests](infra/bin/deploy.sh) before deploying only changed stacks. Compare each static template independently. The admin digest covers both admin templates and both reproducible Lambda ZIPs.
- Roll back admin by redeploying the desired build as new ZIP versions. Never pin a version tagged `retired=true`. Only tag old versions after a successful release. S3 expires tagged versions after 30 days noncurrent, keeping the three newest noncurrent versions of each ZIP. The next successful admin release resumes interrupted tagging.
- Reuse `CottongeeksInfrastructure` via GitHub OIDC on `main` for every deployment. Keep runtime roles separate. Restrict comparison to describing the three site stacks and each publishing session to listing, writing and deleting in its own bucket via IAM session policies. Only the infrastructure job gets the full deployment policy.

### First deployment and CI permissions

- Deploy each new site once with CDK from an authorized orb using operator credentials while CI is idle. No bootstrap is needed. Run the CI checks, inspect synthesized templates, then publish and verify the first build before shipping its workflow.
- For `www`, run `npm run deploy:production -w infra` to create `CottongeeksProduction`. Export its `ProductionBucket` output as `BUCKET` and run `bash .github/scripts/publish-site.sh website`.
- For TIL, run `npm run deploy:til -w infra` to create `CottongeeksTil`. Export its `ProductionBucket` output as `BUCKET` and run `bash .github/scripts/publish-site.sh til`. Verify the homepage and a monthly archive over HTTPS.
- Before deploying admin, register the Google origin, provision `/cottongeeks/admin/session-secret` as a standard SSM `SecureString` with `aws/ssm`, and deploy `CottongeeksAdminSessionRead` via the operator stack. Rotation invalidates sessions as each process refreshes its 60-second cache.
- Provision `/cottongeeks/backend/github-private-key` (PEM) and `/cottongeeks/backend/linkpreview-api-key` separately. Only the private backend reads these keys.
- For publishing, install `cottongeeks-admin-bot` on `cottongeeks/platform` only, with read/write Contents. Grant the app an `Always allow` bypass on `require-ci` so one fast-forward commit to `main` triggers CI. Keep paths server-generated and never force the update. Set the public GitHub App and installation IDs in the backend Lambda environment in CDK.
- Run `npm run deploy:admin -w infra` from a Linux x64 orb for the native dependencies. This pins the admin and backend ZIP versions from `CottongeeksAdminCode` in `CottongeeksAdmin`. Use operator credentials for the first backend deployment to create the runtime roles and private one-day upload bucket. Verify sign-in at `/` and check `/api/session` and `/til`.
- CI cannot grant itself permissions. When adding or recreating a site or changing CI access, grant only necessary actions on affected resources in [infra/github-deployer.yml](infra/github-deployer.yml). Deploy it separately with operator credentials as `CottongeeksGitHubDeployer` with `CAPABILITY_NAMED_IAM` before shipping dependent changes.
- Read stack outputs with `aws cloudformation describe-stacks`. Pass `CottongeeksProduction`’s `DistributionId` and `ProductionBucket` unchanged, `CottongeeksTil`’s corresponding outputs as `TilDistributionId` and `TilBucket`, and `CottongeeksAdmin`’s `DistributionId` as `AdminDistributionId`. Set the GitHub Actions repository variable `PRODUCTION_ROLE_ARN` to the deployer stack’s `DeployerArn` output.

## Dependency updates

- For Astro upgrades, read the target release’s official blog post first. In `apps/website/`, run `npx @astrojs/upgrade`, then `npx npm-package-update -u`. Verify the shared lockfile and run the root checks.
- [Dependabot](.github/dependabot.yml) checks npm and GitHub Actions weekly. [Auto-merge](.github/workflows/dependabot-automerge.yml) waits for required checks on minor and patch updates. Review major and unclassified updates manually.
- Keep the `require-ci` ruleset, repository auto-merge and the `cottongeeks-deps` GitHub App enabled. Store `DEPS_APP_CLIENT_ID` and `DEPS_APP_PRIVATE_KEY` in Dependabot secrets so merges trigger CI on `main`.

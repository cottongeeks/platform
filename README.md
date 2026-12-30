# Cottongeeks platform

This repository publishes [www.cottongeeks.com](https://www.cottongeeks.com) and [beta.cottongeeks.com](https://beta.cottongeeks.com).

- `apps/website/` contains the static Astro site, including the Markdown in `src/content/articles/`. The admin stub runs locally only.
- `infra/` contains the CDK app for both sites. Both workspaces use TypeScript 7, each with its own dependency range and configuration.

## Local development

Use Node 24 and npm 11. Run `npm ci` at the root, then `npm run dev`. To preview static output, run `npm run build` followed by `npm run preview`. Install dependencies with `npm install -w apps/website <package>` or `npm install -w infra <package>` to update the shared lockfile.

## Publishing

Pull requests and pushes to `main` run `npm run fmt:check`, `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` and `npm run synth`. The `require-ci` ruleset requires the GitHub Actions `checks` job on `main`. Repository admins can bypass it.

Dependabot proposes npm and GitHub Actions updates weekly. Minor and patch updates auto-merge after CI passes. Major or unclassified updates need manual review. Keep auto-merge enabled and the `cottongeeks-deps` GitHub App installed with `DEPS_APP_CLIENT_ID` and `DEPS_APP_PRIVATE_KEY` in the repository's Dependabot secrets. The merge uses a repository-scoped App token so it triggers the deployment workflow.

After checks pass on `main`, GitHub Actions publishes both builds to separate private buckets. Each build uses its own origin for RSS and social links. Run **CI** manually on `main` to republish. Each OIDC role permits only listing its bucket and writing and deleting objects there. Hashed assets upload first and stay available for cached pages. CloudFront caches production pages for five minutes and beta pages for one minute by default. Only beta sends `X-Robots-Tag: noindex`.

## Infrastructure

Run `npm run synth` and review the generated templates in `infra/cdk.out/`. CI synthesizes both stacks without AWS credentials. Deploy infrastructure separately with the AWS CLI signed into the hosting account in `us-east-1`. Neither stack requires a CDK bootstrap.

| Stack                   | Deploy command                       | Actions variables for bucket and publisher ARN |
| ----------------------- | ------------------------------------ | ---------------------------------------------- |
| `CottongeeksBeta`       | `npm run deploy -w infra`            | `BETA_BUCKET`, `BETA_ROLE_ARN`                 |
| `CottongeeksProduction` | `npm run deploy:production -w infra` | `PRODUCTION_BUCKET`, `PRODUCTION_ROLE_ARN`     |

Both stacks use the existing Route 53 zone and GitHub OIDC provider. Each owns its certificate, distribution, origin bucket, DNS aliases and publisher role. The publisher trust policy uses GitHub's immutable owner and repository IDs. If a stack is recreated, refresh the Actions variables from its bucket and `PublisherArn` outputs.

CDK loads [the viewer request function](infra/functions/viewer-request.js) into each distribution. It redirects `cottongeeks.com` to `www` first, strips trailing slashes except at the root, and maps clean paths to Astro's `.html` files internally. The two redirects preserve the original site's behavior of dropping query strings. Deploy both stacks when changing the function.

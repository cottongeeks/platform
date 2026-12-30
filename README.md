# Cottongeeks platform

This repository publishes [beta.cottongeeks.com](https://beta.cottongeeks.com). The [original repository](https://github.com/cottongeeks/cottongeeks.com) still publishes production and owns the cutover separately.

- `apps/website/` contains the static Astro site, including the Markdown in `src/content/articles/`. The admin stub runs locally only.
- `infra/` contains the TypeScript CDK app for beta. The website uses TypeScript 7 and CDK uses 5.9. Each workspace runs its own compiler against its own configuration.

## Local development

Use Node 24 and npm 11. Run `npm ci` at the root, then `npm run dev`. To preview static output, run `npm run build` followed by `npm run preview`. Install dependencies with `npm install -w apps/website <package>` or `npm install -w infra <package>` to update the shared lockfile.

## Publishing

Pull requests and pushes to `main` run `npm run fmt:check`, `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` and `npm run synth`. The `require-ci` ruleset requires the GitHub Actions `checks` job on `main`. Repository admins can bypass it.

Dependabot proposes npm and GitHub Actions updates weekly. Minor and patch updates auto-merge after CI passes. Major or unclassified updates need manual review. Keep auto-merge enabled and the `cottongeeks-deps` GitHub App installed with `DEPS_APP_CLIENT_ID` and `DEPS_APP_PRIVATE_KEY` in the repository's Dependabot secrets. The merge uses a repository-scoped App token so it triggers the deployment workflow.

After checks pass on `main`, GitHub Actions publishes the checked build to the private beta bucket. Run **CI** manually on `main` to republish. A dedicated OIDC role permits only bucket listing and object writes and deletes. Hashed assets upload first and stay available for cached pages. CloudFront caches pages for a minute by default. Beta is public and sends `X-Robots-Tag: noindex`.

## Infrastructure

CI synthesizes the stack without AWS credentials. To apply an infrastructure change, review `infra/cdk.out/CottongeeksBeta.template.json` after `npm run synth`, then run `npm run deploy -w infra` with the AWS CLI signed into the hosting account. CDK emits a standalone template for CloudFormation in `us-east-1`; this asset-free stack needs no CDK bootstrap.

The stack imports the existing public Route 53 zone and GitHub OIDC provider. It creates the beta certificate, distribution, origin bucket, DNS aliases and publisher role. If the stack is recreated, copy its `BetaBucket` and `PublisherArn` outputs into the repository's Actions variables `BETA_BUCKET` and `BETA_ROLE_ARN` respectively. The publisher trust policy uses GitHub's immutable owner and repository IDs.

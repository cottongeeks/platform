# Cottongeeks platform

This repository serves [www.cottongeeks.com](https://www.cottongeeks.com).

- `apps/website/` contains the static Astro site, including the Markdown in `src/content/articles/`. The admin stub runs locally only.
- `infra/` contains the CDK app. Both workspaces use TypeScript 7, each with its own dependency range and configuration.

## Local development

Use Node 24 and npm 11. Run `npm ci` at the root, then `npm run dev`. To preview static output, run `npm run build` followed by `npm run preview`. Install dependencies with `npm install -w apps/website <package>` or `npm install -w infra <package>` to update the shared lockfile.

## Publishing

Pull requests and pushes to `main` run `npm run fmt:check`, `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` and `npm run synth`. The `require-ci` ruleset requires the GitHub Actions `checks` job on `main`. Repository admins can bypass it.

Dependabot proposes npm and GitHub Actions updates weekly. Minor and patch updates auto-merge after CI passes. Major or unclassified updates need manual review. Keep auto-merge enabled and the `cottongeeks-deps` GitHub App installed with `DEPS_APP_CLIENT_ID` and `DEPS_APP_PRIVATE_KEY` in the repository's Dependabot secrets. The merge uses a repository-scoped App token so it triggers the deployment workflow.

After checks pass on `main`, GitHub Actions publishes the site to a private S3 bucket. Run **CI** manually on `main` to republish. The OIDC role permits only listing that bucket and writing and deleting objects there. Hashed assets upload first and stay available for cached pages. CloudFront caches pages for five minutes by default.

## Infrastructure

Run `npm run synth` and review `infra/cdk.out/CottongeeksProduction.template.json`. CI synthesizes the stack without AWS credentials. Deploy infrastructure separately with `npm run deploy:production -w infra` using the AWS CLI signed into the hosting account in `us-east-1`. The stack does not require a CDK bootstrap.

The stack uses the existing Route 53 zone and GitHub OIDC provider. It owns the certificate, distribution, origin bucket, DNS aliases and publisher role. The publisher trust policy uses GitHub's immutable owner and repository IDs. If the stack is recreated, set the Actions variables `PRODUCTION_BUCKET` and `PRODUCTION_ROLE_ARN` from the `ProductionBucket` and `PublisherArn` outputs.

CDK loads [the viewer request function](infra/functions/viewer-request.js) into CloudFront. It redirects `cottongeeks.com` to `www` first, strips trailing slashes except at the root, and maps clean paths to Astro's `.html` files internally. The two redirects preserve the original site's behavior of dropping query strings. Deploy the stack when changing the function.

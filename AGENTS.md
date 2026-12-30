# Cottongeeks platform

## Work from the repository root

- Use Node.js 24 and npm 11. Run `npm ci` once. Install dependencies in the owning workspace with `npm install -w apps/website <package>` or `npm install -w infra <package>`. Keep one root lockfile and independent TypeScript versions.
- Try Jujutsu (`jj`) first. In a worktree, check `.jj/repo` for the colocated Git repository. Fall back to Git only when there is no Jujutsu checkout.
- After code changes, run `npm run fmt`, `npm run lint` and `npm run build`. Run `npm run typecheck` and `npm test` for all workspaces. For infrastructure changes, run `npm run synth` and inspect the generated templates. See [CI commands](README.md#publish-the-website).
- Add terse comments explaining the purpose of data structures and the behavior of intricate logic.
- Keep workflow YAML declarative. Put nontrivial shell logic in `.github/scripts/` and call it from a step.

## Website

The static site and its content belong in `apps/website/`. Paths in this section are relative to that workspace.

### Articles and Markdown

- Follow [the article format](README.md#write-an-article). Keep `ArticleFrontmatter`, YAML settings, URLs and date formatting in `@cottongeeks/content` so Astro and the admin agree. Preserve the duplicate-slug check in `src/content.config.ts`: Astro can silently replace entries on a cold build.
- Register Sätteri plugins in `src/markdown/processor.ts`. Add embed types with `defineEmbed` in `src/markdown/embeds/`. Match only standalone URL paragraphs. Keep inline links, list items and labeled links intact. Render embed HTML without fetching it at build time.
- Article component tags must stand alone and self-close. Accept quoted strings, `{JSON}` and bare boolean attributes, without JSX expressions or imports.
- Define each Effect UI component and its props Schema in `src/components/`. Test with `HtmlScene` as in `Counter.test.ts` and add a lazy import to `src/content/articles/components.ts`.
- Keep `<cg-component>` placeholders empty at build time. Only articles with components should load `MountComponents.astro`. Decode props before mounting inside each placeholder in the browser.
- Keep the Markdown mapper in `tsconfig.check.json`. It checks frontmatter and tags against the schema and component map. It needs `tsc --runExternalCode`, which type-aware Oxlint cannot pass. Keep `tsconfig.json` free of the mapper.

### Styling

- Keep shared typography and layout in `@cottongeeks/design` and site-specific artwork and palette overrides in each app. Use plain CSS with `ch` for horizontal spacing and `lh` for vertical rhythm.

### Astro upgrades

- Read the target release's official blog post first. In the website workspace, run `npx @astrojs/upgrade`, then `npx npm-package-update -u`. Verify the shared lockfile and run the root checks above.

## Admin

- Keep the Effect server, Effect UI client and session types in `apps/admin/`. Bundle separately from Astro and exclude the development bypass from production. See [local admin setup](README.md#run-the-local-admin).
- Check `AdminEmail` on Google sign-in and on every session read. Keep admin responses `private, no-store` and CloudFront's cookie allowlist in sync with `server.ts`. Route all `admin.cottongeeks.com` paths directly to the Web Function without Astro rewrites.

## Infrastructure and deployment

- Keep Astro's `build.format: 'file'` in sync with `infra/functions/viewer-request.js`. Preserve the apex redirect, slash handling and extensionless paths. Test routing in `infra/test/website.test.ts`.
- Upload `_astro/` first and exclude it from the page sync's `--delete`. Cached HTML can still reference older hashed files.
- Reuse `CottongeeksInfrastructure` for every CI deployment in this repository. Do not create additional deployment roles. Keep runtime roles separate.
- Restrict each publishing job to its own S3 bucket with an IAM session policy.
- [Deploy each new site once](README.md#first-deployment) with CDK from an authorized orb using operator credentials. Publish the first build before shipping its workflow.
- When infrastructure changes require new CI permissions, grant only the necessary actions on the affected resources in [infra/github-deployer.yml](infra/github-deployer.yml). Use operator credentials from the orb to update the `CottongeeksGitHubDeployer` stack separately before shipping dependent changes. CI cannot grant itself access.
- Use CI on `main` for subsequent releases. Compare each site's actual build with its last successful deployment, including shared inputs. Keep the admin ZIP reproducible for the [infrastructure comparison](README.md#infrastructure).
- Use the AWS CLI for resource and log checks. Verify the account with `aws sts get-caller-identity` first. If signed out, stop and ask the user to sign in separately. Prefer `aws logs start-query` for log searches, especially UUIDs.

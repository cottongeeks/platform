import { Option } from 'effect'
import { defineEmbed } from '../embeds.ts'

// GitHub's social card is for a repository, not for individual files or issues.
export const github = defineEmbed<string>({
  name: 'GitHub repository',
  match: url => {
    const repo = /^\/([\w-]+\/[\w.-]+)\/?$/.exec(url.pathname)?.[1]
    return url.hostname === 'github.com' && repo ? Option.some(repo) : Option.none()
  },
  render: repo =>
    `<a class="repo" href="https://github.com/${repo}" aria-label="${repo} on GitHub"><img loading="lazy" src="https://opengraph.githubassets.com/1/${repo}" alt=""></a>`,
})

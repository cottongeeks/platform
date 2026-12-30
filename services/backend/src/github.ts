import type { Octokit } from '@octokit/rest'
import { InvalidNote } from './contract.ts'
import type { prepareTil } from './til.ts'

const repo = { owner: 'cottongeeks', repo: 'platform' }
const author = { name: 'cottongeeks-admin-bot', email: 'noreply@cottongeeks.com' }

export async function publish(github: Octokit, note: Awaited<ReturnType<typeof prepareTil>>) {
  const { git, pulls } = github.rest
  const { data: base } = await github.rest.repos.getCommit({ ...repo, ref: 'main' })
  const { data: current } = await git.getTree({
    ...repo,
    tree_sha: base.commit.tree.sha,
    recursive: '1',
  })
  if (current.truncated) throw new Error('Could not check all TIL paths')
  if (current.tree.some(entry => entry.path && note.files.has(entry.path))) {
    throw new InvalidNote(
      'This minute already has a TIL. Wait until the next minute to publish another.',
    )
  }

  // Build the whole snapshot before exposing a branch. Never update a ref:
  // concurrent submissions for one UTC minute cannot overwrite each other.
  const tree = []
  for (const [path, file] of note.files) {
    const { data: blob } = await git.createBlob({
      ...repo,
      content: file.toString('base64'),
      encoding: 'base64',
    })
    tree.push({ path, mode: '100644' as const, type: 'blob' as const, sha: blob.sha })
  }
  const { data: snapshot } = await git.createTree({
    ...repo,
    base_tree: base.commit.tree.sha,
    tree,
  })
  const { data: commit } = await git.createCommit({
    ...repo,
    message: note.message,
    tree: snapshot.sha,
    parents: [base.sha],
    author,
  })
  const head = `til/${note.minute}`
  await git.createRef({ ...repo, ref: `refs/heads/${head}`, sha: commit.sha })
  const { data: pr } = await pulls.create({ ...repo, base: 'main', head, title: note.message })
  // Respect require-ci. The App's rebase preserves the author and triggers main CI.
  try {
    await github.graphql(
      `mutation($id: ID!, $sha: GitObjectID!) {
      enablePullRequestAutoMerge(input: {pullRequestId: $id, expectedHeadOid: $sha, mergeMethod: REBASE}) {
        pullRequest { number }
      }
    }`,
      { id: pr.node_id, sha: commit.sha },
    )
    return { pull: pr.number, autoMerge: true }
  } catch {
    // The PR exists. Give the admin its link instead of prompting a duplicate submission.
    return { pull: pr.number, autoMerge: false }
  }
}

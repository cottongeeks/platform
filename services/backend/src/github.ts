import type { Octokit } from '@octokit/rest'
import { InvalidNote } from './contract.ts'
import type { prepareTil } from './til.ts'

const repo = { owner: 'cottongeeks', repo: 'platform' }
const author = { name: 'cottongeeks-admin-bot', email: 'noreply@cottongeeks.com' }

export async function publish(github: Octokit, note: Awaited<ReturnType<typeof prepareTil>>) {
  const { git } = github.rest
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

  // The note and every referenced image become visible in one commit.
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
  // If main advanced since the path check, GitHub rejects this fast-forward.
  await git.updateRef({ ...repo, ref: 'heads/main', sha: commit.sha, force: false })
  return { commit: commit.sha }
}

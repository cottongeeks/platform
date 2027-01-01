import { createEditor } from '@cottongeeks/markdown-editor'
import { request, submit } from './images'

const parent = document.querySelector('main')!
const pick = document.querySelector<HTMLButtonElement>('#attach')!
const save = document.querySelector<HTMLButtonElement>('#save')!
const label = save.querySelector('span')!
const status = document.querySelector<HTMLParagraphElement>('[role=status]')!

// Keep draft files available for undo. The backend chooses the published paths.
const files = new Map<string, File>()
const editor = createEditor(parent, {
  label: 'TIL Markdown',
  placeholder: 'What did you learn?',
  stageImage(file) {
    const id = crypto.randomUUID()
    files.set(id, file)
    return `attachment:${id}`
  },
  resolveImage(destination) {
    if (destination.startsWith('attachment:'))
      return files.get(destination.slice('attachment:'.length)) ?? null
  },
  async linkTitle(url) {
    const result = await request({ action: 'linkTitle', url })
    return 'title' in result ? result.title : ''
  },
  onChange(markdown, loadingTitles) {
    status.replaceChildren()
    status.removeAttribute('title')
    status.className = ''
    save.className = ''
    label.textContent = 'Save'
    save.disabled = parent.inert || !markdown.trim() || loadingTitles
  },
})
pick.onclick = editor.attach
save.onclick = () => {
  if (save.disabled) return
  parent.inert = true
  pick.disabled = save.disabled = true
  label.textContent = 'Saving…'
  status.className = ''
  status.replaceChildren()
  void submit(editor.markdown, files)
    .then(result => {
      if ('preview' in result) {
        status.textContent = 'Local preview only. Nothing published.'
        status.title = result.preview
        label.textContent = 'Save'
      } else if ('commit' in result) {
        files.clear()
        editor.reset()
        save.className = 'saved'
        label.textContent = 'Saved'
        const link = document.createElement('a')
        link.href = `https://github.com/cottongeeks/platform/commit/${result.commit}`
        link.textContent = `Commit ${result.commit.slice(0, 7)}`
        status.append(link, ' will publish after checks pass.')
      }
    })
    .catch((error: unknown) => {
      label.textContent = 'Save'
      status.className = 'error'
      status.textContent = error instanceof Error ? error.message : 'Could not submit this TIL.'
    })
    .finally(() => {
      parent.inert = false
      pick.disabled = false
      save.disabled = !editor.markdown.trim()
    })
}

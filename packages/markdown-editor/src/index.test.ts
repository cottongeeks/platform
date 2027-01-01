// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { createEditor, type EditorOptions } from './index'

const editors: ReturnType<typeof createEditor>[] = []

function mount(options: Partial<EditorOptions>) {
  const parent = document.body.appendChild(document.createElement('div'))
  const editor = createEditor(parent, {
    label: 'Daily note',
    onChange: vi.fn(),
    linkTitle: () => Promise.resolve(''),
    stageImage: file => `./attachments/${file.name}`,
    resolveImage: () => undefined,
    ...options,
  })
  editors.push(editor)
  const content = parent.querySelector('[role=textbox]')!
  function paste(value: string | File) {
    const clipboardData = {
      getData: (type: string) => (type === 'text/plain' && typeof value === 'string' ? value : ''),
      items:
        typeof value === 'string'
          ? []
          : [{ kind: 'file', type: value.type, getAsFile: () => value }],
    }
    content.dispatchEvent(
      Object.assign(new Event('paste', { bubbles: true, cancelable: true }), { clipboardData }),
    )
  }
  return { editor, parent, paste }
}

afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy()
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

it('keeps title lookups with their editor and discards late results when switching notes', async () => {
  const pending = Promise.withResolvers<string>()
  const onChange = vi.fn()
  const first = mount({ linkTitle: () => pending.promise, onChange })
  const second = mount({ linkTitle: () => Promise.resolve('A  title') })
  const url = 'https://example.org/page'
  first.paste(url)
  second.paste(url)
  expect(onChange).toHaveBeenNthCalledWith(1, `[](${url})`, true)
  first.editor.reset(`[](${url})`)
  pending.resolve('Old title')
  await pending.promise
  expect(first.editor.markdown).toBe(`[](${url})`)
  expect(onChange).toHaveBeenLastCalledWith(first.editor.markdown, false)
  expect(second.editor.markdown).toBe(`[A title](${url})`)
})

it.each(['throw', 'reject'])(
  'falls back to the URL and clears pending titles on %s',
  async failure => {
    const settled = Promise.withResolvers<string>()
    const { editor, paste } = mount({
      onChange(markdown, loading) {
        if (!loading) settled.resolve(markdown)
      },
      linkTitle() {
        const error = new Error('Lookup unavailable')
        if (failure === 'throw') throw error
        return Promise.reject(error)
      },
    })
    const url = 'https://example.org/article'
    paste(url)
    expect(await settled.promise).toBe(`[${url}](${url})`)
    expect(editor.markdown).toBe(`[${url}](${url})`)
  },
)

it('accepts files only from the current draft’s picker', () => {
  const { editor, parent } = mount({ markdown: 'First' })
  function openPicker() {
    editor.attach()
    const input = parent.querySelector('input[type=file]')!
    Object.defineProperty(input, 'files', {
      value: [new File(['image'], 'photo.png', { type: 'image/png' })],
    })
    return () => input.dispatchEvent(new Event('change'))
  }
  const finishOldPicker = openPicker()
  editor.reset('Second note')
  finishOldPicker()
  expect(editor.markdown).toBe('Second note')
  const finishCurrentPicker = openPicker()
  finishCurrentPicker()
  expect(editor.markdown).toBe('Second note\n\n![](./attachments/photo.png)\n\n')
})

it('writes host destinations and keeps private preview URLs out of the note', () => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = vi.fn()
      disconnect = vi.fn()
    },
  )
  const markdown = 'Today\n\n![old](./attachments/old.png)'
  const { editor, paste, parent } = mount({
    markdown,
    resolveImage: path => path.replace('./attachments/', '/private/'),
  })
  expect(editor.markdown).toBe(markdown)
  paste(new File(['image'], 'new photo.png', { type: 'image/png' }))
  expect(editor.markdown).toBe(`![](<./attachments/new photo.png>)\n\n${markdown}`)
  expect(Array.from(parent.querySelectorAll('img'), img => img.getAttribute('src'))).toEqual([
    '/private/new photo.png',
    '/private/old.png',
  ])
  parent.querySelector('img')!.dispatchEvent(new Event('error'))
  expect(parent.textContent).toContain('Could not preview image')
  expect(parent.querySelector('img')?.getAttribute('src')).toBe('/private/old.png')
  expect(editor.markdown).toBe(`![](<./attachments/new photo.png>)\n\n${markdown}`)
})

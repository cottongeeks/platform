import { Facet } from '@codemirror/state'
import {
  BackendResponse,
  imageRefs,
  maxImageBytes,
  type BackendRequest,
} from '@cottongeeks/backend/contract'
import { Schema } from 'effect'
import { tilUrl } from '../contract.ts'

// Scope files to one editor, including undo history, until publication or sign-out.
export const images = Facet.define<Map<string, File>, Map<string, File>>({
  combine: values => values[0],
})

export async function request(body: BackendRequest) {
  const response = await fetch(tilUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (response.status === 401)
    throw new Error('Session expired. Copy your note before signing in again.')
  if (response.status === 400) throw new Error('Check the note length and attachment sizes.')
  if (!response.ok && response.status !== 422)
    throw new Error('Could not confirm publication. Check GitHub before retrying.')
  const result = Schema.decodeUnknownSync(BackendResponse)(await response.json())
  if ('error' in result) throw new Error(result.error)
  return result
}

export async function submit(markdown: string, files: Map<string, File>) {
  const ids = new Set(imageRefs(markdown).map(ref => ref.id))
  let bytes = 0
  for (const id of ids) {
    const file = files.get(id)
    if (!file) throw new Error('Missing image. Attach it again.')
    bytes += file.size
    if (bytes > maxImageBytes) throw new Error('Attach at most 100 MiB per TIL.')
    const result = await request({ action: 'uploadImage', id, size: file.size })
    if (!('upload' in result) || !(await fetch(result.upload, { method: 'PUT', body: file })).ok) {
      throw new Error('Image upload failed. Try again.')
    }
  }
  return request({ action: 'createTil', markdown })
}

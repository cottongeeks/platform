import { InvalidNote, type BackendRequest, type BackendResponse } from './contract.ts'
import { prepareTil } from './til.ts'

// Local substitute for S3 and GitHub. No disk writes or cloud credentials.
const uploads = new Map<string, Buffer>()
export function stage(id: string, bytes: Buffer) {
  uploads.set(id, bytes)
  setTimeout(() => uploads.delete(id), 300_000).unref()
}

export async function preview(request: BackendRequest): Promise<BackendResponse> {
  if (request.action === 'uploadImage') return { upload: `/api/preview/${request.id}` }
  if (request.action === 'linkTitle') return { title: '' }
  try {
    const note = await prepareTil(request.markdown, new Date(), id => {
      const file = uploads.get(id)
      if (!file) throw new InvalidNote('Missing image. Attach it again.')
      return Promise.resolve(file)
    })
    return {
      preview: [...note.files].map(([path, bytes]) => `${path} (${bytes.length} bytes)`).join('\n'),
    }
  } catch (error) {
    if (error instanceof InvalidNote) return { error: error.message }
    throw error
  }
}

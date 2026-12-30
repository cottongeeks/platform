import { GFM, parser } from '@lezer/markdown'
import { Schema } from 'effect'

// The browser supplies a draft, never a repository, branch, path or timestamp.
export const ImageId = Schema.String.check(Schema.isUUID(4))
export const maxImageBytes = 100 * 1024 * 1024
export const BackendRequest = Schema.Union([
  Schema.Struct({
    action: Schema.Literal('uploadImage'),
    id: ImageId,
    size: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: maxImageBytes })),
  }),
  Schema.Struct({
    action: Schema.Literal('linkTitle'),
    url: Schema.String.check(Schema.isMaxLength(4096)),
  }),
  Schema.Struct({
    action: Schema.Literal('createTil'),
    markdown: Schema.NonEmptyString.check(Schema.isMaxLength(100_000)),
  }),
])
export type BackendRequest = typeof BackendRequest.Type

export const BackendResponse = Schema.Union([
  Schema.Struct({ upload: Schema.NonEmptyString }),
  Schema.Struct({ title: Schema.String }),
  Schema.Struct({ pull: Schema.Int, autoMerge: Schema.Boolean }),
  Schema.Struct({ preview: Schema.String }),
  Schema.Struct({ error: Schema.String }),
])
export type BackendResponse = typeof BackendResponse.Type

export class InvalidNote extends Error {}

// Stage and rewrite only actual image destinations, not code samples, deleted
// images or text that happens to contain the ID of a local file.
const markdownParser = parser.configure(GFM)
export function imageRefs(markdown: string) {
  const refs: { from: number; to: number; id: string }[] = []
  markdownParser.parse(markdown).iterate({
    enter(node) {
      if (node.name !== 'Image') return
      const url = node.node.getChild('URL')
      if (!url) return
      const src = markdown.slice(url.from, url.to).replace(/^<(.*)>$/, '$1')
      if (/^https?:\/\//i.test(src)) return
      const id = src.slice('attachment:'.length)
      if (!src.startsWith('attachment:') || !Schema.is(ImageId)(id))
        throw new InvalidNote('Attach the image again or use an HTTPS image URL.')
      refs.push({ from: url.from, to: url.to, id })
    },
  })
  return refs
}

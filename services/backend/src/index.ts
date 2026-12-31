import { createPrivateKey } from 'node:crypto'
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { createAppAuth } from '@octokit/auth-app'
import { Octokit } from '@octokit/rest'
import { Effect, Schema } from 'effect'
import { BackendRequest, InvalidNote, type BackendResponse } from './contract.ts'
import { publish } from './github.ts'
import { cachedKey } from './parameter.ts'
import { prepareTil } from './til.ts'

const s3 = new S3Client({ requestChecksumCalculation: 'WHEN_REQUIRED' })
const githubKey = cachedKey('GITHUB_PRIVATE_KEY_PARAMETER', key => {
  try {
    return createPrivateKey(key).asymmetricKeyType === 'rsa' ? key : undefined
  } catch {
    return undefined
  }
})
const previewKey = cachedKey('LINKPREVIEW_API_KEY_PARAMETER', key =>
  /^[!-~]{32}$/.test(key) ? key : undefined,
)
const object = (id: string) => ({ Bucket: process.env.UPLOAD_BUCKET, Key: `til/${id}` })

export async function handler(event: unknown): Promise<BackendResponse> {
  if (!Schema.is(BackendRequest)(event)) return { error: 'Invalid request.' }
  try {
    if (event.action === 'uploadImage') {
      const put = new PutObjectCommand({ ...object(event.id), ContentLength: event.size })
      return {
        upload: await getSignedUrl(s3, put, {
          expiresIn: 300,
          signableHeaders: new Set(['content-length']),
        }),
      }
    }
    const now = new Date()
    if (event.action === 'linkTitle') {
      const url = URL.parse(event.url)
      if (!url || !['http:', 'https:'].includes(url.protocol)) return { title: '' }
      const linkPreviewKey = await Effect.runPromise(previewKey)
      if (!linkPreviewKey) return { error: 'Link previews are not configured.' }
      const response = await fetch(
        `https://api.linkpreview.net/?q=${encodeURIComponent(url.href)}`,
        {
          headers: { 'X-Linkpreview-Api-Key': linkPreviewKey },
          signal: AbortSignal.timeout(5000),
        },
      )
      if (!response.ok) {
        console.error('LinkPreview HTTP status', response.status)
        return { error: 'Link preview unavailable.' }
      }
      return Schema.decodeUnknownSync(Schema.Struct({ title: Schema.String }))(
        await response.json(),
      )
    }
    const { GITHUB_APP_ID: appId, GITHUB_INSTALLATION_ID: installationId } = process.env
    if (
      !appId ||
      !installationId ||
      !/^[1-9]\d*$/.test(appId) ||
      !/^[1-9]\d*$/.test(installationId)
    ) {
      console.error('Missing or invalid GitHub App IDs')
      return { error: 'TIL publishing is not configured.' }
    }
    const privateKey = await Effect.runPromise(githubKey)
    if (!privateKey) return { error: 'TIL publishing is not configured.' }
    const auth = { appId, installationId, privateKey }
    const note = await prepareTil(event.markdown, now, async id => {
      const { Body } = await s3.send(new GetObjectCommand(object(id)))
      if (!Body) throw new InvalidNote('Missing image. Attach it again.')
      return Buffer.from(await Body.transformToByteArray())
    })
    return await publish(new Octokit({ authStrategy: createAppAuth, auth }), note)
  } catch (error) {
    if (error instanceof InvalidNote) return { error: error.message }
    // SDK errors can include the request body or credentials.
    console.error(event.action, error instanceof Error ? error.name : 'Unknown error')
    if (event.action === 'linkTitle') return { error: 'Link preview unavailable.' }
    return { error: 'Request failed. Check GitHub for an existing TIL before retrying.' }
  }
}

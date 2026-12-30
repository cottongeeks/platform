import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { GetSecretValueCommand, SecretsManagerClient } from '@aws-sdk/client-secrets-manager'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { createAppAuth } from '@octokit/auth-app'
import { Octokit } from '@octokit/rest'
import { Schema } from 'effect'
import { BackendRequest, InvalidNote, type BackendResponse } from './contract.ts'
import { publish } from './github.ts'
import { prepareTil } from './til.ts'

const s3 = new S3Client({ requestChecksumCalculation: 'WHEN_REQUIRED' })
const secrets = new SecretsManagerClient()
const Credentials = Schema.Struct({
  appId: Schema.NonEmptyString,
  installationId: Schema.NonEmptyString,
  privateKey: Schema.NonEmptyString,
  linkPreviewKey: Schema.optionalKey(Schema.String),
})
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
    const { SecretString } = await secrets.send(
      new GetSecretValueCommand({ SecretId: process.env.BACKEND_SECRET }),
    )
    const { linkPreviewKey, ...auth } = Schema.decodeUnknownSync(
      Schema.fromJsonString(Credentials),
    )(SecretString)
    if (event.action === 'linkTitle') {
      const url = URL.parse(event.url)
      if (!linkPreviewKey || !url || !['http:', 'https:'].includes(url.protocol))
        return { title: '' }
      const response = await fetch(
        `https://api.linkpreview.net/?q=${encodeURIComponent(url.href)}`,
        {
          headers: { 'X-Linkpreview-Api-Key': linkPreviewKey },
          signal: AbortSignal.timeout(5000),
        },
      )
      return response.ok
        ? Schema.decodeUnknownSync(Schema.Struct({ title: Schema.String }))(await response.json())
        : { title: '' }
    }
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
    return { error: 'Request failed. Check GitHub for an existing TIL before retrying.' }
  }
}

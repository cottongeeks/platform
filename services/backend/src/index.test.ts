import {
  type GetParameterCommand,
  type GetParameterCommandOutput,
  SSMClient,
} from '@aws-sdk/client-ssm'
import { afterEach, expect, it, vi } from 'vitest'
import { handler } from './index.ts'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

it('distinguishes missing preview credentials from a page without a title', async () => {
  vi.stubEnv('LINKPREVIEW_API_KEY_PARAMETER', '/test/preview')
  const client: { send(command: GetParameterCommand): Promise<GetParameterCommandOutput> } =
    SSMClient.prototype
  const read = vi.spyOn(client, 'send')
  vi.stubGlobal('fetch', () => Promise.resolve(Response.json({ title: '' })))
  const event = { action: 'linkTitle', url: 'https://example.com/' }
  for (const Parameter of [
    undefined,
    { Type: 'String', Value: 'x'.repeat(32) },
    { Type: 'SecureString', Value: '' },
    { Type: 'SecureString', Value: ' '.repeat(32) },
    { Type: 'SecureString', Value: 'invalid-key' },
  ] as const) {
    read.mockResolvedValueOnce({ $metadata: {}, Parameter })
    expect(await handler(event)).toHaveProperty('error')
  }
  read.mockResolvedValueOnce({
    $metadata: {},
    Parameter: { Type: 'SecureString', Value: 'x'.repeat(32) },
  })
  expect(await handler(event)).toEqual({ title: '' })
})

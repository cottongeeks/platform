import {
  type GetParameterCommand,
  type GetParameterCommandOutput,
  SSMClient,
} from '@aws-sdk/client-ssm'
import { Effect, Option } from 'effect'
import { expect, it, vi } from 'vitest'
import { signSessionToken, verifySessionToken } from './session-token'

const key = new TextEncoder().encode('a-session-secret-that-is-long-enough')
const session = { email: 'deepak.jois@gmail.com', name: null, picture: null }
const token = await signSessionToken(key, session)
const [header, payload, signature] = token.split('.')
const json = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')

it('accepts only intact session tokens signed with the server key', async () => {
  expect(await verifySessionToken(key, token)).toEqual(Option.some({ session, renew: false }))
  expect(await verifySessionToken(new Uint8Array(32), token)).toEqual(Option.none())
  const changed = json({ sub: 'debugjois@cottongeeks.com', iat: 1, exp: 4_000_000_000 })
  for (const invalid of [
    `${header}.${changed}.${signature}`,
    `${json({ alg: 'none' })}.${payload}.`,
    `${token}.x`,
  ]) {
    expect(await verifySessionToken(key, invalid)).toEqual(Option.none())
  }
})

it('refreshes the production key after 60 seconds and retries failed refreshes immediately', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.stubEnv('DEV', false)
  vi.stubEnv('ADMIN_SESSION_SECRET_PARAMETER', '/test/key')
  vi.stubEnv('ADMIN_AGENT_TOKEN_SHA256_PARAMETER', '/test/digest')
  vi.resetModules()
  // Select the promise overload rather than the SDK's callback overload.
  const client: { send(command: GetParameterCommand): Promise<GetParameterCommandOutput> } =
    SSMClient.prototype
  const parameter = (Value: string): GetParameterCommandOutput => ({
    $metadata: {},
    Parameter: { Type: 'SecureString', Value },
  })
  const send = vi
    .spyOn(client, 'send')
    .mockResolvedValueOnce(parameter('a'.repeat(32)))
    .mockRejectedValueOnce(new Error('unavailable'))
    .mockResolvedValueOnce(parameter('too short'))
    .mockResolvedValue(parameter('b'.repeat(32)))
  try {
    const { sessionKey, agentTokenDigest } = await import('./session-token')
    const read = async () => new TextDecoder().decode(await Effect.runPromise(sessionKey))
    expect(await read()).toBe('a'.repeat(32))
    vi.advanceTimersByTime(59_999)
    expect(await read()).toBe('a'.repeat(32))
    vi.advanceTimersByTime(1)
    expect(await Effect.runPromise(sessionKey)).toBeUndefined()
    expect(await Effect.runPromise(sessionKey)).toBeUndefined()
    expect(await read()).toBe('b'.repeat(32))
    send
      .mockResolvedValueOnce(parameter('z'.repeat(64)))
      .mockResolvedValueOnce(parameter('c'.repeat(64)))
    expect(await Effect.runPromise(agentTokenDigest)).toBeUndefined()
    expect(new TextDecoder().decode(await Effect.runPromise(agentTokenDigest))).toBe('c'.repeat(64))
  } finally {
    send.mockRestore()
    vi.useRealTimers()
    vi.unstubAllEnvs()
    vi.resetModules()
  }
})

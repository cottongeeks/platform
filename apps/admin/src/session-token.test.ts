import { Option } from 'effect'
import { expect, it } from 'vitest'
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

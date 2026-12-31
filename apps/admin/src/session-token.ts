import { randomBytes } from 'node:crypto'
import { cachedKey } from '@cottongeeks/backend/parameter'
import { Config, Effect, Option, Redacted, Schema } from 'effect'
import { createRemoteJWKSet, jwtVerify, SignJWT, type JWTPayload } from 'jose'
import { clientId, type Session } from './contract.ts'

// Only these verified Google identities can start or renew a session.
const AdminEmail = Schema.Literals(['deepak.jois@gmail.com', 'debugjois@cottongeeks.com'])
const googleKeys = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'))
const profile = (email: string, claims: JWTPayload): Session => ({
  email,
  name: typeof claims.name === 'string' ? claims.name : null,
  picture: typeof claims.picture === 'string' ? claims.picture : null,
})

export const verifyGoogle = (credential: string) =>
  Effect.tryPromise(() =>
    jwtVerify(credential, googleKeys, {
      algorithms: ['RS256'],
      issuer: ['https://accounts.google.com', 'accounts.google.com'],
      audience: clientId,
      requiredClaims: ['sub', 'exp'],
    }),
  ).pipe(
    Effect.map(({ payload }) =>
      payload.email_verified === true && Schema.is(AdminEmail)(payload.email)
        ? profile(payload.email, payload)
        : null,
    ),
    Effect.catch(() => Effect.succeed(null)),
  )

// Roll the 30-day cookie on the first authenticated read after a day.
const day = 86400
export const sessionLifetime = 30 * day
const developmentKey = import.meta.env.DEV ? randomBytes(32) : undefined
const encodeSessionKey = (secret: string) =>
  secret.length >= 32 ? new TextEncoder().encode(secret) : undefined
const encodeDigest = (secret: string) =>
  /^[a-f0-9]{64}$/.test(secret) ? new TextEncoder().encode(secret) : undefined

const localKey = (setting: string, encodeKey: typeof encodeSessionKey, fallback?: Uint8Array) =>
  Effect.gen(function* () {
    const secret = Redacted.value(
      yield* Config.Redacted(setting).pipe(Config.withDefault(Redacted.make(''))),
    ).trim()
    return secret ? encodeKey(secret) : fallback
  })
export const sessionKey = import.meta.env.DEV
  ? localKey('ADMIN_SESSION_SECRET', encodeSessionKey, developmentKey)
  : cachedKey('ADMIN_SESSION_SECRET_PARAMETER', encodeSessionKey)
export const agentTokenDigest = import.meta.env.DEV
  ? localKey('ADMIN_AGENT_TOKEN_SHA256', encodeDigest)
  : cachedKey('ADMIN_AGENT_TOKEN_SHA256_PARAMETER', encodeDigest)

export const signSessionToken = (key: Uint8Array, { email, name, picture }: Session) =>
  new SignJWT({ name, picture })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(email)
    .setIssuedAt()
    .setExpirationTime(`${sessionLifetime}s`)
    .sign(key)

export const verifySessionToken = async (key: Uint8Array, token: string) => {
  const result = await jwtVerify(token, key, {
    algorithms: ['HS256'],
    requiredClaims: ['sub', 'exp', 'iat'],
  }).catch(() => null)
  const claims = result?.payload
  if (!claims || !Schema.is(AdminEmail)(claims.sub)) return Option.none()
  return Option.some({
    session: profile(claims.sub, claims),
    renew: Date.now() / 1000 - (claims.iat ?? 0) > day,
  })
}

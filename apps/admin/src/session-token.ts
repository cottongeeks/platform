import { randomBytes } from 'node:crypto'
import { GetParameterCommand, SSMClient } from '@aws-sdk/client-ssm'
import { Config, Effect, Exit, Option, Redacted, Schema } from 'effect'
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
const encodeKey = (secret: string) =>
  secret.length >= 32 ? new TextEncoder().encode(secret) : undefined

// Share successful reads across requests in this process. Retry failures on the next request.
const ssm = new SSMClient({})
const cachedKey = (setting: string) => {
  const readKey = Effect.gen(function* () {
    const name = yield* Config.String(setting)
    const result = yield* Effect.tryPromise(signal =>
      ssm.send(new GetParameterCommand({ Name: name, WithDecryption: true }), {
        abortSignal: signal,
      }),
    )
    const key = encodeKey(result.Parameter?.Value?.trim() ?? '')
    if (!key || result.Parameter?.Type !== 'SecureString')
      return yield* Effect.fail('Invalid admin credential')
    return key
  })
  return Effect.runSync(
    Effect.cachedWithTTL(readKey, exit => (Exit.isSuccess(exit) ? '60 seconds' : 0)),
  ).pipe(Effect.catch(() => Effect.logError(`${setting} unavailable`).pipe(Effect.as(undefined))))
}

const localKey = (setting: string, fallback?: Uint8Array) =>
  Effect.gen(function* () {
    const secret = Redacted.value(
      yield* Config.Redacted(setting).pipe(Config.withDefault(Redacted.make(''))),
    ).trim()
    return secret ? encodeKey(secret) : fallback
  })
export const sessionKey = import.meta.env.DEV
  ? localKey('ADMIN_SESSION_SECRET', developmentKey)
  : cachedKey('ADMIN_SESSION_SECRET_PARAMETER')
export const agentTokenDigest = import.meta.env.DEV
  ? localKey('ADMIN_AGENT_TOKEN_SHA256')
  : cachedKey('ADMIN_AGENT_TOKEN_SHA256_PARAMETER')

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

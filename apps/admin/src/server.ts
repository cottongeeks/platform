import { createHash, timingSafeEqual } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { InvokeCommand, LambdaClient } from '@aws-sdk/client-lambda'
import { BackendRequest, BackendResponse, ImageId } from '@cottongeeks/backend/contract'
import { ByteSize, Config, Duration, Effect, Layer, Option, Schema } from 'effect'
import {
  HttpRouter,
  HttpServerRequest as Request,
  HttpServerResponse as Response,
} from 'effect/http'
import { editorUrl, sessionUrl, tilUrl, type Session, type Viewer } from './contract.ts'
import { editorPage } from './editor/page.ts'
import { homePage } from './page.ts'
import {
  agentTokenDigest,
  sessionKey,
  sessionLifetime,
  signSessionToken,
  verifyGoogle,
  verifySessionToken,
} from './session-token.ts'

const origin = Config.String('ADMIN_ORIGIN').pipe(Config.withDefault('http://localhost:3000'))
const noStore = Response.setHeader('Cache-Control', 'private, no-store')
const unavailable = Response.empty({ status: 503 }).pipe(noStore)
const badRequest = Response.empty({ status: 400 }).pipe(noStore)
const sessionResponse = (session: typeof Viewer.Type | null) =>
  Response.jsonUnsafe({ session }).pipe(noStore)

// CloudFront terminates TLS. Use the configured public origin rather than the Lambda socket.
export const SESSION_COOKIE = 'cg_admin_session'
const cookie = { path: '/', httpOnly: true, sameSite: 'lax' } as const
const clearCookie = Response.expireCookieUnsafe(SESSION_COOKIE, cookie)
const issueCookie = Effect.fnUntraced(function* (key: Uint8Array, session: Session) {
  const token = yield* Effect.promise(() => signSessionToken(key, session))
  return Response.setCookieUnsafe(SESSION_COOKIE, token, {
    ...cookie,
    secure: (yield* origin).startsWith('https:'),
    maxAge: Duration.seconds(sessionLifetime),
  })
})

// An explicit agent header always takes precedence over browser credentials.
const checkWrite = Effect.fnUntraced(function* (request: Request.HttpServerRequest) {
  if (request.headers['x-admin-token'] !== undefined)
    return Response.empty({ status: 403 }).pipe(noStore)
  if (request.headers.origin !== (yield* origin)) return badRequest
})

const Login = HttpRouter.add('POST', sessionUrl, request =>
  Effect.gen(function* () {
    const denied = yield* checkWrite(request)
    if (denied) return denied
    const key = yield* sessionKey
    if (!key) return unavailable
    const body = yield* Request.schemaBodyJson(
      Schema.Struct({ credential: Schema.NonEmptyString }),
    ).pipe(Effect.provideService(Request.MaxBodySize, ByteSize.kibibytes(16)), Effect.option)
    if (Option.isNone(body)) return badRequest
    const session = yield* verifyGoogle(body.value.credential)
    if (!session) return Response.empty({ status: 401 }).pipe(noStore)
    return sessionResponse(session).pipe(yield* issueCookie(key, session))
  }),
)

const Logout = HttpRouter.add('DELETE', sessionUrl, request =>
  Effect.gen(function* () {
    const denied = yield* checkWrite(request)
    if (denied) return denied
    return clearCookie(sessionResponse(null))
  }),
)

// Check access before reading a body or invoking the private Lambda.
const withAdmin = Effect.fnUntraced(function* <E, R>(
  request: Request.HttpServerRequest,
  run: (session: typeof Viewer.Type) => Effect.Effect<Response.HttpServerResponse, E, R>,
  signedOut = Response.empty({ status: 401 }),
) {
  const supplied = request.headers['x-admin-token']
  if (request.method !== 'GET') {
    const denied = yield* checkWrite(request)
    if (denied) return denied
  } else if (supplied !== undefined) {
    const denied = Response.empty({ status: 401 }).pipe(noStore)
    if (!/^[a-f0-9]{64}$/.test(supplied)) return denied
    const expected = yield* agentTokenDigest
    if (!expected) return unavailable
    const bytes = Buffer.from(createHash('sha256').update(supplied).digest('hex'))
    if (bytes.length !== expected.length || !timingSafeEqual(bytes, expected)) return denied
    return (yield* run({ agent: true })).pipe(noStore)
  }
  const key = yield* sessionKey
  if (!key) return unavailable
  const token = request.cookies[SESSION_COOKIE]
  const identity =
    import.meta.env.DEV && process.env.DEV_ADMIN_BYPASS === 'true'
      ? Option.some({
          session: { email: 'local-admin@localhost', name: 'Local Admin', picture: null },
          renew: false,
        })
      : token
        ? yield* Effect.promise(() => verifySessionToken(key, token))
        : Option.none()
  if (Option.isNone(identity)) {
    const response = signedOut.pipe(noStore)
    return token ? clearCookie(response) : response
  }
  const { session, renew } = identity.value
  const response = (yield* run(session)).pipe(noStore)
  return renew ? response.pipe(yield* issueCookie(key, session)) : response
})

// Never retry a write after an ambiguous Lambda response.
const lambda = new LambdaClient({ maxAttempts: 1 })
const til = Effect.gen(function* () {
  const body = yield* Request.schemaBodyJson(BackendRequest).pipe(
    Effect.provideService(Request.MaxBodySize, ByteSize.kibibytes(512)),
    Effect.option,
  )
  if (Option.isNone(body)) return badRequest
  const result = yield* Effect.tryPromise(async () => {
    if (import.meta.env.DEV)
      return (await import('@cottongeeks/backend/preview')).preview(body.value)
    const { FunctionError, Payload } = await lambda.send(
      new InvokeCommand({
        FunctionName: process.env.BACKEND_FUNCTION,
        Payload: Buffer.from(JSON.stringify(body.value)),
      }),
    )
    if (FunctionError || !Payload) throw new Error('Backend invocation failed')
    return Schema.decodeUnknownSync(Schema.fromJsonString(BackendResponse))(
      new TextDecoder().decode(Payload),
    )
  }).pipe(Effect.option)
  return Option.isNone(result)
    ? unavailable
    : Response.jsonUnsafe(result.value, { status: 'error' in result.value ? 422 : 200 })
})

const script = (name: string) =>
  Effect.promise(async () =>
    Response.text(await readFile(new URL(name, import.meta.url), 'utf8'), {
      contentType: 'text/javascript',
    }).pipe(noStore),
  )

export const AdminRoutes = Layer.mergeAll(
  HttpRouter.add('GET', '/', homePage.pipe(noStore)),
  HttpRouter.add('GET', '/app.js', script('./app.js')),
  HttpRouter.add('GET', sessionUrl, request =>
    withAdmin(request, session => Effect.succeed(sessionResponse(session)), sessionResponse(null)),
  ),
  HttpRouter.add('GET', editorUrl, request =>
    withAdmin(
      request,
      viewer => Effect.succeed(editorPage('agent' in viewer)),
      Response.redirect('/'),
    ),
  ),
  HttpRouter.add('GET', '/til.js', request => withAdmin(request, () => script('./til.js'))),
  HttpRouter.add('POST', tilUrl, request => withAdmin(request, () => til)),
  import.meta.env.DEV
    ? HttpRouter.add('PUT', '/api/preview/:id', request =>
        withAdmin(request, () =>
          Effect.gen(function* () {
            const { id } = yield* HttpRouter.params
            if (!Schema.is(ImageId)(id)) return badRequest
            const bytes = yield* request.arrayBuffer.pipe(
              Effect.provideService(Request.MaxBodySize, ByteSize.mebibytes(100)),
              Effect.option,
            )
            if (Option.isNone(bytes)) return badRequest
            const { stage } = yield* Effect.promise(() => import('@cottongeeks/backend/preview'))
            stage(id, Buffer.from(bytes.value))
            return Response.empty()
          }),
        ),
      )
    : Layer.empty,
  Login,
  Logout,
  HttpRouter.add('*', '*', Response.text('Not found', { status: 404 }).pipe(noStore)),
)

import { createHash, timingSafeEqual } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { articlePath, formatArticleDate, websiteOrigin } from '@cottongeeks/content'
import { ByteSize, Config, Duration, Effect, Layer, Option, Schema } from 'effect'
import {
  HttpRouter,
  HttpServerRequest as Request,
  HttpServerResponse as Response,
} from 'effect/http'
import { listArticles } from './articles.ts'
import { articlesUrl, sessionUrl, type Session, type Viewer } from './contract.ts'
import { page } from './page.ts'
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

const Login = HttpRouter.add('POST', sessionUrl, request =>
  Effect.gen(function* () {
    if (request.headers.origin !== (yield* origin)) return badRequest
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
    if (request.headers.origin !== (yield* origin)) return badRequest
    return clearCookie(sessionResponse(null))
  }),
)

const articleResponse = Effect.gen(function* () {
  return Response.jsonUnsafe(
    (yield* listArticles).map(article => ({
      title: article.title,
      date: formatArticleDate(article.date),
      url: websiteOrigin + articlePath(article),
      draft: article.draft,
    })),
  ).pipe(noStore)
})

// An explicit agent header takes precedence over cookies and never creates a session.
const readAdmin = Effect.fnUntraced(function* (request: Request.HttpServerRequest, probe: boolean) {
  const supplied = request.headers['x-admin-token']
  if (supplied !== undefined) {
    const denied = Response.empty({ status: 401 }).pipe(noStore)
    if (!/^[a-f0-9]{64}$/.test(supplied)) return denied
    const expected = yield* agentTokenDigest
    if (!expected) return unavailable
    const bytes = Buffer.from(createHash('sha256').update(supplied).digest('hex'))
    if (bytes.length !== expected.length || !timingSafeEqual(bytes, expected)) return denied
    return probe ? sessionResponse({ agent: true }) : yield* articleResponse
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
    const response = probe ? sessionResponse(null) : Response.empty({ status: 401 }).pipe(noStore)
    return token ? clearCookie(response) : response
  }
  const { session, renew } = identity.value
  const response = probe ? sessionResponse(session) : yield* articleResponse
  return renew ? response.pipe(yield* issueCookie(key, session)) : response
})

export const AdminRoutes = Layer.mergeAll(
  HttpRouter.add('GET', '/', page.pipe(noStore)),
  HttpRouter.add(
    'GET',
    '/app.js',
    Effect.promise(async () =>
      Response.text(await readFile(new URL('./app.js', import.meta.url), 'utf8'), {
        contentType: 'text/javascript',
      }).pipe(noStore),
    ),
  ),
  HttpRouter.add('GET', sessionUrl, request => readAdmin(request, true)),
  HttpRouter.add('GET', articlesUrl, request => readAdmin(request, false)),
  Login,
  Logout,
  HttpRouter.add('*', '*', Response.text('Not found', { status: 404 }).pipe(noStore)),
)

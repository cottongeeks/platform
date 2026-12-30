import { Effect, Layer, Queue, Schema, Stream } from 'effect'
import { Command, Mount, UiSchema } from 'effect/ui'
import { BrowserHost, Html } from 'effect/ui/html'
import { ArticleRow, articlesUrl, clientId, Viewer, sessionUrl } from './contract.ts'

// The email is only a Google login hint. Only the server can restore a session.
const lastEmail = 'cg_admin_last_email'
const SessionResponse = Schema.Struct({ session: Schema.NullOr(Viewer) })
const Articles = Schema.Array(ArticleRow)
const Message = UiSchema.TaggedEnum({
  GoogleReady: {},
  Credential: { credential: Schema.String },
  SessionChanged: { session: Schema.NullOr(Viewer), signedOut: Schema.Boolean },
  LoadedArticles: { articles: Articles },
  SignOut: {},
  Failed: { error: Schema.String },
})

// The hosted Google Identity Services SDK owns the button and the account chooser.
interface GoogleIdentity {
  initialize: (options: {
    client_id: string
    callback: (response: { credential?: string }) => void
    auto_select: boolean
    cancel_on_tap_outside: boolean
    use_fedcm_for_prompt: boolean
    use_fedcm_for_button: boolean
    itp_support: boolean
    login_hint?: string
  }) => void
  renderButton: (
    node: HTMLElement,
    options: { theme: string; size: string; text: string; shape: string; width: number },
  ) => void
  prompt: () => void
  disableAutoSelect: () => void
}

// Initialize once per document, even if sign-out mounts another button. In
// particular, calling prompt or disableAutoSelect before initialize breaks GIS.
let receive: ((credential: string) => void) | undefined
let prompted = false
let google: Promise<GoogleIdentity | null> | undefined
const loadGoogle = () =>
  new Promise<GoogleIdentity>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = 'https://accounts.google.com/gsi/client'
    script.onerror = () => reject(new Error('Google sign-in did not load'))
    script.onload = () => {
      const { google } = window as Window & { google?: { accounts: { id: GoogleIdentity } } }
      if (google?.accounts?.id) resolve(google.accounts.id)
      else reject(new Error('Google sign-in did not load'))
    }
    document.head.append(script)
  })
    .then(id => {
      let email = null
      try {
        email = localStorage.getItem(lastEmail)
      } catch {
        /* Storage is optional. */
      }
      id.initialize({
        client_id: clientId,
        callback: ({ credential }) => {
          if (credential) receive?.(credential)
        },
        auto_select: true,
        cancel_on_tap_outside: false,
        use_fedcm_for_prompt: true,
        use_fedcm_for_button: true,
        itp_support: true,
        ...(email ? { login_hint: email } : {}),
      })
      return id
    })
    .catch(() => null)

const GoogleButton = Mount.makeStream(
  'GoogleButton',
  { args: { signedOut: Schema.Boolean } },
  (node: HTMLElement, { signedOut }) =>
    Stream.callback<typeof Message.Type>(queue =>
      Effect.gen(function* () {
        const id = yield* Effect.promise(() => (google ??= loadGoogle()))
        if (!id) {
          Queue.offerUnsafe(
            queue,
            Message.Failed({ error: 'Google sign-in could not load. Reload to try again.' }),
          )
          return
        }
        receive = credential => Queue.offerUnsafe(queue, Message.Credential({ credential }))
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            receive = undefined
          }),
        )
        if (signedOut) id.disableAutoSelect()
        id.renderButton(node, {
          theme: 'outline',
          size: 'large',
          text: 'signin_with',
          shape: 'pill',
          width: 260,
        })
        Queue.offerUnsafe(queue, Message.GoogleReady())
        if (!signedOut && !prompted) {
          prompted = true
          id.prompt()
        }
      }),
    ),
)

const RequestSession = Command.make(
  'RequestSession',
  {
    args: {
      method: Schema.Literals(['GET', 'POST', 'DELETE']),
      credential: Schema.optionalKey(Schema.String),
    },
  },
  ({ method, credential }) =>
    Effect.tryPromise(async () => {
      const response = await fetch(sessionUrl, {
        method,
        ...(credential
          ? {
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ credential }),
            }
          : {}),
      })
      if (!response.ok) throw new Error('Session request failed')
      const { session } = Schema.decodeUnknownSync(SessionResponse)(await response.json())
      if (method === 'POST' && !session) throw new Error('No session')
      try {
        if (session && 'email' in session) localStorage.setItem(lastEmail, session.email)
        else if (method === 'DELETE') localStorage.removeItem(lastEmail)
      } catch {
        /* The HttpOnly cookie works even when storage is unavailable. */
      }
      return Message.SessionChanged({ session, signedOut: method === 'DELETE' })
    }).pipe(
      Effect.catch(() =>
        Effect.succeed(
          Message.Failed({
            error: {
              GET: 'Admin session could not be checked.',
              POST: 'Google sign-in could not be completed. Try an authorized account.',
              DELETE: 'Sign-out could not be completed.',
            }[method],
          }),
        ),
      ),
    ),
)

const LoadArticles = Command.make('LoadArticles', {}, () =>
  Effect.tryPromise(async () => {
    const response = await fetch(articlesUrl)
    if (!response.ok) throw new Error('Article request failed')
    return Message.LoadedArticles({
      articles: Schema.decodeUnknownSync(Articles)(await response.json()),
    })
  }).pipe(
    Effect.catch(() =>
      Effect.succeed(Message.Failed({ error: 'Articles could not load. Reload to try again.' })),
    ),
  ),
)

const Admin = Html.component({
  name: 'Admin',
  props: Schema.Struct({}),
  model: Schema.Struct({
    session: Schema.NullOr(Viewer),
    articles: Schema.NullOr(Articles),
    pending: Schema.Literals(['checking', 'google', 'login', 'logout', 'idle']),
    signedOut: Schema.Boolean,
    error: Schema.String,
  }),
  message: Message,
}).make({
  init: $ =>
    $.set({ session: null, articles: null, pending: 'checking', signedOut: false, error: '' }).run(
      RequestSession.make({ method: 'GET' }),
    ),
  update: {
    GoogleReady: $ => $.evolve({ pending: 'idle' }),
    Credential: ($, { credential }) =>
      $.model.pending === 'login'
        ? $.model
        : $.evolve({ pending: 'login', error: '' }).run(
            RequestSession.make({ method: 'POST', credential }),
          ),
    SessionChanged: ($, { session, signedOut }) =>
      session
        ? $.evolve({ session, signedOut, pending: 'idle', error: '' }).run(LoadArticles.make())
        : $.evolve({ session, signedOut, pending: 'google', articles: null, error: '' }),
    LoadedArticles: ($, { articles }) => ($.model.session ? $.evolve({ articles }) : $.model),
    SignOut: $ =>
      $.evolve({ pending: 'logout', error: '' }).run(
        Command.interrupt(LoadArticles),
        RequestSession.make({ method: 'DELETE' }),
      ),
    Failed: ($, { error }) => $.evolve({ error, pending: 'idle' }),
  },
  view: (h, { session, pending, articles, signedOut, error }) => {
    const brand = h.header.children(h.strong('cottongeeks'), ' / admin')
    const warning = error ? h.p.class('warning').attr('role', 'alert').children(error) : null
    if (pending === 'checking')
      return h.main.class('login').children(brand, h.p('Checking session…'))
    if (!session)
      return h.main.class('login').children(
        brand,
        h.h1('Sign in as admin.'),
        h.p('Use an authorized Google account to view articles and drafts.'),
        h.div
          .class('google')
          .attr('aria-disabled', pending === 'idle' ? 'false' : 'true')
          .onMount(GoogleButton({ signedOut }))
          .children(),
        pending === 'google' ? h.p('Loading Google sign-in…') : null,
        pending === 'login' ? h.p('Signing in…') : null,
        warning,
      )
    return h.main.children(
      brand,
      'agent' in session
        ? h.div.class('session').children(h.p('Agent access · Read only'))
        : h.div.class('session').children(
            session.picture
              ? h.img
                  .attr('src', session.picture)
                  .attr('alt', '')
                  .attr('referrerpolicy', 'no-referrer')
                  .attr('width', '40')
                  .attr('height', '40')
              : null,
            h.div.children(
              h.p(`Signed in as ${session.name ?? session.email}`),
              session.name ? h.p(session.email) : null,
            ),
            h.button
              .disabled(pending === 'logout')
              .on('click', Message.SignOut())
              .children('Sign out'),
          ),
      'agent' in session
        ? null
        : h.small('Your session lasts 30 days and renews as you use the site.'),
      warning,
      h.h1('Articles'),
      articles
        ? h.table.children(
            h.thead.children(h.tr.children(h.th('Date'), h.th('Title'), h.th('Status'))),
            h.tbody.children(
              articles.map(article =>
                h.tr.children(
                  h.td(article.date),
                  h.td.children(h.a.attr('href', article.url).children(article.title)),
                  h.td.children(
                    article.draft ? h.span.class('warning').children('draft') : 'published',
                  ),
                ),
              ),
            ),
          )
        : error
          ? null
          : h.p('Loading articles…'),
    )
  },
})

Effect.runFork(Layer.launch(BrowserHost.mount(Admin, {}, document.body)))

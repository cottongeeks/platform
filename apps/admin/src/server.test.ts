import { Layer } from 'effect'
import { HttpRouter, HttpServer } from 'effect/http'
import { exportJWK, generateKeyPair, SignJWT } from 'jose'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { clientId } from './contract'
import { AdminRoutes, SESSION_COOKIE } from './server'

const origin = 'https://admin.cottongeeks.com'
const secret = 'a-session-secret-that-is-long-enough'
const agentToken = 'ab'.repeat(32)
const digest = '271a413bd339c5709fdceaec41f14f11e9fbfb5042d72d331c65f32b284cd09a'
const gmail = 'deepak.jois@gmail.com'
const workspace = 'debugjois@cottongeeks.com'
const profile = { name: 'Admin', picture: 'https://lh3.googleusercontent.com/photo' }
const keys = await generateKeyPair('RS256')
const admin = HttpRouter.toWebHandler(AdminRoutes.pipe(Layer.provide(HttpServer.layerServices)))
const request = (path: string, init?: RequestInit) =>
  admin.handler(new Request(origin + path, init))
const session = '/api/session'
const editor = '/til'

beforeAll(async () => {
  vi.stubEnv('ADMIN_SESSION_SECRET', secret)
  vi.stubEnv('ADMIN_AGENT_TOKEN_SHA256', digest)
  vi.stubEnv('ADMIN_ORIGIN', origin)
  vi.stubEnv('DEV_ADMIN_BYPASS', 'false')
  // Substitute only Google's public keys. Verification still runs on signed ID tokens.
  const key = await exportJWK(keys.publicKey)
  vi.stubGlobal('fetch', (url: string) => {
    expect(url).toBe('https://www.googleapis.com/oauth2/v3/certs')
    return Promise.resolve(Response.json({ keys: [key] }))
  })
})
afterEach(() => {
  vi.useRealTimers()
})
afterAll(async () => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  await admin.dispose()
})

const login = async (claims = {}, signingKey = keys.privateKey) => {
  const credential = await new SignJWT({
    sub: 'google-user',
    iss: 'https://accounts.google.com',
    aud: clientId,
    email: gmail,
    email_verified: true,
    ...profile,
    exp: Math.floor(Date.now() / 1000) + 3600,
    ...claims,
  })
    .setIssuedAt()
    .setProtectedHeader({ alg: 'RS256' })
    .sign(signingKey)
  return request(session, {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify({ credential }),
  })
}

describe('admin session', () => {
  it('allows read-only access to the admin without issuing an agent cookie', async () => {
    const headers = { 'X-Admin-Token': agentToken, origin }
    const probe = await request(session, { headers })
    expect(await probe.json()).toEqual({ session: { agent: true } })
    const page = await request(editor, { headers })
    expect(await page.text()).toContain('Agent access · Read only')
    for (const response of [probe, page]) {
      expect(response.headers.has('set-cookie')).toBe(false)
      expect(response.headers.get('cache-control')).toBe('private, no-store')
    }
    expect((await request('/api/articles', { headers })).status).toBe(404)
  })

  it('blocks agent writes even with a valid browser cookie', async () => {
    const cookie = (await login()).headers.get('set-cookie')?.split(';')[0] ?? ''
    const headers = { 'X-Admin-Token': agentToken, origin, cookie }
    for (const [method, path] of [
      ['POST', session],
      ['DELETE', session],
      ['POST', '/api/til'],
      ['PUT', '/api/preview/image'],
    ] as const) {
      const response = await request(path, { method, headers })
      expect(response.status).toBe(403)
      expect(response.headers.has('set-cookie')).toBe(false)
      expect(response.headers.get('cache-control')).toBe('private, no-store')
    }
  })

  it('rejects incorrect agent headers even with a valid browser cookie', async () => {
    const cookie = (await login()).headers.get('set-cookie')?.split(';')[0] ?? ''
    for (const value of ['invalid', 'ac'.repeat(32), digest]) {
      const headers = { cookie, 'X-Admin-Token': value }
      expect((await request(editor, { headers })).status).toBe(401)
    }
  })

  it.each([gmail, workspace])('signs %s in, restores the profile and signs out', async email => {
    const response = await login({ email })
    expect(await response.json()).toEqual({ session: { email, ...profile } })
    const issued = response.headers.get('set-cookie') ?? ''
    for (const flag of ['Secure', 'HttpOnly', 'SameSite=Lax', 'Path=/;', 'Max-Age=2592000'])
      expect(issued).toContain(flag)
    const headers = { cookie: issued.split(';')[0] ?? '', origin }
    const restored = await request(session, { headers })
    expect(await restored.json()).toEqual({ session: { email, ...profile } })
    expect(restored.headers.has('set-cookie')).toBe(false)
    const page = await request(editor, { headers })
    expect(page.headers.get('cache-control')).toBe('private, no-store')
    expect(await page.text()).toContain('src="/til.js"')
    const logout = await request(session, { method: 'DELETE', headers })
    expect(await logout.json()).toEqual({ session: null })
    expect(logout.headers.get('set-cookie')).toContain(`${SESSION_COOKIE}=; Max-Age=0`)
  })

  it('renews after a day, extending access beyond the original 30 days', async () => {
    const now = Date.UTC(2026, 0, 1)
    const day = 86_400_000
    vi.useFakeTimers({ toFake: ['Date'], now })
    const cookie = (await login()).headers.get('set-cookie')?.split(';')[0] ?? ''
    vi.setSystemTime(now + day)
    expect((await request(session, { headers: { cookie } })).headers.has('set-cookie')).toBe(false)
    vi.setSystemTime(now + day + 1000)
    const renewed =
      (await request(editor, { headers: { cookie } })).headers.get('set-cookie')?.split(';')[0] ??
      ''
    vi.setSystemTime(now + 30 * day)
    const expired = await request(editor, { headers: { cookie } })
    expect(expired.headers.get('location')).toBe('/')
    expect(expired.headers.get('set-cookie')).toContain('Max-Age=0')
    expect((await request(editor, { headers: { cookie: renewed } })).status).toBe(200)
  })

  it.each([
    { email: 'another@cottongeeks.com' },
    { email_verified: false },
    { aud: 'another-client' },
    { iss: 'https://example.org' },
    { exp: 1 },
  ])('refuses invalid Google claims %j', async claims => {
    const response = await login(claims)
    expect(response.status).toBe(401)
    expect(response.headers.has('set-cookie')).toBe(false)
  })

  it('rejects an unknown signer, missing credentials and cross-origin writes', async () => {
    expect((await login({}, (await generateKeyPair('RS256')).privateKey)).status).toBe(401)
    expect(
      (await request(session, { method: 'POST', headers: { origin }, body: '{}' })).status,
    ).toBe(400)
    for (const method of ['POST', 'DELETE']) {
      const response = await request(session, {
        method,
        headers: { origin: 'https://www.cottongeeks.com' },
      })
      expect(response.status).toBe(400)
      expect(response.headers.has('set-cookie')).toBe(false)
    }
  })

  it('redirects to sign-in without an allowed session and protects the editor and writes', async () => {
    const shell = await request('/')
    const html = await shell.text()
    expect(html).toContain('src="/app.js"')
    expect(html).not.toContain('/til.js')
    const stale = await new SignJWT({})
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject('other@example.com')
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(new TextEncoder().encode(secret))
    for (const token of ['', 'invalid', stale]) {
      const headers = { cookie: token ? `${SESSION_COOKIE}=${token}` : '' }
      const response = await request(session, { headers })
      expect(await response.json()).toEqual({ session: null })
      if (token) expect(response.headers.get('set-cookie')).toContain('Max-Age=0')
      const page = await request(editor, { headers })
      expect(page.status).toBe(302)
      expect(page.headers.get('location')).toBe('/')
      expect(page.headers.get('cache-control')).toBe('private, no-store')
      expect((await request('/til.js', { headers })).status).toBe(401)
      for (const action of ['createTil', 'uploadImage', 'linkTitle']) {
        const write = await request('/api/til', {
          method: 'POST',
          headers: { ...headers, origin },
          body: JSON.stringify({ action }),
        })
        expect(write.status).toBe(401)
        expect(write.headers.get('cache-control')).toBe('private, no-store')
      }
    }
  })

  it('requires same-origin writes and limits local creation to a preview', async () => {
    const cookie = (await login()).headers.get('set-cookie')?.split(';')[0] ?? ''
    const post = (body: unknown, from = origin) =>
      request('/api/til', {
        method: 'POST',
        headers: { cookie, origin: from, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
    const note = { action: 'createTil', markdown: 'A new note.' }
    expect((await post(note, 'https://til.cottongeeks.com')).status).toBe(400)
    expect((await post({ action: 'editTil' })).status).toBe(400)
    expect((await post({ action: 'uploadImage', id: '../file', size: 15 })).status).toBe(400)
    const preview = await post(note)
    expect(preview.headers.get('cache-control')).toBe('private, no-store')
    expect(await preview.text()).toContain('apps/til/src/content/notes/')
  })

  it('answers 404, never cached, for any other path', async () => {
    const response = await request('/admin')
    expect(response.status).toBe(404)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
  })
})

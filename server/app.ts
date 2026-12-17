import { existsSync, readFileSync, statSync } from 'node:fs'
import { extname, relative, resolve } from 'node:path'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { serveStatic } from '@hono/node-server/serve-static'
import type { ServerConfig } from './config'
import { authRoutes } from './auth/routes'
import { tokensEqual } from './auth/tokens'
import { clientErrorRoutes } from './clientErrors'
import { dailyRoutes } from './daily'
import { leaderboardRoutes } from './leaderboards'
import { describeError, log } from './log'
import { precompressed } from './precompressed'
import { originGuard, securityHeaders } from './security'
import { UsageStore, usageRoutes } from './usage'
import type { GeoData } from '../src/geo/facts'
import type { Mail, Mailer } from './auth/mail'
import type { OAuthProvider, OAuthProviderId } from './auth/oauth'
import type { Database } from './db'

/** The biggest request body: a profile is the largest thing sent, and is capped lower still. */
export const MAX_API_BODY_BYTES = 600 * 1024

export interface AppContext {
  config: ServerConfig
  geo: GeoData
  db: Database
  /** For /health: how many battle rooms are open. */
  roomCount: () => number
  /** Live figures for the counters endpoint. */
  stats: () => { rooms: number; sockets: number; queued: number }
  now: () => number
  usage?: UsageStore
  /** Null when email sign-in is not available. */
  mailer: Mailer | null
  /** Sent emails, only when mail is going to the development mailbox. */
  devMailbox: Mail[] | null
  oauth: Map<OAuthProviderId, OAuthProvider>
}

/** The HTTP side: the JSON API, health check and the built site. */
export function createApp(context: AppContext) {
  const app = new Hono()
  let httpErrors = 0
  app.onError((error, c) => {
    httpErrors++
    log('error', 'http.error', {
      method: c.req.method,
      path: c.req.path,
      ...describeError(error),
    })
    if (c.req.path.startsWith('/api/') || c.req.path.startsWith('/admin/')) {
      return c.json({ error: 'Internal server error.' }, 500)
    }
    return c.text('Internal Server Error', 500)
  })
  // The game moved to a new address: send visitors of an old host name to the same page there.
  // Health checks stay answerable on any host.
  app.use('*', async (c, next) => {
    const host = (c.req.header('host') ?? '').toLowerCase().replace(/:\d+$/, '')
    if (context.config.legacyHosts.includes(host) && !c.req.path.startsWith('/health')) {
      const url = new URL(c.req.url)
      return c.redirect(`${context.config.publicOrigin}${url.pathname}${url.search}`, 308)
    }
    await next()
  })
  app.use('*', securityHeaders(context.config))
  app.use('/api/*', originGuard(context.config))
  // Nothing the API accepts is large; refuse big bodies before reading them.
  app.use(
    '/api/*',
    bodyLimit({
      maxSize: MAX_API_BODY_BYTES,
      onError: (c) => c.json({ error: 'That request is too large.' }, 413),
    }),
  )

  app.use('*', async (c, next) => {
    const started = Date.now()
    await next()
    if (!context.config.logRequests || !c.req.path.startsWith('/api/')) return
    // The path only, never the query: it can hold sign-in codes.
    log(c.res.status >= 500 ? 'error' : 'info', 'http', {
      method: c.req.method,
      path: c.req.path,
      status: c.res.status,
      ms: Date.now() - started,
    })
  })

  // Liveness: the process is up. Readiness: it can also reach its database.
  app.get('/health', (c) => c.text(`ok ${context.roomCount()} rooms`))
  app.get('/health/ready', (c) => {
    try {
      context.db.prepare('SELECT 1').get()
      return c.json({ status: 'ready' })
    } catch {
      return c.json({ status: 'database unavailable' }, 503)
    }
  })

  const startedAt = Date.now()
  const usage = context.usage ?? new UsageStore(context.db, context.now)
  app.get('/admin/counters', (c) => {
    const expected = context.config.metricsToken
    const match = /^Bearer\s+(.+)$/i.exec(c.req.header('authorization') ?? '')
    const same = expected !== null && match !== null && tokensEqual(match[1], expected)
    // Closed unless a token is set; and the same answer for a wrong token as for no endpoint.
    if (!same) return c.json({ error: 'Not found.' }, 404)
    const count = (table: string) =>
      Number((context.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n)
    return c.json({
      uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
      ...context.stats(),
      players: count('players'),
      accounts: count('accounts'),
      dailySessions: count('daily_sessions'),
      matches: count('matches'),
      usage: usage.summary(),
      dbSizeKB: databaseSizeKB(context.config.databasePath),
      httpErrors,
      memoryMB: Math.round(process.memoryUsage().rss / 1e6),
    })
  })

  const api = new Hono()
  const auth = authRoutes(api, context)
  dailyRoutes(api, context, auth)
  leaderboardRoutes(api, context, auth)
  clientErrorRoutes(api, context)
  usageRoutes(api, context, usage)
  app.route('/api', api)
  app.all('/api/*', (c) => c.json({ error: 'Not found.' }, 404))

  const { distDir } = context.config
  if (distDir && existsSync(resolve(distDir, 'index.html'))) {
    const root = relativeRoot(distDir)
    // Built files have hashed names, so browsers may keep them forever; the page itself must
    // be re-checked so a new deploy is picked up.
    app.use('*', async (c, next) => {
      await next()
      if ((!c.res.ok && c.res.status !== 304) || c.res.headers.has('cache-control')) return
      c.header('cache-control', cacheControl(c.req.path, c.req.query('v') !== undefined))
    })
    // The page names this site's address in its sharing tags, which only the server knows.
    const page = readFileSync(resolve(distDir, 'index.html'), 'utf8').replaceAll(
      '%PUBLIC_ORIGIN%',
      context.config.publicOrigin,
    )
    app.get('/', (c) => c.html(page))
    app.get('/index.html', (c) => c.html(page))
    app.use('*', precompressed(distDir))
    app.use('*', serveStatic({ root }))
    // Any other address is a screen of the app (they live in the URL hash, but a deep link may
    // arrive without one); a missing file is a real 404.
    app.get('*', (c) => (extname(c.req.path) ? c.notFound() : c.html(page)))
  }
  return app
}

/** serveStatic resolves roots against the working directory. */
function relativeRoot(distDir: string) {
  return relative(process.cwd(), resolve(distDir)) || '.'
}

function databaseSizeKB(path: string): number | null {
  if (path === ':memory:') return null
  try {
    let bytes = statSync(path).size
    if (existsSync(`${path}-wal`)) bytes += statSync(`${path}-wal`).size
    return Math.round(bytes / 1024)
  } catch {
    return null
  }
}

/**
 * Built scripts and styles have hashed names, self-hosted fonts encode family/weight/subset in
 * their filenames, and the globe's textures and data are asked for with a `?v=` version of
 * their content, so browsers may keep all of those forever. The page itself must be re-checked
 * so a new deploy is noticed.
 */
export function cacheControl(path: string, versioned: boolean): string {
  if (path.startsWith('/assets/') || path.startsWith('/fonts/')) {
    return 'public, max-age=31536000, immutable'
  }
  if (path.startsWith('/textures/') || path.startsWith('/data/') || path.startsWith('/flags/')) {
    return versioned ? 'public, max-age=31536000, immutable' : 'public, max-age=3600'
  }
  return 'no-cache'
}

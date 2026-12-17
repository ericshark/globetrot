import type { Hono } from 'hono'
import type { DailyPuzzle } from '../src/game/core/types'
import { dailyNumber } from '../src/game/profile/daily'
import type { AppContext } from './app'
import { getConnInfo } from '@hono/node-server/conninfo'
import { RateLimiter } from './auth/rateLimit'
import type { Authentication } from './auth/routes'
import { clientIp } from './security'
import { dateAllowed } from './daily'

export const BOARD_SIZE = 100
/** A duel rating needs this many rated games before it is ranked. */
export const MIN_DUEL_GAMES = 5
/** An all-time average needs this many Daily Fives. */
export const MIN_ALLTIME_PLAYS = 7

export interface BoardRow {
  rank: number
  name: string
  /** A score, an average or a rating, depending on the board. */
  value: number
  /** Plays or games behind the value. */
  count?: number
  you: boolean
}

export interface Board {
  rows: BoardRow[]
  /** The caller's own place, even when outside the shown rows. */
  me: { rank: number; value: number; count?: number; percentile?: number } | null
  /** Players counted on this board. */
  total: number
  /** For a ladder that someone may not have qualified for yet: games played so far. */
  progress?: { have: number; need: number }
}

interface Ranked {
  player_id: string
  nickname: string | null
  value: number
  count?: number
}

const PUZZLES: readonly DailyPuzzle[] = ['five', 'mystery', 'route']

interface CachedSnapshot {
  version: string
  topRows: (Omit<BoardRow, 'you'> & { playerId: string })[]
  byPlayer: Map<string, { rank: number; value: number; count?: number; percentile?: number }>
  total: number
}

const MAX_CACHED_BOARDS = 16

function buildSnapshot(all: Ranked[], version: string, rounding = 0): CachedSnapshot {
  const factor = 10 ** rounding
  const round = (n: number) => Math.round(n * factor) / factor
  const total = all.length
  const topRows = all.slice(0, BOARD_SIZE).map((row, index) => ({
    playerId: row.player_id,
    rank: index + 1,
    name: row.nickname ?? 'Guest',
    value: round(row.value),
    count: row.count,
  }))
  const byPlayer = new Map<
    string,
    { rank: number; value: number; count?: number; percentile?: number }
  >()
  // `all` is sorted descending by `value`, so one reverse pass computes exact strictly-lower counts in O(n).
  let strictlyLower = 0
  for (let i = total - 1; i >= 0; i--) {
    if (i < total - 1 && all[i].value !== all[i + 1].value) {
      strictlyLower = total - 1 - i
    }
    const row = all[i]
    byPlayer.set(row.player_id, {
      rank: i + 1,
      value: round(row.value),
      count: row.count,
      percentile: total > 1 ? Math.round((strictlyLower / (total - 1)) * 100) : undefined,
    })
  }
  return { version, topRows, byPlayer, total }
}

function project(snapshot: CachedSnapshot, playerId: string | null): Board {
  return {
    rows: snapshot.topRows.map(({ playerId: id, ...row }) => ({
      ...row,
      you: id === playerId,
    })),
    me: playerId ? (snapshot.byPlayer.get(playerId) ?? null) : null,
    total: snapshot.total,
  }
}

/** Flagged results (moves faster than a person can make them) never reach a board. */
export class Leaderboards {
  private readonly db: AppContext['db']
  private readonly cache = new Map<string, CachedSnapshot>()

  constructor(db: AppContext['db']) {
    this.db = db
  }

  /**
   * Cheap database change fingerprint covering both in-process mutations (`total_changes()`) and
   * external connection writes (`PRAGMA data_version`), so cached boards are never stale.
   */
  private dbVersion(): string {
    const ext = (this.db.prepare('PRAGMA data_version').get() as { data_version: number })
      .data_version
    const local = (this.db.prepare('SELECT total_changes() AS n').get() as { n: number }).n
    return `${ext}:${local}`
  }

  private cached(key: string, load: () => Ranked[]): CachedSnapshot {
    const version = this.dbVersion()
    const hit = this.cache.get(key)
    if (hit && hit.version === version) return hit
    const snapshot = buildSnapshot(load(), version)
    if (this.cache.size >= MAX_CACHED_BOARDS) {
      const oldest = this.cache.keys().next().value
      if (oldest !== undefined) this.cache.delete(oldest)
    }
    this.cache.set(key, snapshot)
    return snapshot
  }

  daily(puzzle: DailyPuzzle, number: number, playerId: string | null): Board {
    const snapshot = this.cached(
      `daily:${puzzle}:${number}`,
      () =>
        this.db
          .prepare(
            `SELECT s.player_id, p.nickname, s.score AS value FROM daily_sessions s
               JOIN players p ON p.id = s.player_id
              WHERE s.number = ? AND s.puzzle = ? AND s.status = 'finished' AND s.flagged = 0
              ORDER BY s.score DESC, s.finished ASC`,
          )
          .all(number, puzzle) as unknown as Ranked[],
    )
    return project(snapshot, playerId)
  }

  duel(playerId: string | null): Board {
    const snapshot = this.cached(
      'duel',
      () =>
        this.db
          .prepare(
            `SELECT r.player_id, p.nickname, r.rating AS value, r.games AS count FROM ratings r
               JOIN players p ON p.id = r.player_id
              WHERE r.games >= ?
              ORDER BY r.rating DESC, r.games DESC`,
          )
          .all(MIN_DUEL_GAMES) as unknown as Ranked[],
    )
    const board = project(snapshot, playerId)
    if (playerId && !board.me) {
      const own = this.db.prepare('SELECT games FROM ratings WHERE player_id = ?').get(playerId) as
        { games: number } | undefined
      board.progress = { have: own?.games ?? 0, need: MIN_DUEL_GAMES }
    }
    return board
  }

  allTime(playerId: string | null): Board {
    const snapshot = this.cached(
      'alltime',
      () =>
        this.db
          .prepare(
            `SELECT s.player_id, p.nickname, AVG(s.score) AS value, COUNT(*) AS count
               FROM daily_sessions s JOIN players p ON p.id = s.player_id
              WHERE s.puzzle = 'five' AND s.status = 'finished' AND s.flagged = 0
              GROUP BY s.player_id HAVING COUNT(*) >= ?
              ORDER BY value DESC, count DESC`,
          )
          .all(MIN_ALLTIME_PLAYS) as unknown as Ranked[],
    )
    const board = project(snapshot, playerId)
    if (playerId && !board.me) {
      const own = this.db
        .prepare(
          `SELECT COUNT(*) AS n FROM daily_sessions
            WHERE player_id = ? AND puzzle = 'five' AND status = 'finished' AND flagged = 0`,
        )
        .get(playerId) as { n: number }
      board.progress = { have: own.n, need: MIN_ALLTIME_PLAYS }
    }
    return board
  }
}

export function leaderboardRoutes(api: Hono, context: AppContext, auth: Authentication) {
  const boards = new Leaderboards(context.db)
  // The boards are queries over every result; one address may ask for them this often.
  const reads = new RateLimiter(120, 60_000, context.now)
  api.use('/leaderboards/*', async (c, next) => {
    const ip = clientIp(c.req.header(), getConnInfo(c).remote.address, context.config)
    if (!reads.take(ip)) return c.json({ error: 'Slow down.' }, 429)
    await next()
  })
  const who = (c: Parameters<Authentication['signedIn']>[0]) => auth.signedIn(c)?.player.id ?? null

  api.get('/leaderboards/daily', (c) => {
    const puzzle = PUZZLES.find((p) => p === c.req.query('puzzle'))
    const dateKey = c.req.query('date') ?? ''
    if (!puzzle) return c.json({ error: 'No such puzzle.' }, 404)
    if (!dateAllowed(dateKey, context.now()))
      return c.json({ error: 'That is not today’s date.' }, 400)
    return c.json(boards.daily(puzzle, dailyNumber(dateKey), who(c)))
  })
  api.get('/leaderboards/duel', (c) => c.json(boards.duel(who(c))))
  api.get('/leaderboards/alltime', (c) => c.json(boards.allTime(who(c))))
  return boards
}

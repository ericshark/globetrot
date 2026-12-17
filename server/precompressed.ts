import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { extname, join, normalize, relative, resolve, sep } from 'node:path'
import type { MiddlewareHandler } from 'hono'

const TYPES: Record<string, string> = {
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
}

/** Where the build step leaves compressed copies of each text file, next to the original. */
export const BROTLI_EXTENSION = '.br'
export const GZIP_EXTENSION = '.gz'

interface Variant {
  file: string
  encoding: 'br' | 'gzip'
  body?: Uint8Array<ArrayBuffer>
  etag?: string
}

interface Entry {
  type: string
  br?: Variant
  gz?: Variant
}

function indexDist(root: string): Map<string, Entry> {
  const index = new Map<string, Entry>()
  const walk = (dir: string) => {
    for (const dirent of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, dirent.name)
      if (dirent.isDirectory()) {
        walk(full)
        continue
      }
      const isBr = dirent.name.endsWith(BROTLI_EXTENSION)
      const isGz = dirent.name.endsWith(GZIP_EXTENSION)
      if (!isBr && !isGz) continue
      const origFull = full.slice(0, -(isBr ? BROTLI_EXTENSION.length : GZIP_EXTENSION.length))
      const type = TYPES[extname(origFull)]
      if (!type) continue
      const urlPath = '/' + relative(root, origFull).split(sep).join('/')
      const entry = index.get(urlPath) ?? { type }
      if (isBr) entry.br = { file: full, encoding: 'br' }
      else entry.gz = { file: full, encoding: 'gzip' }
      index.set(urlPath, entry)
    }
  }
  walk(root)
  return index
}

function loadVariant(variant: Variant): { body: Uint8Array<ArrayBuffer>; etag: string } {
  if (!variant.body || !variant.etag) {
    const raw = readFileSync(variant.file)
    variant.body = new Uint8Array(raw)
    variant.etag = `"${createHash('sha1').update(raw).digest('base64url').slice(0, 16)}-${variant.encoding}"`
  }
  return { body: variant.body, etag: variant.etag }
}

function etagMatches(ifNoneMatch: string | undefined, etag: string): boolean {
  if (!ifNoneMatch) return false
  if (ifNoneMatch.trim() === '*') return true
  return ifNoneMatch
    .split(',')
    .map((tag) => tag.trim().replace(/^W\//, ''))
    .includes(etag)
}

/**
 * Serves pre-compressed (`.br` / `.gz`) copies of built text files without per-request disk
 * stat syscalls. Supports `GET`, `HEAD`, and `If-None-Match` (`304`).
 */
export function precompressed(distDir: string): MiddlewareHandler {
  const root = resolve(distDir)
  const index = indexDist(root)

  return async (c, next) => {
    const method = c.req.method
    if (method !== 'GET' && method !== 'HEAD') return next()
    const accepts = c.req.header('accept-encoding') ?? ''
    const wantsBr = /\bbr\b/.test(accepts)
    const wantsGz = /\bgzip\b/.test(accepts)
    if (!wantsBr && !wantsGz) return next()

    let decoded: string
    try {
      decoded = decodeURIComponent(c.req.path)
    } catch {
      return next()
    }
    const file = normalize(join(root, decoded))
    if (!file.startsWith(root + sep)) return next()
    const urlPath = '/' + relative(root, file).split(sep).join('/')
    const entry = index.get(urlPath)
    if (!entry) return next()

    const variant = (wantsBr ? entry.br : undefined) ?? (wantsGz ? entry.gz : undefined)
    if (!variant) return next()

    const { body, etag } = loadVariant(variant)
    const headers: Record<string, string> = {
      'content-type': entry.type,
      'content-encoding': variant.encoding,
      'content-length': String(body.byteLength),
      etag,
      vary: 'Accept-Encoding',
    }
    if (etagMatches(c.req.header('if-none-match'), etag)) {
      return c.body(null, 304, headers)
    }
    if (method === 'HEAD') return c.body(null, 200, headers)
    return c.body(body, 200, headers)
  }
}

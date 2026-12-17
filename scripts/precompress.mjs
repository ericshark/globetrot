// Writes brotli (.br) and gzip (.gz) copies next to each text file in dist/, for the server to send as is.
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { brotliCompressSync, constants, gzipSync } from 'node:zlib'

const ROOT = new URL('../dist', import.meta.url).pathname
const EXTENSIONS = new Set(['.js', '.css', '.json', '.svg', '.webmanifest'])
// Smaller than this, precompression saves too little to be worth extra files.
const MIN_BYTES = 1024

let files = 0
let before = 0
let afterBr = 0
let afterGz = 0
function visit(directory) {
  for (const name of readdirSync(directory)) {
    const path = join(directory, name)
    if (statSync(path).isDirectory()) visit(path)
    else if (EXTENSIONS.has(extname(name)) && statSync(path).size >= MIN_BYTES) {
      const source = readFileSync(path)
      const packedBr = brotliCompressSync(source, {
        params: {
          [constants.BROTLI_PARAM_QUALITY]: 11,
          [constants.BROTLI_PARAM_SIZE_HINT]: source.length,
        },
      })
      const packedGz = gzipSync(source, { level: 9 })
      writeFileSync(`${path}.br`, packedBr)
      writeFileSync(`${path}.gz`, packedGz)
      files++
      before += source.length
      afterBr += packedBr.length
      afterGz += packedGz.length
    }
  }
}
visit(ROOT)
console.log(
  `precompress: ${files} files, ${(before / 1e6).toFixed(2)} MB → ${(afterBr / 1e6).toFixed(2)} MB br / ${(afterGz / 1e6).toFixed(2)} MB gz`,
)

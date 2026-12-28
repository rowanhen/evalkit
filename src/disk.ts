import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { defineSuite as core } from './engine.js'
import type { ResponseCache, Suite, Tools } from './types.js'
function diskCache(dir: string): ResponseCache {
  return {
    async get(key) {
      try {
        return await readFile(join(dir, key + '.json'), 'utf8')
      } catch (e) {
        if (e instanceof Error && 'code' in e && e.code === 'ENOENT') return null
        throw e
      }
    },
    async put(key, value) {
      await mkdir(dir, { recursive: true, mode: 0o700 })
      const path = join(dir, key + '.json'),
        tmp = path + '.' + randomUUID()
      await writeFile(tmp, value, { mode: 0o600 })
      await rename(tmp, path)
    },
  }
}
export function defineSuite<const T extends Tools, S>(suite: Suite<T, S>) {
  return core(suite, diskCache)
}

import { app } from 'electron'
import { join } from 'node:path'
import { readFileSync, renameSync, writeFileSync } from 'node:fs'

export function readJson<T>(name: string, fallback: T): T {
  try {
    return JSON.parse(readFileSync(join(app.getPath('userData'), name), 'utf8')) ?? fallback
  } catch {
    return fallback
  }
}

// Keep the previous snapshot intact if a write is interrupted.
export function writeJson(name: string, value: unknown): void {
  const path = join(app.getPath('userData'), name)
  writeFileSync(path + '.tmp', JSON.stringify(value), { mode: 0o600, flush: true })
  renameSync(path + '.tmp', path)
}

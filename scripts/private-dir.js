import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
export const dir = resolve(
  existsSync('.private-path') ? readFileSync('.private-path', 'utf8').trim() : '.local',
)

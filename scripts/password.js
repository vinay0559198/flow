import { readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { dir } from './private-dir.js'
const p = parseEnv(readFileSync(dir + '/.env', 'utf8'))
if (!process.stdout.isTTY) throw Error('Use an interactive local Terminal to display this password.')
const user = process.argv.includes('--operator') ? 'operator' : 'manager'
console.log('Login', user, '\nPassword', user === 'manager' ? p.ADMIN_PASSWORD : p.STAFF_PASSWORD)

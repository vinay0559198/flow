import { dir } from './private-dir.js'
import fs from 'node:fs'
import { randomBytes } from 'node:crypto'
fs.mkdirSync(dir + '/pairing', { recursive: true, mode: 0o700 })
if (!fs.existsSync(dir + '/.env')) {
  const values = fs
    .readFileSync('.env.example', 'utf8')
    .replace(
      /^(POSTGRES_PASSWORD|READER_PASSWORD|FLOW_KEY|ADMIN_PASSWORD|STAFF_PASSWORD)=$/gm,
      (_, key) => key + '=' + randomBytes(32).toString('hex'),
    )
  fs.writeFileSync(dir + '/.env', values, { mode: 0o600, flag: 'wx' })
  console.log('Created private .env with random local credentials.')
} else console.log('Using existing .env')

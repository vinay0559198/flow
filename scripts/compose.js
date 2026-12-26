import { spawnSync } from 'node:child_process'
import { dir } from './private-dir.js'
const run = spawnSync('docker', ['compose', '--env-file', dir + '/.env', ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: { ...process.env, FLOW_DIR: dir },
})
if (run.error) throw run.error
process.exitCode = run.status ?? 1

// One-time local setup or recovery. Neither saved passwords nor codes go to log files.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { dir } from './private-dir.js'
const first = process.argv.includes('--first-run')
const operator = process.argv.includes('--operator')
if (!process.stdout.isTTY) {
  if (!first) throw Error('Run npm run account in a private, interactive terminal.')
  console.log(
    'Open http://localhost:4340 and run npm run account in a private terminal for first-time setup.',
  )
} else {
  const stack = parseEnv(readFileSync(dir + '/.env', 'utf8')).FLOW_STACK || 'flow'
  if (!/^[a-z0-9][a-z0-9-]*$/.test(stack)) throw Error('Invalid Flow container name.')
  const program = `import { ownerCode } from './server/accounts.js'
    import { live } from './server/db.js'
    try { console.log(JSON.stringify(await ownerCode(process.argv[1]==='true',process.argv[2]==='true'))) }
    finally { await live.end() }`
  const result = JSON.parse(
    execFileSync(
      'docker',
      [
        'exec',
        stack + '-app',
        'node',
        '--input-type=module',
        '-e',
        program,
        String(first),
        String(operator),
      ],
      { encoding: 'utf8' },
    ),
  )
  if (result) {
    const setup = result.kind === 'setup'
    console.log(setup ? '\nCreate your Flow workspace' : '\nChoose a new Flow password')
    console.log('Open http://localhost:4340/#home')
    if (!setup) console.log('Choose “Forgot password?” and enter username', result.login)
    console.log(setup ? 'Setup code' : 'Reset code', result.code)
    console.log('Paste the code and choose your password. This private code works once for 15 minutes.')
    console.log('Keep it to yourself. Use Team access to invite employees.')
  } else console.log('Your Flow account is ready. Open http://localhost:4340/#home to sign in.')
}

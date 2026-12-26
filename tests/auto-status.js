// Run after building the local images. Two disposable containers share only a loopback
// network. They have no access to the application volume, real n8n, Gmail, or MiLog.
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
const name = 'ff-test-' + randomUUID()
const pass = randomUUID()
const docker = (args, opts = {}) =>
  execFileSync('docker', args, {
    encoding: 'utf8',
    env: { ...process.env, POSTGRES_PASSWORD: pass, PGPASSWORD: pass },
    ...opts,
  })
const db = docker([
  'run',
  '--rm',
  '--pull=never',
  '-d',
  '--network',
  'none',
  '--name',
  name,
  '--tmpfs',
  '/var/lib/postgresql/data',
  '-e',
  'POSTGRES_PASSWORD',
  'postgres:16-alpine',
]).trim()
try {
  docker([
    'exec',
    db,
    'sh',
    '-c',
    'for i in $(seq 1 30); do if pg_isready -h 127.0.0.1 -U postgres -q; then exit 0; fi; sleep 1; done; exit 1',
  ])
  console.log(
    docker(
      [
        'run',
        '--rm',
        '--pull=never',
        '-i',
        '--network',
        'container:' + db,
        '-e',
        'PGHOST=127.0.0.1',
        '-e',
        'PGDATABASE=postgres',
        '-e',
        'PGUSER=postgres',
        '-e',
        'PGPASSWORD',
        process.env.FLOW_TEST_IMAGE || 'flow-web',
        'node',
        '--input-type=module',
        '-',
      ],
      {
        input: ['status-fixture', 'account-fixture', 'desk-fixture']
          .map((name) => readFileSync(new URL('./' + name + '.js', import.meta.url), 'utf8'))
          .join('\n'),
      },
    ),
  )
} finally {
  docker(['stop', '-t', '3', db])
}

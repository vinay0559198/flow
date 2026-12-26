import { dir } from './private-dir.js'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { parseEnv } from 'node:util'
const env = parseEnv(readFileSync(dir + '/.env', 'utf8'))
const container = 'n8n-local',
  id = env.FLOW_WORKFLOW_ID || 'Flow26Ops',
  stack = env.FLOW_STACK || 'flow',
  network = stack + '_net'
if (!/^[a-z0-9][a-z0-9-]*$/.test(stack)) throw Error('Invalid Docker project name.')
const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8' })
const access = () =>
  execFileSync(process.execPath, ['scripts/password.js', '--first-run'], { stdio: 'inherit' })
const cli = (...args) => docker('exec', container, 'n8n', ...args)
const networks = JSON.parse(
  docker('inspect', container, '--format', '{{json .NetworkSettings.Networks}}'),
)
if (!networks[network]) docker('network', 'connect', network, container)
const installed = cli('list:workflow').includes(id + '|')
if (installed && !process.argv.includes('--replace')) {
  console.log('Already installed. Keeping your n8n edits.')
  access()
  process.exit(0)
}
const credentials = [
  {
    id: 'FFlowHeader2026A',
    name: 'Flow · Private API',
    type: 'httpHeaderAuth',
    data: { name: 'X-Freight-Key', value: env.FLOW_KEY },
  },
  {
    id: 'FFlowReader2026A',
    name: 'Flow · Read-only views',
    type: 'postgres',
    data: {
      host: stack + '-db',
      database: stack,
      user: 'flow_reader',
      password: env.READER_PASSWORD,
      port: 5432,
      ssl: 'disable',
      allowUnauthorizedCerts: false,
      sshTunnel: false,
    },
  },
]
function install(type, data) {
  const path = '/dev/shm/flow-' + randomUUID() + '.json'
  try {
    execFileSync('docker', ['exec', '-i', container, 'sh', '-c', 'umask 077 && cat > ' + path], {
      input: data,
    })
    console.log(cli('import:' + type, '--input=' + path))
  } finally {
    docker('exec', container, 'unlink', path)
  }
}
if (!installed) install('credentials', JSON.stringify(credentials))
const template = JSON.parse(readFileSync('automation/flow.json', 'utf8'))
template.id = id
for (const node of template.nodes) {
  const params = node.parameters
  if (params.url?.startsWith('http://flow-app:4338/'))
    params.url = params.url.replace('http://flow-app:', 'http://' + stack + '-app:')
  if (params.path?.startsWith('flow-v1-')) params.path = params.path.replace('flow-v1-', stack + '-v1-')
}
install('workflow', JSON.stringify(template))
console.log(cli('publish:workflow', '--id=' + id))
access()

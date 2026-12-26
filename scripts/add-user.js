// Provision a named operator locally without exposing an unauthenticated staff registration route.
import { execFileSync } from 'node:child_process'
import { randomBytes, scryptSync } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { dir } from './private-dir.js'
const [login, name] = process.argv.slice(2)
if (
  !process.stdout.isTTY ||
  !/^[a-z0-9][a-z0-9._-]{2,63}$/.test(login || '') ||
  !name?.trim() ||
  name.length > 100 ||
  /[\r\n]/.test(name)
)
  throw Error('In a private terminal, use npm run add-user -- username "Full name"')
const stack = parseEnv(readFileSync(dir + '/.env', 'utf8')).FLOW_STACK || 'flow'
if (!/^[a-z0-9][a-z0-9-]*$/.test(stack)) throw Error('Invalid Docker project name.')
const password = randomBytes(24).toString('base64url'),
  salt = randomBytes(16).toString('hex')
const hash = salt + '.' + scryptSync(password, salt, 32).toString('hex')
const program = `import { live,transaction,one } from './server/db.js'
const data=JSON.parse((await import('node:fs')).readFileSync(0,'utf8'))
try{
await transaction(async c=>{
 await c.query('LOCK TABLE operations.users,sandbox.users IN SHARE ROW EXCLUSIVE MODE')
 if(await one(c,'SELECT id FROM operations.users WHERE login=$1 UNION ALL SELECT id FROM sandbox.users WHERE login=$1',[data.login]))throw Error('Username taken')
 const {id}=await one(c,"INSERT INTO operations.users(name,login,role,password_hash) VALUES ($1,$2,'Operator',$3) RETURNING id",[data.name,data.login,data.hash])
 await c.query("INSERT INTO sandbox.users(id,name,login,role,password_hash) VALUES ($1,$2,$3,'Operator',$4)",[id,data.name,data.login,data.hash])
 await c.query("SELECT setval('sandbox.users_id_seq',(SELECT max(id) FROM sandbox.users))")
})
}finally{await live.end()}`
execFileSync('docker', ['exec', '-i', stack + '-app', 'node', '--input-type=module', '-e', program], {
  input: JSON.stringify({ login, name: name.trim(), hash }),
})
console.log(
  'Username',
  login,
  '\nTemporary display of generated password',
  password,
  '\nSave it privately. Only the salted hash is stored.',
)

import { randomBytes, createHash, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { z } from 'zod'
import { live, one, transaction, workspace } from './db.js'
import { ensure } from './actions.js'

const derive = promisify(scrypt)
const digest = (value) => createHash('sha256').update(value).digest('hex')
const options = { httpOnly: true, sameSite: 'strict', path: '/' }
const name = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[^\x00-\x1f\x7f]+$/, 'Enter a name on one line.')
const login = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9._-]{2,63}$/, 'Use 3 to 64 letters, digits, dots, underscores or hyphens.')
const password = z
  .string()
  .min(12, 'Use at least 12 characters.')
  .max(300)
  .refine((v) => !!v.trim(), 'Choose a password.')
const code = z
  .string()
  .max(60)
  .transform((value) => value.replace(/[\s-]/g, '').toLowerCase())
  .pipe(z.string().regex(/^[0-9a-f]{20}$/, 'Check the code and try again.'))
const credentials = z.object({ login, password, code })
const redeem = z.discriminatedUnion('kind', [
  credentials.extend({ kind: z.literal('setup'), name }).strict(),
  credentials.extend({ kind: z.literal('invite'), name }).strict(),
  credentials.extend({ kind: z.literal('reset') }).strict(),
])

// All account changes span both workspaces. They never go through n8n, email or activity logs.
const accountTx = (fn) => workspace(false, () => transaction(fn))
async function hashPassword(value) {
  const salt = randomBytes(16).toString('hex')
  return salt + '.' + (await derive(value, salt, 32)).toString('hex')
}
async function valid(value, stored) {
  const [salt, key] = (stored || '').split('.')
  const input = await derive(value, salt || 'invalid', 32)
  return /^[0-9a-f]{64}$/.test(key || '') && timingSafeEqual(input, Buffer.from(key, 'hex'))
}
async function issue(c, kind, label, target = null) {
  const value = randomBytes(10).toString('hex')
  await c.query('DELETE FROM access_codes WHERE expires<=now()')
  const row = await one(
    c,
    `INSERT INTO access_codes (kind,label,target,digest,expires)
    VALUES ($1,$2,$3,$4,now()+ CASE WHEN $1='invite' THEN interval '24 hours' ELSE interval '15 minutes' END)
    ON CONFLICT(target) DO UPDATE SET digest=excluded.digest,kind=excluded.kind,label=excluded.label,expires=excluded.expires
    RETURNING id,kind,label,expires`,
    [kind, label, target, digest(value)],
  )
  return { ...row, code: value.toUpperCase().match(/.{5}/g).join('-') }
}

// Only the local Docker administrator can call this helper. No public owner reset endpoint.
export function ownerCode(firstRunOnly = false, legacyOperator = false) {
  return accountTx(async (c) => {
    const u = await one(
      c,
      legacyOperator
        ? "SELECT * FROM users WHERE login='operator' AND role='Operator' FOR UPDATE"
        : "SELECT * FROM users WHERE role='Manager' ORDER BY id LIMIT 1 FOR UPDATE",
    )
    ensure(u, 'No matching local account.', 404)
    if (firstRunOnly && !u.setup_pending) return null
    const result = await issue(c, u.setup_pending ? 'setup' : 'reset', u.name, u.id)
    return { ...result, login: u.setup_pending ? null : u.login }
  })
}
async function access(c, input) {
  const token = await one(
    c,
    `SELECT * FROM access_codes WHERE kind=$1 AND digest=$2 AND expires>clock_timestamp() FOR UPDATE`,
    [input.kind, digest(input.code)],
  )
  ensure(token, 'This code is invalid, expired or already used. Ask for a new code.', 400)
  const hash = await hashPassword(input.password)
  let user
  if (input.kind === 'invite') {
    user = await one(
      c,
      `INSERT INTO users(name,login,password_hash,role) VALUES($1,$2,$3,'Operator') RETURNING id`,
      [input.name, input.login, hash],
    )
    await c.query(
      `INSERT INTO sandbox.users(id,name,login,password_hash,role)
      SELECT id,name,login,password_hash,role FROM operations.users WHERE id=$1`,
      [user.id],
    )
    await c.query("SELECT setval('sandbox.users_id_seq',(SELECT max(id) FROM sandbox.users))")
  } else {
    const setup = input.kind === 'setup'
    user = await one(
      c,
      `UPDATE users SET login=$2,password_hash=$3,name=COALESCE($4,name),setup_pending=false
      WHERE id=$1 AND setup_pending=$5 AND (($5 AND role='Manager') OR (NOT $5 AND login=$2)) RETURNING id`,
      [token.target, input.login, hash, input.name || null, setup],
    )
    ensure(user, 'Check your username and code.', 400)
    const mirrored = await c.query(
      `UPDATE sandbox.users SET login=$2,password_hash=$3,name=COALESCE($4,name),setup_pending=false WHERE id=$1`,
      [user.id, input.login, hash, input.name || null],
    )
    ensure(mirrored.rowCount === 1, 'Workspace account mismatch.', 409)
    await c.query('DELETE FROM sessions WHERE user_id=$1', [user.id])
  }
  await c.query('DELETE FROM access_codes WHERE id=$1', [token.id])
  return user
}

export function accountRoutes(app) {
  const failures = new Map()
  function limit(req) {
    const attempts = (failures.get(req.ip) || []).filter((t) => Date.now() - t < 60000)
    ensure(attempts.length < 10, 'Too many attempts. Try again in one minute.', 429)
    failures.set(req.ip, [...attempts, Date.now()])
  }
  async function signIn(req, res, fn) {
    const sid = randomBytes(32).toString('hex')
    await accountTx(async (c) => {
      const user = await fn(c)
      await c.query('DELETE FROM sessions WHERE id=$1', [digest(req.cookies.ff_session || '')])
      await c.query("INSERT INTO sessions VALUES ($1,$2,now()+interval '14 days')", [
        digest(sid),
        user.id,
      ])
    })
    failures.delete(req.ip)
    res.cookie('ff_session', sid, { ...options, maxAge: 14 * 86400000 })
    res.json({ ok: true })
  }
  app.get('/api/access', async (req, res) => {
    const owner = await one(
      live,
      "SELECT setup_pending FROM users WHERE role='Manager' ORDER BY id LIMIT 1",
    )
    res.json({ setup: !!owner?.setup_pending })
  })
  app.post('/api/access', async (req, res) => {
    limit(req)
    const input = redeem.parse(req.body)
    try {
      await signIn(req, res, (c) => access(c, input))
    } catch (err) {
      ensure(err.code !== '23505', 'That username is taken. Choose a different username.', 409)
      throw err
    }
  })
  app.post('/api/login', async (req, res) => {
    limit(req)
    const input = z
      .object({ login: z.string().trim().toLowerCase().max(80), password: z.string().max(300) })
      .parse(req.body)
    await signIn(req, res, async (c) => {
      const u = await one(c, 'SELECT * FROM users WHERE login=$1 AND NOT setup_pending FOR UPDATE', [
        input.login,
      ])
      ensure(await valid(input.password, u?.password_hash), 'Incorrect username or password.', 401)
      return u
    })
  })
  app.use('/api', async (req, res, next) => {
    const user = await one(
      live,
      `SELECT u.id,u.name,u.login,u.role FROM users u JOIN sessions s ON s.user_id=u.id
      WHERE s.id=$1 AND s.expires>now() AND NOT u.setup_pending`,
      [digest(req.cookies.ff_session || '')],
    )
    ensure(user, 'Sign in to Flow.', 401)
    req.user = user
    workspace(req.headers['x-workspace'] === 'sample', next)
  })
  app.post('/api/logout', async (req, res) => {
    await live.query('DELETE FROM sessions WHERE id=$1', [digest(req.cookies.ff_session || '')])
    res.clearCookie('ff_session', options)
    res.json({ ok: true })
  })
  app.post('/api/account/password', async (req, res) => {
    limit(req)
    const input = z.object({ current: z.string().max(300), password }).parse(req.body)
    await signIn(req, res, async (c) => {
      await c.query('DELETE FROM access_codes WHERE target=$1', [req.user.id])
      const u = await one(c, 'SELECT * FROM users WHERE id=$1 FOR UPDATE', [req.user.id])
      ensure(await valid(input.current, u.password_hash), 'Check your current password.', 400)
      const hash = await hashPassword(input.password)
      for (const schema of ['operations', 'sandbox']) {
        await c.query('UPDATE ' + schema + '.users SET password_hash=$1 WHERE id=$2', [hash, u.id])
      }
      await c.query('DELETE FROM sessions WHERE user_id=$1', [u.id])
      return u
    })
  })
  app.use('/api/team', (req, res, next) => {
    ensure(req.user.role === 'Manager', 'Only the workspace owner can manage access.', 403)
    next()
  })
  app.get('/api/team', async (req, res) => {
    const members = (await live.query('SELECT id,name,login,role FROM users ORDER BY id')).rows
    const codes = (
      await live.query(
        'SELECT id,label,kind,expires FROM access_codes WHERE expires>now() ORDER BY expires',
      )
    ).rows
    res.json({ members, codes })
  })
  app.post('/api/team/invite', async (req, res) => {
    const { label } = z.object({ label: name }).strict().parse(req.body)
    res.json(await accountTx((c) => issue(c, 'invite', label)))
  })
  app.post('/api/team/reset', async (req, res) => {
    const { id } = z.object({ id: z.number().int().positive() }).strict().parse(req.body)
    res.json(
      await accountTx(async (c) => {
        const u = await one(c, "SELECT name FROM users WHERE id=$1 AND role='Operator'", [id])
        ensure(u, 'Select an employee account.', 400)
        return issue(c, 'reset', u.name, id)
      }),
    )
  })
  app.post('/api/team/revoke', async (req, res) => {
    const { id } = z.object({ id: z.number().int().positive() }).strict().parse(req.body)
    await live.query('DELETE FROM access_codes WHERE id=$1', [id])
    res.json({ ok: true })
  })
}

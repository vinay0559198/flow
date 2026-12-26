import { AsyncLocalStorage } from 'node:async_hooks'
import pg from 'pg'
import { readFileSync } from 'node:fs'
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { seed } from './seed.js'

const env = process.env
const context = new AsyncLocalStorage()
export const workspace = (demo, fn) => context.run(!!demo, fn)
export const demo = () => context.getStore() === true
export const delivery = () => !demo() && env.ENABLE_DELIVERY === 'true'
pg.types.setTypeParser(1082, (date) => date)
const connection = (schema) => new pg.Pool({ options: '-c search_path=' + schema, max: 14 })
export const live = connection('operations')
const sandbox = connection('sandbox')
export const pool = () => (demo() ? sandbox : live)
export async function transaction(fn) {
  const c = await pool().connect()
  try {
    await c.query('BEGIN')
    const value = await fn(c)
    await c.query('COMMIT')
    return value
  } catch (error) {
    await c.query('ROLLBACK')
    throw error
  } finally {
    c.release()
  }
}
export const one = async (c, sql, args) => (await c.query(sql, args)).rows[0]
export const all = async (sql, args) => (await pool().query(sql, args)).rows
export const log = (c, actor, event, detail, email = null, shipment = null) =>
  c.query(
    'INSERT INTO activity_logs(user_id,event,detail,email_id,shipment_id) VALUES ($1,$2,$3,$4,$5)',
    [actor, event, detail, email, shipment],
  )
export function valid(password, hash) {
  const [salt, key] = hash.split('.')
  return timingSafeEqual(scryptSync(password, salt, 32), Buffer.from(key, 'hex'))
}
export async function init() {
  for (const key of ['FLOW_KEY', 'ADMIN_PASSWORD', 'STAFF_PASSWORD', 'READER_PASSWORD']) {
    if ((env[key] || '').length < 16) throw Error('Set ' + key + ' in .env (minimum 16 characters)')
  }
  if (delivery() && (!env.SMTP_FROM || !env.SMTP_HOST || !env.SMTP_USER || !env.SMTP_PASSWORD))
    throw Error('Missing SMTP settings')
  for (const schema of ['operations', 'sandbox'])
    await workspace(schema === 'sandbox', () =>
      transaction(async (c) => {
        // Only seed a brand-new workspace. An existing empty one may have been cleared on purpose.
        const firstInstall = demo() && !(await one(c, "SELECT 1 FROM pg_namespace WHERE nspname='sandbox'"))
        await c.query('CREATE SCHEMA IF NOT EXISTS ' + schema)
        await c.query(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'))
        if (!(await one(c, "SELECT 1 FROM pg_roles WHERE rolname='flow_reader'")))
          await c.query('CREATE ROLE flow_reader LOGIN')
        await c.query('ALTER ROLE flow_reader PASSWORD ' + pg.escapeLiteral(env.READER_PASSWORD))
        const staff = [
          ['Flow Manager', 'manager', 'Manager', env.ADMIN_PASSWORD],
          ['Flow Operator', 'operator', 'Operator', env.STAFF_PASSWORD],
        ]
        for (const [name, login, role, pass] of staff) {
          const salt = randomBytes(16).toString('hex')
          const hash = salt + '.' + scryptSync(pass, salt, 32).toString('hex')
          const user = await one(c, 'SELECT * FROM users WHERE login=$1', [login])
          if (user && valid(pass, user.password_hash)) continue
          if (user) await c.query('DELETE FROM sessions WHERE user_id=$1', [user.id])
          await c.query(
            'INSERT INTO users(name,login,role,password_hash) VALUES ($1,$2,$3,$4) ON CONFLICT (login) DO UPDATE SET password_hash=excluded.password_hash',
            [name, login, role, hash],
          )
        }
        if (firstInstall) await seed(c)
      }),
    )
  await transaction(async (c) => {
    await c.query('CREATE SCHEMA IF NOT EXISTS automation')
    await c.query('ALTER ROLE flow_reader SET search_path = automation')
    for (const view of ['flow_queue', 'flow_matches', 'flow_due', 'flow_messages']) {
      await c.query(
        'CREATE OR REPLACE VIEW automation.' +
          view +
          ' AS SELECT false AS demo,* FROM operations.' +
          view +
          ' UNION ALL SELECT true AS demo,* FROM sandbox.' +
          view,
      )
    }
    await c.query('GRANT USAGE ON SCHEMA automation TO flow_reader')
    await c.query('GRANT SELECT ON ALL TABLES IN SCHEMA automation TO flow_reader')
    await c.query('CREATE TABLE IF NOT EXISTS operations.pairing (hash text primary key)')
  })
}

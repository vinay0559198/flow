import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { transaction, live, workspace } from './db.js'
export function secret(file) {
  try {
    return readFileSync('/run/secrets/' + file, 'utf8').trim()
  } catch {
    return ''
  }
}
const field = (...values) =>
  String(values.find((x) => ['number', 'string'].includes(typeof x) && String(x).trim()) ?? '')
    .trim()
    .slice(0, 210)
export function normalizeQuote(row) {
  const reference = field(
    row.reference,
    row.shipment_number,
    row.quote_number,
    row.number,
    row.code,
    row.ref,
  )
  return [
    field(row.id, row.uuid, reference) || createHash('sha256').update(JSON.stringify(row)).digest('hex'),
    reference,
    field(row.name, row.client_name, row.company, row.customer?.name),
    field(row.email, row.customer?.email).toLowerCase(),
    field(row.from_city, row.origin, row.from_country, row.from),
    field(row.to_city, row.destination, row.to_country, row.to),
    field(row.status, row.stage),
    field(row.shipment_type, row.mode),
    field(row.eta, row.arrival_date),
  ]
}
const record =
  "INSERT INTO sync_status(name,checked_at,success,message) VALUES ('milog',now(),$1,$2) ON CONFLICT(name) DO UPDATE SET checked_at=now(),success=excluded.success,message=excluded.message"
export async function listQuotes() {
  const key = secret('milog')
  const res = await fetch('https://portal.milog.org/api/quotes', {
    headers: { Authorization: 'Bearer ' + key },
    redirect: 'error',
    signal: AbortSignal.timeout(20000),
  })
  if (!res.ok) throw Error('MiLog returned HTTP ' + res.status)
  const json = await res.json()
  const rows = Array.isArray(json) ? json : json.quotes || json.data || json.items
  if (!Array.isArray(rows)) throw Error('Unexpected MiLog response')
  return rows
}
let running
export function sync() {
  if (!running)
    running = workspace(false, async () => {
      const key = secret('milog')
      if (!key) return { ok: false, error: 'MiLog is not paired.' }
      try {
        const rows = await listQuotes()
        await transaction(async (c) => {
          for (const r of rows)
            await c.query(
              `INSERT INTO milog_requests(external_id,reference,customer,email,origin,destination,status,mode,eta)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(external_id) DO UPDATE SET
        reference=excluded.reference,customer=excluded.customer,email=excluded.email,origin=excluded.origin,destination=excluded.destination,
        status=excluded.status,mode=excluded.mode,eta=excluded.eta,synced_at=now()`,
              normalizeQuote(r),
            )
          await c.query(record, [true, rows.length + ' requests returned'])
        })
        return { ok: true, count: rows.length }
      } catch (e) {
        const error = e.message.startsWith('MiLog returned')
          ? e.message
          : 'Unable to read MiLog requests'
        await live.query(record, [false, error])
        return { ok: false, error }
      }
    }).finally(() => (running = null))
  return running
}

import { transaction, one, log, workspace } from './db.js'
import { secret, sync, normalizeQuote, listQuotes } from './milog.js'

export function configuredRoutes() {
  try {
    const rules = JSON.parse(process.env.MILOG_ROUTES || '{}')
    return Object.fromEntries(
      Object.entries(rules)
        .filter(
          ([ref, r]) =>
            /^[A-Z0-9-]{3,60}$/.test(ref) &&
            r &&
            typeof r.origin === 'string' &&
            typeof r.destination === 'string' &&
            ['Ocean', 'Road', 'Air', 'Rail'].includes(r.mode) &&
            /^[A-Z]{2}$/.test(r.from) &&
            /^[A-Z]{2}$/.test(r.to) &&
            typeof r.test === 'boolean',
        )
        .map(([ref, { origin, destination, mode, from, to, test }]) => [
          ref,
          { origin, destination, mode, from, to, test },
        ]),
    )
  } catch {
    return {}
  }
}
export function writeConfig() {
  return { enabled: !!secret('milog-writer'), routes: configuredRoutes() }
}
export function eligible(s, rule) {
  return Boolean(
    s &&
    rule &&
    s.source === 'Gmail' &&
    s.direction === 'IN' &&
    s.sender === s.email &&
    s.subject
      .toUpperCase()
      .split(/[^A-Z0-9_-]+/)
      .includes(s.reference) &&
    s.origin === rule.origin &&
    s.destination === rule.destination &&
    s.mode === rule.mode &&
    ['Ocean', 'Road', 'Air', 'Rail'].includes(s.mode),
  )
}
export function toQuote(s, r) {
  if (!eligible(s, r)) throw Error('Sender, reference or route mismatch')
  return requestFields(s, r)
}
export function requestFields(s, r) {
  const label = (r.test ? 'TEST · ' : '') + s.reference
  return {
    name: s.customer + ' [' + label + ']',
    email: s.email,
    from_country: r.from,
    to_country: r.to,
    from_city: s.origin,
    to_city: s.destination,
    shipment_type: { Ocean: 'sea', Air: 'air', Rail: 'rail', Road: 'auto' }[s.mode],
    message:
      label +
      ' · ' +
      s.origin +
      ' → ' +
      s.destination +
      ' · ' +
      s.mode +
      (r.test ? ' · Integration test only. No booking or quotation required.' : ''),
  }
}
const err = (error, status = 409) => ({ error, status })
export function findExisting(rows, s, body) {
  const found = rows.filter((row) => {
    const [, ref, name, email] = normalizeQuote(row)
    return (
      email === s.email && (ref === s.reference || name === body.name || row.message === body.message)
    )
  })
  if (found.length > 1) throw Error('Ambiguous match')
  return found.length ? normalizeQuote(found[0])[0] : null
}
export async function createOrFind(
  s,
  body,
  read = listQuotes,
  post = fetch,
  key = secret('milog-writer'),
) {
  let existing
  try {
    existing = findExisting(await read(), s, body)
  } catch {
    return {
      state: 'REJECTED',
      detail: 'Unable to verify existing MiLog requests. Nothing was submitted.',
    }
  }
  if (existing)
    return { state: 'LINKED', external_id: existing, detail: 'Matched existing MiLog request' }
  try {
    // No automatic POST retries. On a lost response the request might already exist.
    const response = await post('https://portal.milog.org/api/quotes', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20000),
      redirect: 'error',
    })
    if ([400, 401, 403, 404, 405, 422].includes(response.status)) {
      const data = await response.json().catch(() => ({}))
      const hint = String(data.detail || data.error || '')
        .replace(/mk_[A-Za-z0-9_-]+/g, '[private]')
        .slice(0, 180)
      return {
        state: 'REJECTED',
        detail: 'MiLog rejected the request (HTTP ' + response.status + '). ' + hint,
      }
    }
    if (response.ok) {
      const result = await response.json().catch(() => null)
      const id =
        result?.id || result?.quote_id || result?.quote?.id || result?.data?.id || result?.lead_id
      // An accepted submission can create a CRM contact before a quote is visible.
      // Retain the ID to prevent a second POST. Only the quote list confirms registration.
      if (id) return { state: 'LINKED', external_id: String(id), detail: 'Submitted to MiLog' }
    }
  } catch {}
  try {
    const id = findExisting(await read(), s, body)
    if (id) return { state: 'LINKED', external_id: id, detail: 'Verified request in MiLog' }
  } catch {}
  return {
    state: 'CHECK_REQUIRED',
    detail: 'Check the MiLog register before retrying. Creation could not be confirmed.',
  }
}

async function run(id) {
  const entry = await transaction(async (c) => {
    const j = await one(
      c,
      `SELECT j.*,u.role FROM jobs j JOIN users u ON u.id=j.actor WHERE j.id=$1
     AND j.kind='milogCreate' AND j.created_at>now()-interval '10 minutes' FOR UPDATE OF j`,
      [id],
    )
    if (!j) return { result: err('No active MiLog job', 404) }
    if (j.result) return { result: j.result }
    const finish = async (result) => {
      await c.query('UPDATE jobs SET result=$1 WHERE id=$2', [result, id])
      return { result }
    }
    if (j.role !== 'Manager') return finish(err('Manager required.', 403))
    const s = await one(
      c,
      `SELECT s.id,s.reference,s.origin,s.destination,s.mode,c.name AS customer,c.email,
    e.sender,e.source,e.direction,e.subject,e.id AS email_id,a.category
    FROM emails e JOIN email_classifications a ON a.email_id=e.id
    JOIN shipments s ON e.shipment_id=s.id JOIN customers c ON c.id=s.customer_id
    WHERE e.id=$1 AND a.reference=s.reference FOR UPDATE OF s`,
      [j.input.id],
    )
    const config = writeConfig()
    const rule = config.routes[s?.reference]
    if (!config.enabled || !eligible(s, rule))
      return finish(err('This email is outside the configured MiLog routes.', 403))
    const link = await one(c, 'SELECT * FROM milog_links WHERE shipment_id=$1', [s.id])
    if (link?.state === 'LINKED') {
      if (link.email_id !== s.email_id) {
        await c.query('UPDATE milog_links SET email_id=$1,updated_at=now() WHERE shipment_id=$2', [
          s.email_id,
          s.id,
        ])
        await log(c, null, 'MiLog email linked', s.reference, s.email_id, s.id)
      }
      return finish({ linked: true, existing: true, external_id: link.external_id })
    }
    if (link && (link.state !== 'REJECTED' || j.input.automatic)) return finish(err(link.detail))
    if (j.input.automatic && !['Quotation Inquiry', 'Booking Request'].includes(s.category))
      return finish({ skipped: true })
    await c.query(
      `INSERT INTO milog_links(shipment_id,email_id,state,detail) VALUES ($1,$2,'CREATING','Creating MiLog request')
     ON CONFLICT(shipment_id) DO UPDATE SET state='CREATING',email_id=excluded.email_id,detail=excluded.detail,updated_at=now()`,
      [s.id, s.email_id],
    )
    return { s, body: toQuote(s, rule), actor: j.actor }
  })
  if (entry.result) {
    if (entry.result.linked) await sync()
    return entry.result
  }
  const { s, body, actor } = entry
  const outcome = await createOrFind(s, body)
  const result =
    outcome.state === 'LINKED' ? { linked: true, external_id: outcome.external_id } : err(outcome.detail)
  await transaction(async (c) => {
    await c.query(
      'UPDATE milog_links SET state=$1,detail=$2,external_id=$3,updated_at=now() WHERE shipment_id=$4',
      [outcome.state, outcome.detail, outcome.external_id, s.id],
    )
    await c.query('UPDATE jobs SET result=$1 WHERE id=$2', [result, id])
    await log(
      c,
      actor,
      result.linked ? 'MiLog request linked' : 'MiLog review needed',
      s.reference + ' · ' + outcome.detail,
      s.email_id,
      s.id,
    )
  })
  if (result.linked) await sync()
  return result
}
export const pushRequest = (id) => workspace(false, () => run(id))

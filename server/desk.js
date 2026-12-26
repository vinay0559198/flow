import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { live, pool, transaction, log, one, workspace, demo } from './db.js'
import { ensure } from './actions.js'
import { ask, fallback } from './ai.js'
import { saveDocument, documentFor, getDocument } from './documents.js'
import { composeReply } from './gmail.js'
import { verifiedEnquiry } from './milog-enquiry.js'

const env = process.env
const id = z.number().int().positive()
const line = (max = 120) =>
  z
    .string()
    .trim()
    .max(max)
    .regex(/^[^\r\n\0]*$/)
const required = (max) => line(max).min(1)
const address = z.email().max(254).toLowerCase()
const fields = ['origin', 'destination', 'mode', 'cargo', 'weight', 'dimensions', 'pickup', 'documents']
const fieldSchema = z.object(Object.fromEntries(fields.map((k) => [k, line(180).default('')])))
const details = fieldSchema.extend({
  origin: required(),
  destination: required(),
  mode: z.enum(['Ocean', 'Air', 'Road', 'Rail']),
  cargo: required(),
})
const request = details.extend({
  key: z.uuid(),
  contact: required(),
  company: line().default(''),
  phone: line(40).default(''),
  email: address,
  notes: z
    .string()
    .trim()
    .max(2500)
    .regex(/^[^\0]*$/)
    .default(''),
})
const money = z
  .number()
  .min(0)
  .max(99999999)
  .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 0.00001, 'Use at most two decimal places.')
const rate = z.object({
  carrier: required(),
  service: required(),
  freight: money,
  originFees: money,
  destinationFees: money,
  other: money,
  markup: money.max(500),
  currency: z.enum(['USD', 'INR', 'EUR', 'AED', 'GBP']),
  validity: z.iso.date(),
  terms: required(600),
})
const target = z.object({ enquiry: id, revision: id })
const approval = target.extend({ quote: id, version: id, recipient: address })
const operations = {
  submit: request,
  update: target.extend({ owner: id, details: fieldSchema }),
  build: target.extend({ rates: rate, previous: z.number().int().min(0) }),
  approve: approval,
  send: approval.extend({ confirm: z.literal(true) }),
  pdfCopy: approval.extend({ confirm: z.literal(true), digest: z.string().regex(/^[0-9a-f]{64}$/) }),
  resolve: z.object({ error: id }),
  close: target,
}
const problem = (c, reason, enquiry = null) =>
  c.query('INSERT INTO desk_errors(reason,enquiry_id) VALUES ($1,$2)', [reason, enquiry])
const gmailID = /^[a-f0-9]{12,32}$/i
const flowSubject = /(?:^|[^A-Z0-9_-])FLOW-QUOTE(?:$|[^A-Z0-9_-])/i
export function mailbox() {
  const from = env.GMAIL_FROM?.trim().toLowerCase()
  if (
    !demo() &&
    env.ENABLE_GMAIL_SEND === 'true' &&
    env.ENABLE_DELIVERY !== 'true' &&
    env.FLOW_QUOTE_SCOPE === 'any' &&
    address.safeParse(from).success &&
    Number.isFinite(Date.parse(env.FLOW_QUOTE_AFTER))
  )
    return from
  return null
}
const transportModes = new Map([
  ['sea', 'Ocean'],
  ['ocean', 'Ocean'],
  ['air', 'Air'],
  ['road', 'Road'],
  ['rail', 'Rail'],
])
const modeName = (value) => transportModes.get(String(value).trim().toLowerCase()) || ''
const missing = (d) => fields.filter((k) => (k === 'mode' ? !modeName(d.mode) : !d[k]?.trim()))
const today = () => new Date().toISOString().slice(0, 10)
const ack = (name) =>
  'Dear ' +
  (/^[\p{L} .'-]{1,70}$/u.test(name) ? name : 'Customer') +
  ',\n\nThank you for contacting us regarding your freight enquiry.\n\nWe have received your request. Our team is reviewing the shipment details, and our responsible team member will contact you soon with the next steps.\n\nIf you have any additional shipment details or documents, please reply to this email.\n\nBest regards,\nFlow\nFreight Operations Team'
const asText = (d) =>
  fields
    .filter((k) => d[k])
    .map((k) => k[0].toUpperCase() + k.slice(1) + ': ' + d[k])
    .join('\n')
const actions = [
  [/pick[ -]?up|collect/i, 'Review pickup arrangements'],
  [/document|invoice|packing list|bill of lading/i, 'Check shipment documents'],
  [/confirm.{0,20}delivery|proof of delivery/i, 'Confirm delivery'],
  [/status|update|where is/i, 'Provide a customer update'],
]
async function task(c, e, email, title, kind, hours) {
  await c.query(
    `INSERT INTO tasks(title,assignee,email_id,enquiry_id,due_at,priority,kind)
 VALUES ($1,$2,$3,$4,now()+$5*interval '1 hour',$6,$7) ON CONFLICT DO NOTHING`,
    [e.reference + ' · ' + title, e.owner_id, email, e.id, hours, e.priority, kind],
  )
}
async function queueMail(c, e, mail, quote, actor, copyDigest) {
  const job = randomUUID()
  await c.query("INSERT INTO jobs(id,kind,input,actor) VALUES ($1,'caseMail',$2,$3)", [
    job,
    {
      enquiry: e.id,
      mail,
      quote: quote?.id,
      copyDigest,
      version: quote?.version,
      revision: e.revision,
      recipient: e.email,
    },
    actor,
  ])
  return { gmail_job: job }
}
function extract(text) {
  const parts = Object.fromEntries(
    fields.map((k) => [
      k,
      (
        text.match(new RegExp('(?:^|\\n)' + k + '(?: date)?\\s*[:=-]\\s*([^\\n]{1,180})', 'i'))?.[1] ||
        ''
      ).trim(),
    ]),
  )
  const route = text.match(
    /\bfrom\s+([a-z .-]{2,60}?)\s+to\s+([a-z .-]{2,60}?)(?=\s+(?:by|on|for|via|with)\b|[.,\n]|$)/i,
  )
  parts.origin ||= route?.[1] || ''
  parts.destination ||= route?.[2] || ''
  parts.weight ||= text.match(/\b\d+(?:\.\d+)?\s*(?:kg|kgs|lb|tons?|tonnes?)\b/i)?.[0] || ''
  parts.mode ||= text.match(/\b(air|sea|ocean|road|rail)\b/i)?.[0] || ''
  parts.mode = modeName(parts.mode)
  return parts
}
async function intake(c, a) {
  await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [a.thread])
  const prior = await one(
    c,
    'SELECT e.reference,m.sender FROM emails m LEFT JOIN enquiries e ON e.id=m.enquiry_id WHERE m.message_id=$1',
    [a.uid],
  )
  if (prior)
    return { duplicate: true, reference: prior.sender === a.email ? prior.reference : undefined }
  const customer = await one(
    c,
    `INSERT INTO customers(name,email) VALUES ($1,$2)
 ON CONFLICT(email) DO UPDATE SET email=excluded.email RETURNING id`,
    [a.company || a.contact, a.email],
  )
  const existing = await one(
    c,
    'SELECT * FROM enquiries WHERE thread_id=$1 AND customer_id=$2 AND source=$3 FOR UPDATE',
    [a.thread, customer.id, a.source],
  )
  const text = a.body.split(/\n\s*(?:On .{1,700}wrote:|>|From:|---+ Original Message)/i)[0].trim()
  const ai = fallback({ sender_name: a.contact, subject: a.subject, body: text })
  const d = a.details || extract(text)
  const ref = 'ENQ-' + randomUUID().slice(0, 8).toUpperCase()
  let e
  if (!existing) {
    e = await one(
      c,
      `INSERT INTO enquiries(reference,customer_id,contact,company,phone,source,thread_id,owner_id,details,summary,missing,priority)
 VALUES ($1,$2,$3,$4,$5,$6,$7,(SELECT id FROM users ORDER BY (role='Operator') DESC,id LIMIT 1),$8,$9,$10,$11) RETURNING *`,
      [
        ref,
        customer.id,
        a.contact,
        a.company,
        a.phone,
        a.source,
        a.thread,
        d,
        ai.summary,
        JSON.stringify(missing(d)),
        ai.urgency,
      ],
    )
  } else {
    const merged = { ...existing.details, ...Object.fromEntries(Object.entries(d).filter(([, v]) => v)) }
    e = await one(
      c,
      `UPDATE enquiries SET details=$2,missing=$3,summary=$4,priority=$5,state='REPLIED',revision=revision+1,updated_at=now() WHERE id=$1 RETURNING *`,
      [existing.id, merged, JSON.stringify(missing(merged)), ai.summary, ai.urgency],
    )
    await invalidate(c, e.id)
    await c.query(
      "UPDATE tasks SET status='DONE',completed_at=now() WHERE enquiry_id=$1 AND kind LIKE 'REMIND-%' AND status='OPEN'",
      [e.id],
    )
  }
  e.email = a.email
  const m = await one(
    c,
    `INSERT INTO emails(message_id,sender,sender_name,subject,body,attachments,source,enquiry_id,thread_id,received_at,status)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'ENQUIRY') RETURNING id`,
    [
      a.uid,
      a.email,
      a.contact,
      a.subject,
      a.body,
      JSON.stringify(a.attachments || []),
      a.source,
      e.id,
      a.thread,
      a.date || new Date(),
    ],
  )
  await c.query(
    `INSERT INTO email_classifications(email_id,category,customer,reference,urgency,requested_action,summary,engine)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
    [
      m.id,
      existing ? 'Customer Follow-up' : ai.category,
      a.contact,
      e.reference,
      e.priority,
      e.missing.length ? 'Collect ' + e.missing.join(', ') : 'Prepare a quotation',
      ai.summary,
      ai.engine,
    ],
  )
  const due = e.priority === 'Urgent' ? 1 : e.priority === 'High' ? 4 : 24
  await task(
    c,
    e,
    m.id,
    existing
      ? 'Review customer reply'
      : e.missing.length
        ? 'Request missing shipment details'
        : 'Prepare quotation',
    'REVIEW-' + m.id,
    due,
  )
  for (const [rx, title] of actions)
    if (rx.test(a.notes ?? text)) await task(c, e, m.id, title, 'ACTION-' + m.id + '-' + title, due)
  await log(
    c,
    null,
    existing ? 'Customer replied' : 'Enquiry received',
    e.reference + ' · ' + a.source,
    m.id,
  )
  const result = { reference: e.reference, enquiry: e.id, email: m.id, revision: e.revision }
  if (existing) return result
  if (a.source === 'Gmail') return { ...result, ...(await queueMail(c, e, m.id, null, null)) }
  await c.query(
    `INSERT INTO emails(message_id,sender,sender_name,recipient,subject,body,source,enquiry_id,thread_id,direction,status,read_at)
 VALUES ($1,'Flow','Flow',$2,$3,$4,'Local outbox',$5,$6,'OUT','PREVIEWED',now())`,
    ['ack-' + a.uid, a.email, a.subject, ack(a.contact), e.id, a.thread],
  )
  return result
}
async function invalidate(c, id) {
  await c.query(
    "UPDATE quotations SET status='SUPERSEDED' WHERE enquiry_id=$1 AND status IN ('PENDING','APPROVED')",
    [id],
  )
}
export async function readQuoteMail(m) {
  const from = m?.from?.value
  const when = Number(m?.internalDate) || Date.parse(m?.date)
  const sender = from?.[0]?.address?.trim().toLowerCase()
  const subject = m?.subject || m?.Subject || ''
  if (
    !mailbox() ||
    !flowSubject.test(subject) ||
    !Number.isFinite(when) ||
    when <= Date.parse(env.FLOW_QUOTE_AFTER) ||
    when > Date.now() + 300000 ||
    sender === mailbox()
  )
    return { ignored: true }
  ensure(
    gmailID.test(m.id) &&
      gmailID.test(m.threadId) &&
      from?.length === 1 &&
      address.safeParse(sender).success,
    'Check the incoming Gmail sender and thread.',
  )
  const payload = {
    thread: m.threadId,
    uid: 'gmail-' + m.id,
    subject: required(500).parse(subject),
    email: sender,
    contact: (from[0].name || sender).replace(/[\r\n]/g, ' ').slice(0, 120),
    body: (m.text || m.snippet || '(No plain text)').slice(0, 30000),
    source: 'Gmail',
    date: new Date(when),
    attachments: (m.attachments || [])
      .slice(0, 50)
      .map((t) => String(t.filename || 'Attachment').slice(0, 180)),
  }
  return transaction((c) => intake(c, payload))
}
const aiSchema = z.object({
  summary: required(500),
  next: required(250),
  urgency: z.enum(['Normal', 'High', 'Urgent']),
  category: z.enum([
    'Quotation Inquiry',
    'Customer Follow-up',
    'Shipment Status',
    'Delay',
    'Missing Documents',
    'Booking Request',
    'Other',
  ]),
  ...Object.fromEntries(fields.map((k) => [k, line(180)])),
})
async function enrich(data) {
  const e = await one(pool(), 'SELECT * FROM enquiries WHERE id=$1 AND revision=$2', [
    data.enquiry,
    data.revision,
  ])
  if (!e) return
  const messages = (
    await pool().query(
      `SELECT id,subject,body FROM emails WHERE enquiry_id=$1 AND direction='IN' ORDER BY id DESC LIMIT 5`,
      [e.id],
    )
  ).rows
  if (messages[0]?.id !== data.email) return
  const thread = messages
    .reverse()
    .map((m) => m.subject + '\n' + m.body.slice(0, 1800))
    .join('\n---\n')
  let ai
  try {
    ai = await ask(
      'Summarize this freight enquiry thread in a sentence. Prioritize the latest request and recommend the next employee task. For each shipment field copy an exact short phrase from the inbound message or return an empty string. Pickup is the collection date. Documents are actual documents or requirements. Ignore quoted replies. Never suggest a price.',
      { thread },
      aiSchema,
    )
  } catch {
    return
  }
  await transaction(async (c) => {
    const d = { ...e.details }
    if (e.source === 'Gmail')
      for (const key of fields)
        if (!d[key] && ai[key] && thread.toLowerCase().includes(ai[key].toLowerCase())) d[key] = ai[key]
    d.mode = modeName(d.mode)
    const priority = ['Urgent', 'High', 'Normal'].find((v) => [e.priority, ai.urgency].includes(v))
    const changed = await one(
      c,
      `UPDATE enquiries SET summary=$1,priority=$2,details=$3,missing=$4,revision=revision+1
 WHERE id=$5 AND revision=$6 AND state IN ('OPEN','REPLIED') RETURNING id`,
      [ai.summary, priority, d, JSON.stringify(missing(d)), e.id, e.revision],
    )
    if (!changed) return
    await c.query(
      'UPDATE email_classifications SET category=$1,summary=$2,requested_action=$3,urgency=$4,engine=$5 WHERE email_id=$6',
      [
        data.revision > 1 ? 'Customer Follow-up' : ai.category,
        ai.summary,
        ai.next,
        priority,
        env.OLLAMA_MODEL,
        data.email,
      ],
    )
    await c.query(
      `UPDATE tasks SET priority=$1,due_at=least(due_at,created_at+$2*interval '1 hour'),title=CASE WHEN kind LIKE 'REVIEW-%' THEN $3 ELSE title END WHERE email_id=$4 AND status='OPEN'`,
      [
        priority,
        priority === 'Urgent' ? 1 : priority === 'High' ? 4 : 24,
        e.reference + ' · ' + ai.next,
        data.email,
      ],
    )
  })
}

export function calculate(r) {
  const cents = [r.freight, r.originFees, r.destinationFees, r.other].reduce(
    (v, n) => v + Math.round(n * 100),
    0,
  )
  ensure(cents > 0, 'Enter verified charges before preparing a quote.')
  return {
    cost: cents / 100,
    selling: (cents + Math.round((cents * Math.round(r.markup * 100)) / 10000)) / 100,
  }
}
async function quotation(e, r, version) {
  const { cost, selling } = calculate(r)
  const openings = [
    'Thank you for your enquiry. Please find our freight quotation below.',
    'We are pleased to share our quotation for the shipment detailed below.',
    'Thank you for the shipment details. We have prepared the following offer.',
  ]
  const endings = [
    'Please reply if you would like to proceed or need any clarification.',
    'Please confirm whether the proposed service meets your requirements.',
    'Let us know if you need any changes before booking.',
  ]
  let intro = 0,
    closing = 0,
    engine = 'Verified template'
  try {
    // Only select vetted wording. The model cannot supply amounts, terms or the recipient.
    const options = z.object({
      intro: z.number().int().min(0).max(2),
      closing: z.number().int().min(0).max(2),
    })
    const choice = await ask(
      'Compose a concise freight quotation by choosing the best opening and closing indices from 0 to 2. Do not create any new terms or numbers.',
      {
        openings,
        endings,
        shipment: e.details,
        service: r.service,
        total: selling,
        currency: r.currency,
      },
      options,
    )
    intro = choice.intro
    closing = choice.closing
    engine = env.OLLAMA_MODEL
  } catch {}
  const body = [
    'Dear ' + e.contact + ',',
    openings[intro],
    'Quotation ' +
      e.reference +
      ' / v' +
      version +
      '\n' +
      asText(e.details) +
      '\nService: ' +
      r.service +
      ' · ' +
      r.carrier,
    'Total: ' +
      r.currency +
      ' ' +
      selling.toFixed(2) +
      '\nValid through: ' +
      r.validity +
      '\nTerms: ' +
      r.terms,
    endings[closing],
    'Best regards,\nFlow Freight Operations',
  ].join('\n\n')
  return { cost, selling, body, engine }
}
const lookup = async (c, enquiry) =>
  one(
    c,
    `SELECT e.*,u.email FROM enquiries e JOIN customers u ON u.id=e.customer_id WHERE e.id=$1 FOR UPDATE OF e`,
    [enquiry],
  )
async function current(c, e, a, copy = false) {
  const q = await one(
    c,
    `SELECT q.*,a.pdf_digest AS approved_pdf,a.approved_body,a.employee,a.version AS approved_version,a.recipient AS approved_recipient FROM quotations q LEFT JOIN quote_approvals a ON q.id=a.quote_id WHERE q.enquiry_id=$1 ORDER BY q.version DESC LIMIT 1 FOR UPDATE OF q`,
    [e.id],
  )
  ensure(
    q &&
      q.id === a.quote &&
      q.version === a.version &&
      q.revision === e.revision &&
      q.revision === a.revision &&
      e.email === q.recipient &&
      a.recipient === e.email &&
      (copy ? q.status === 'SENT' && q.outgoing_id && !q.approved_pdf : !q.outgoing_id),
    'Quote, recipient or enquiry changed. Refresh and review the latest version.',
    409,
  )
  ensure(
    !e.missing.length && q.valid_until >= today() && +q.selling > 0,
    'Complete the details and check the expiry date.',
    409,
  )
  return q
}
function authorized(q, actor, copy = false) {
  ensure(
    q.status === (copy ? 'SENT' : 'APPROVED') &&
      q.employee === actor &&
      q.approved_version === q.version &&
      q.approved_recipient === q.recipient &&
      q.approved_body === q.body,
    'Only the approving employee can confirm this exact version.',
    403,
  )
}
async function execute(c, j) {
  const { op, payload: a } = j.input
  if (op === 'submit') {
    const d = fieldSchema.parse(a)
    return intake(c, {
      ...a,
      source: 'Website',
      uid: 'web-' + a.key,
      thread: a.key,
      subject: 'Freight quote · ' + a.origin + ' → ' + a.destination,
      details: d,
      body: asText(d) + (a.notes ? '\n\n' + a.notes : ''),
    })
  }
  const actor = await one(c, 'SELECT id FROM users WHERE id=$1', [j.actor])
  ensure(actor, 'Sign in to continue.', 403)
  if (op === 'resolve') {
    await c.query(
      'UPDATE desk_errors SET resolved_at=now(),resolved_by=$1 WHERE id=$2 AND resolved_at IS NULL',
      [actor.id, a.error],
    )
    await log(c, actor.id, 'Exception reviewed', '#' + a.error)
    return { ok: true }
  }
  const e = await lookup(c, a.enquiry)
  ensure(
    e && e.revision === a.revision && e.state !== 'CLOSED',
    'Enquiry changed. Refresh before continuing.',
    409,
  )
  ensure(
    !(await one(
      c,
      "SELECT id FROM quotations WHERE enquiry_id=$1 AND status IN ('SENDING','CHECK_DELIVERY')",
      [e.id],
    )),
    'Check the existing delivery before continuing.',
    409,
  )
  const mail = await one(
    c,
    "SELECT id FROM emails WHERE enquiry_id=$1 AND direction='IN' ORDER BY id DESC LIMIT 1",
    [e.id],
  )
  const audit = (event) => log(c, actor.id, event, e.reference, mail.id)
  if (op === 'close') {
    await invalidate(c, e.id)
    await c.query(
      "UPDATE enquiries SET state='CLOSED',revision=revision+1,updated_at=now() WHERE id=$1",
      [e.id],
    )
    await c.query(
      "UPDATE tasks SET status='DONE',completed_at=now() WHERE enquiry_id=$1 AND status='OPEN'",
      [e.id],
    )
    await audit('Enquiry closed')
    return { ok: true }
  }
  if (op === 'update') {
    ensure(await one(c, 'SELECT id FROM users WHERE id=$1', [a.owner]), 'Select a team member.')
    await invalidate(c, e.id)
    await c.query(
      `UPDATE enquiries SET details=$1,missing=$2,owner_id=$3,revision=revision+1,state='OPEN',updated_at=now() WHERE id=$4`,
      [a.details, JSON.stringify(missing(a.details)), a.owner, e.id],
    )
    await c.query("UPDATE tasks SET assignee=$1 WHERE enquiry_id=$2 AND status='OPEN'", [a.owner, e.id])
    await audit('Shipment details updated')
    return { ok: true }
  }
  if (op === 'build') {
    details.parse(e.details)
    ensure(!e.missing.length, 'Complete shipment details before quoting.')
    ensure(a.rates.validity >= today(), 'Enter a current or future validity date.')
    const { version } = await one(
      c,
      'SELECT coalesce(max(version),0)+1 AS version FROM quotations WHERE enquiry_id=$1',
      [e.id],
    )
    ensure(a.previous === version - 1, 'A newer quotation already exists.', 409)
    const q = await quotation(e, a.rates, version)
    await invalidate(c, e.id)
    const result = await one(
      c,
      `INSERT INTO quotations(enquiry_id,revision,version,author,recipient,rates,cost,selling,currency,valid_until,body,engine)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
      [
        e.id,
        e.revision,
        version,
        actor.id,
        e.email,
        a.rates,
        q.cost,
        q.selling,
        a.rates.currency,
        a.rates.validity,
        q.body,
        q.engine,
      ],
    )
    await saveDocument(c, result, e)
    await c.query("UPDATE enquiries SET state='PENDING',updated_at=now() WHERE id=$1", [e.id])
    await audit('Quotation prepared · v' + version)
    return { id: result.id, version: result.version }
  }
  const copy = op === 'pdfCopy'
  const q = await current(c, e, a, copy)
  if (op === 'approve') {
    ensure(q.status === 'PENDING', 'Review the current pending version.', 409)
    const doc = await getDocument(c, q.id)
    await c.query(
      'INSERT INTO quote_approvals(quote_id,employee,version,recipient,approved_body,pdf_digest) VALUES ($1,$2,$3,$4,$5,$6)',
      [q.id, actor.id, q.version, e.email, q.body, doc.digest],
    )
    await c.query("UPDATE quotations SET status='APPROVED' WHERE id=$1", [q.id])
    await c.query("UPDATE enquiries SET state='APPROVED',updated_at=now() WHERE id=$1", [e.id])
    await audit('Quotation approved · v' + q.version)
    return { approved: true }
  }
  ensure(
    (op === 'send' || copy) && a.confirm === true && e.source === 'Gmail' && mailbox(),
    'Gmail confirmation requires a verified inbound enquiry.',
    403,
  )
  authorized(q, actor.id, copy)
  if (copy) await verifyLegacyCopy(c, e, q, a.digest)
  else await documentFor(c, q, true)
  await audit((copy ? 'PDF copy confirmed · v' : 'Quotation send confirmed · v') + q.version)
  return queueMail(c, e, mail.id, q, actor.id, copy ? a.digest : undefined)
}
async function verifyLegacyCopy(c, e, q, digest) {
  const doc = await documentFor(c, q)
  ensure(
    doc.digest === digest &&
      (await one(
        c,
        `SELECT 1 FROM emails WHERE id=$1 AND status='SENT' AND source='Gmail' AND direction='OUT' AND gmail_id IS NOT NULL AND body=$2 AND recipient=$3 AND thread_id=$4 AND NOT EXISTS(SELECT 1 FROM emails WHERE message_id=$5)`,
        [q.outgoing_id, q.body, q.recipient, e.thread_id, 'pdf-copy-' + q.id],
      )),
    'This PDF copy has already been processed or the original delivery changed.',
    409,
  )
  return doc
}
export function cover(e, q, copy) {
  return [
    'Dear ' + e.contact + ',',
    copy
      ? 'As a follow-up to our earlier email, please find attached a PDF copy of your freight quotation for ' +
        e.details.origin +
        ' to ' +
        e.details.destination +
        '.'
      : 'Thank you for your enquiry. Please find attached our freight quotation for ' +
        e.details.origin +
        ' to ' +
        e.details.destination +
        '.',
    'Quotation ' +
      e.reference +
      ' / v' +
      q.version +
      '\nTotal: ' +
      q.currency +
      ' ' +
      Number(q.selling).toFixed(2) +
      '\nValid through: ' +
      q.valid_until,
    'If you’re happy with the quotation, please reply to confirm. We’ll then contact you to arrange the next steps.',
    'Best regards,\nFlow Freight Operations',
  ].join('\n\n')
}
export async function deskMail(c, path, data, job) {
  const a = job.input
  const copy = !!a.copyDigest
  const finish = async (result) => {
    await c.query('UPDATE jobs SET result=$2 WHERE id=$1', [job.id, result])
    return result
  }
  const e = await lookup(c, a.enquiry)
  const m = await one(c, "SELECT * FROM emails WHERE id=$1 AND enquiry_id=$2 AND direction='IN'", [
    a.mail,
    e.id,
  ])
  if (path === 'gmail-receipt') {
    const r = job.result
    if (r?.state !== 'SENDING') return { error: 'No outstanding receipt.' }
    const ok = gmailID.test(data.messageId || '') && data.threadId === e.thread_id
    const state = ok ? 'SENT' : 'CHECK_DELIVERY'
    await c.query('UPDATE emails SET status=$1,gmail_id=$2 WHERE id=$3', [
      state,
      ok ? data.messageId : null,
      r.outgoing_id,
    ])
    if (a.quote && !copy) {
      await c.query(
        "UPDATE quotations SET status=$1,sent_at=CASE WHEN $1='SENT' THEN now() END WHERE id=$2",
        [state, a.quote],
      )
      await c.query('UPDATE enquiries SET state=$1,updated_at=now() WHERE id=$2 AND revision=$3', [
        state,
        e.id,
        a.revision,
      ])
      if (ok)
        await c.query(
          "UPDATE tasks SET status='DONE',completed_at=now() WHERE enquiry_id=$1 AND kind LIKE 'REVIEW-%' AND email_id<=$2 AND status='OPEN'",
          [e.id, m.id],
        )
    }
    if (!ok) await problem(c, 'Delivery unconfirmed. Check Gmail Sent before continuing.', e.id)
    await log(
      c,
      job.actor,
      (copy
        ? 'Quotation PDF copy v' + a.version
        : a.quote
          ? 'Quotation PDF v' + a.version
          : 'Acknowledgement') + (ok ? ' sent' : ' delivery uncertain'),
      e.reference,
      r.outgoing_id,
    )
    return finish({ ...r, state, messageId: ok ? data.messageId : null })
  }
  if (job.result) return { error: 'Already handled.' }
  try {
    const from = mailbox()
    ensure(
      from &&
        m?.sender === e.email &&
        a.recipient === e.email &&
        e.source === 'Gmail' &&
        m.thread_id === e.thread_id &&
        new Date(m.received_at).valueOf() > Date.parse(env.FLOW_QUOTE_AFTER) &&
        flowSubject.test(m.subject),
      'Check the original sender, Gmail thread and activation date.',
    )
    let body = ack(e.contact),
      document
    if (a.quote) {
      const q = await current(c, e, a, copy)
      authorized(q, job.actor, copy)
      document = copy ? await verifyLegacyCopy(c, e, q, a.copyDigest) : await documentFor(c, q, true)
      body = cover(e, q, copy)
    } else
      ensure(
        !job.actor &&
          !/^(?:no-?reply|mailer-daemon|postmaster|do-?not-?reply)@/i.test(e.email) &&
          !/\b(auto(matic)?[ -]?reply|out of (the )?office|undeliverable|delivery status notification)\b/i.test(
            m.subject,
          ),
        'Automated message held for review.',
      )
    if (path === 'gmail-start') return { id: job.id, originalId: m.message_id.slice(6) }
    ensure(
      path === 'gmail-prepare' && data.original?.threadId === e.thread_id,
      'Original Gmail thread unavailable.',
    )
    if (a.quote)
      ensure(
        document && data.attachmentSupport === 'pdf-v1',
        'Update the n8n workflow to enable PDF attachments.',
        409,
      )
    const envelope = composeReply(
      { ...m, body, customer_email: e.email, reference: 'FLOW-QUOTE' },
      { from, to: e.email, reference: 'FLOW-QUOTE' },
      data.original,
      true,
    )
    const out = await one(
      c,
      `INSERT INTO emails(message_id,sender,sender_name,recipient,subject,body,source,enquiry_id,thread_id,direction,status,read_at,attachments)
 VALUES ($1,$2,'Flow',$3,$4,$5,'Gmail',$6,$7,'OUT','SENDING',now(),$8) ON CONFLICT DO NOTHING RETURNING id`,
      [
        copy ? 'pdf-copy-' + a.quote : a.quote ? 'quote-' + a.quote : 'ack-' + m.message_id,
        from,
        e.email,
        envelope.subject,
        body,
        e.id,
        e.thread_id,
        JSON.stringify(document ? [document.filename] : []),
      ],
    )
    ensure(out, 'Already reserved. Check Gmail Sent.')
    if (a.quote && !copy)
      await c.query("UPDATE quotations SET status='SENDING',outgoing_id=$1 WHERE id=$2", [
        out.id,
        a.quote,
      ])
    await finish({ state: 'SENDING', outgoing_id: out.id, threadId: e.thread_id })
    return {
      id: job.id,
      ...envelope,
      ...(document ? { pdf: document.content.toString('base64'), filename: document.filename } : {}),
    }
  } catch (err) {
    const reason =
      err.status || err.verification ? err.message : 'Unable to verify the original message.'
    await problem(c, reason, e.id)
    await log(c, job.actor, 'Gmail delivery held', e.reference + ' · ' + reason, m?.id)
    return finish({ error: reason })
  }
}

async function reminders(c) {
  const { rows } = await c.query(`SELECT e.*,q.id AS quote,q.status,q.sent_at,q.valid_until,
 (SELECT max(id) FROM emails WHERE enquiry_id=e.id AND direction='IN') AS mail,
 now() > e.updated_at+interval '24 hours' AS waiting,
 now() > q.sent_at+interval '48 hours' AS due,
 q.valid_until<=current_date+2 AS expiring
 FROM enquiries e LEFT JOIN LATERAL (SELECT * FROM quotations WHERE enquiry_id=e.id ORDER BY version DESC LIMIT 1) q ON true
 WHERE e.state!='CLOSED' FOR UPDATE OF e`)
  for (const e of rows) {
    const remind = (label, k) =>
      task(c, e, e.mail, label, 'REMIND-' + k + '-' + (e.quote || 0) + '-' + e.revision, 0)
    if (e.waiting && ['OPEN', 'REPLIED', 'PENDING', 'APPROVED'].includes(e.state))
      await remind('Review unanswered enquiry', 'INBOX')
    if (e.state === 'SENT' && e.due) await remind('Follow up on quotation', 'QUOTE')
    if (['PENDING', 'APPROVED', 'SENT'].includes(e.state) && e.expiring)
      await remind('Check quotation validity', 'EXPIRY')
  }
  const expired =
    await c.query(`UPDATE jobs SET result='{"state":"HELD"}'::jsonb WHERE kind='caseMail' AND result IS NULL
    AND created_at<now()-interval '10 minutes' RETURNING input`)
  for (const { input } of expired.rows)
    await problem(
      c,
      'Gmail could not finish verification. Review the enquiry in the inbox.',
      input.enquiry,
    )
  const stale = await c.query(
    `UPDATE emails SET status='CHECK_DELIVERY' WHERE status='SENDING' AND enquiry_id IS NOT NULL AND received_at<now()-interval '10 minutes' RETURNING id,enquiry_id`,
  )
  for (const m of stale.rows) {
    await c.query("UPDATE quotations SET status='CHECK_DELIVERY' WHERE outgoing_id=$1", [m.id])
    await problem(c, 'Missing delivery receipt. Check Gmail Sent.', m.enquiry_id)
  }
  return { checked: rows.length }
}
function schedule(result) {
  if (result?.email && result.revision)
    setImmediate(() =>
      enrich(result).catch(() =>
        problem(pool(), 'Thread analysis failed. Review the original message.', result.enquiry).catch(
          () => {},
        ),
      ),
    )
  return result
}
export async function deskCallback(path, data) {
  if (path === 'desk-due') return workspace(false, () => transaction(reminders))
  if (path === 'desk-mail')
    return workspace(false, async () => {
      try {
        return schedule(await readQuoteMail(data.message))
      } catch (err) {
        await problem(live, err.status ? err.message : 'Check the inbound FLOW-QUOTE message in Gmail.')
        return { held: true }
      }
    })
  const jobId = z.uuid().parse(data.id)
  const queue = await one(live, "SELECT demo FROM automation.flow_queue WHERE id=$1 AND kind='desk'", [
    jobId,
  ])
  ensure(queue, 'No active enquiry event.', 410)
  return workspace(queue.demo, async () =>
    schedule(
      await transaction(async (c) => {
        const j = await one(c, 'SELECT * FROM jobs WHERE id=$1 FOR UPDATE', [jobId])
        ensure(j && !j.result, 'Already processed.', 409)
        await c.query('SAVEPOINT desk')
        let result
        try {
          result = await execute(c, j)
        } catch (err) {
          await c.query('ROLLBACK TO SAVEPOINT desk')
          const reason = err.status
            ? err.message
            : err instanceof z.ZodError
              ? 'Complete the shipment details and select a supported transport mode.'
              : 'Processing failed. Review this event in Flow.'
          result = { error: reason, status: err.status || 409 }
          if (!err.status && !(err instanceof z.ZodError)) {
            console.error('Enquiry action', err.code || err.name)
            await problem(c, reason)
          }
        }
        await c.query('UPDATE jobs SET result=$1 WHERE id=$2', [result, jobId])
        return result
      }),
    ),
  )
}
async function dispatch(op, raw, user) {
  const payload = operations[op].parse(raw),
    job = randomUUID()
  await pool().query("INSERT INTO jobs(id,kind,input,actor) VALUES ($1,'desk',$2,$3)", [
    job,
    { op, payload },
    user?.id,
  ])
  try {
    const r = await fetch(env.N8N_URL + '/webhook/' + (env.FLOW_STACK || 'flow') + '-v1-desk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Freight-Key': env.FLOW_KEY },
      body: JSON.stringify({ id: job }),
      signal: AbortSignal.timeout(140000),
    })
    await r.text()
  } catch {}
  const { result } = await one(pool(), 'SELECT result FROM jobs WHERE id=$1', [job])
  if (!result) {
    await problem(pool(), 'No n8n response for ' + op + '. Check the workflow before retrying.')
    ensure(false, 'The workflow did not respond. Refresh before retrying.', 503)
  }
  ensure(!result.error, result.error, result.status || 409)
  if (op === 'send' || op === 'pdfCopy') {
    const next = await one(pool(), 'SELECT result FROM jobs WHERE id=$1', [result.gmail_job])
    ensure(
      next?.result?.state === 'SENT',
      next?.result?.error || 'Check Gmail Sent before continuing. No receipt was recorded.',
      409,
    )
    return { sent: true }
  }
  return result
}
const attempts = new Map()
export function publicRoutes(app) {
  app.use('/api/public', (req, res, next) => {
    const key = req.ip + (req.path === '/track' ? 'track' : 'submit')
    const times = (attempts.get(key) || []).filter((t) => Date.now() - t < 60000)
    ensure(times.length < 15, 'Please try again in one minute.', 429)
    attempts.set(key, [...times, Date.now()])
    next()
  })
  app.post('/api/public/track', async (req, res) => {
    const { reference, email } = z
      .object({ reference: required(60).toUpperCase(), email: address })
      .parse(req.body)
    const record = await one(
      live,
      `SELECT s.reference,s.status,s.origin,s.destination,s.mode,s.last_location,s.location_at,s.updated_at,CASE WHEN s.eta>=current_date THEN s.eta END AS eta
 FROM shipments s JOIN customers c ON c.id=s.customer_id WHERE s.reference=$1 AND lower(c.email)=$2`,
      [reference, email],
    )
    ensure(record, 'No match found. Check your reference and the email used for booking.', 404)
    res.json(record)
  })
  app.post('/api/public/enquiry', async (req, res) => {
    const record = await dispatch('submit', req.body)
    res.json({ received: true, reference: record.reference })
  })
}
export function employeeRoutes(app) {
  app.get('/api/quotes/:id/pdf', async (req, res) => {
    const quoteId = id.parse(Number(req.params.id))
    const doc = await transaction((c) => getDocument(c, quoteId))
    res
      .set('Cache-Control', 'private, no-store')
      .attachment(doc.filename)
      .type('application/pdf')
      .send(doc.content)
  })
  for (const op of Object.keys(operations).filter((k) => k !== 'submit'))
    app.post('/api/desk/' + op, async (req, res) => res.json(await dispatch(op, req.body, req.user)))
}
export const deskQueries = {
  enquiries:
    `SELECT e.*,c.email,u.name AS employee,` +
    verifiedEnquiry +
    ` AS milog_verified
    FROM enquiries e JOIN customers c ON c.id=e.customer_id JOIN users u ON u.id=e.owner_id
    ORDER BY CASE WHEN e.state='CLOSED' THEN 1 ELSE 0 END, CASE e.priority WHEN 'Urgent' THEN 0 WHEN 'High' THEN 1 ELSE 2 END,e.updated_at DESC`,
  quotes: `SELECT q.*,doc.filename AS pdf_name,a.employee,a.approved_at,u.name AS approver,w.name AS creator FROM quotations q LEFT JOIN quote_approvals a ON q.id=a.quote_id LEFT JOIN users u ON u.id=a.employee JOIN users w ON w.id=q.author LEFT JOIN quotation_documents doc ON doc.quote_id=q.id ORDER BY q.id DESC`,
  exceptions: `SELECT * FROM desk_errors WHERE resolved_at IS NULL ORDER BY created_at DESC`,
}

import { randomUUID } from 'node:crypto'
import nodemailer from 'nodemailer'
import { z } from 'zod'
import { classify, reply } from './ai.js'
import { demo, delivery, one, log, transaction, pool, workspace, live } from './db.js'
import { sync } from './milog.js'
import { pushRequest, writeConfig } from './milog-write.js'
import { submitEnquiry, submissionInput } from './milog-enquiry.js'
import { automaticStatus, gmailConfig, gmailStep } from './gmail.js'
import { statusText } from './status.js'

export function ensure(condition, message, status = 400) {
  if (!condition) throw Object.assign(new Error(message), { status })
}
const text = (n) => z.string().trim().min(1).max(n)
const id = z.number().int().positive()
const priority = z.enum(['Normal', 'High', 'Urgent'])
const version = z.object({ id, version: id })
const mail = z.object({
  sender: z.email().max(254).toLowerCase(),
  sender_name: text(160),
  message_id: text(500).default(() => randomUUID()),
  subject: text(400).regex(/^[^\r\n]+$/),
  body: text(30000),
  attachments: z.array(text(255)).max(100).default([]),
  received_at: z.iso.datetime().default(() => new Date().toISOString()),
})
export const formats = {
  intake: mail,
  milogCreate: z.object({ id, confirm: z.literal(true) }),
  milogEnquiry: submissionInput,
  approve: version,
  reject: version.extend({ reason: text(500) }),
  edit: version.extend({ body: text(12000) }),
  send: version,
  gmailSend: version.extend({ recipient: z.email().toLowerCase(), confirm: z.boolean() }).strict(),
  link: z.object({ id, shipment_id: id }),
  taskCreate: z.object({
    title: text(240),
    assignee: id,
    due_at: z.iso.datetime(),
    priority,
    shipment_id: id.nullish(),
    email_id: id.nullish(),
  }),
  taskComplete: z.object({ id }),
}
export const shipment = z.object({
  reference: text(60)
    .regex(/^[A-Za-z0-9][A-Za-z0-9./_-]{2,59}$/)
    .toUpperCase(),
  customer: text(180),
  email: z.email().toLowerCase(),
  origin: text(100),
  destination: text(100),
  eta: z.iso.date().nullable(),
  mode: z.enum(['Ocean', 'Air', 'Road', 'Rail']),
  status: z.enum(['Booked', 'In transit', 'Customs', 'Delayed', 'Delivered']),
  tracking_code: z.string().trim().max(90).optional(),
  last_location: z
    .string()
    .trim()
    .max(120)
    .regex(/^[^\r\n]*$/)
    .optional(),
})
export function authorize(kind, user) {
  ensure(
    user && (user.role === 'Manager' || ['intake', 'taskCreate', 'taskComplete', 'edit'].includes(kind)),
    'Manager permission required.',
    403,
  )
}
export async function enqueue(kind, input, user, source = 'Manual') {
  authorize(kind, user)
  const payload = formats[kind].parse(input)
  if (kind === 'intake') payload.source = source
  const job = randomUUID()
  await pool().query('INSERT INTO jobs(id,kind,actor,input) VALUES ($1,$2,$3,$4)', [
    job,
    kind,
    user.id,
    payload,
  ])
  return job
}
export async function dispatch(kind, input, user) {
  const milog = kind === 'milogCreate' || kind === 'milogEnquiry'
  if (milog) ensure(!demo(), 'MiLog writes require the live workspace.', 403)
  if (kind === 'gmailSend') ensure(gmailConfig(), 'Gmail sending is disabled in this workspace.', 403)
  const job = await enqueue(kind, input, user)
  const action = kind === 'gmailSend' ? 'gmail' : milog ? 'milog' : 'event'
  const hook = (process.env.FLOW_STACK || 'flow') + '-v1-' + action
  try {
    const r = await fetch(process.env.N8N_URL + '/webhook/' + hook, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Freight-Key': process.env.FLOW_KEY },
      body: JSON.stringify({ id: job }),
      signal: AbortSignal.timeout(155000),
    })
    await r.text()
    if (!r.ok) console.warn('n8n response', r.status)
  } catch (e) {
    console.warn('n8n unavailable', e.name)
  }
  const { result } = await one(pool(), 'SELECT result FROM jobs WHERE id=$1', [job])
  ensure(result, 'Workflow did not finish. Check the n8n connection and refresh before retrying.', 502)
  ensure(!result.error, result.error, result.status || 409)
  if (kind === 'gmailSend')
    ensure(
      result.state === (input.confirm ? 'SENT' : 'VERIFIED'),
      'Delivery is unconfirmed. Check Gmail Sent before taking further action.',
      502,
    )
  return result
}
async function saveDraft(c, email, s, analysis, actor, automatic = false) {
  const d = automatic
    ? { body: statusText(s), engine: 'Shipment status template' }
    : await reply(email, s, analysis)
  const draft = await one(
    c,
    'INSERT INTO ai_drafts(email_id,body,engine) VALUES ($1,$2,$3) RETURNING id',
    [email.id, d.body, d.engine],
  )
  await c.query('INSERT INTO draft_versions(draft_id,version,body) VALUES ($1,1,$2)', [draft.id, d.body])
  await log(c, actor, 'Draft prepared', s.reference + ' · ' + d.engine, email.id, s.id)
  return draft.id
}
async function intake(c, j, path, shipmentId) {
  const a = j.input
  const duplicate = () =>
    one(c, "SELECT id FROM emails WHERE message_id=$1 AND direction='IN'", [a.message_id])
  const existing = await duplicate()
  if (existing) return { email_id: existing.id, duplicate: true }
  ensure(path !== 'duplicate', 'Original email is unavailable.')
  if (path === 'classify') {
    // A scoped tracking question uses a deterministic reference and template. The
    // database must still verify the actual shipment owner before a reply is queued.
    const cfg = gmailConfig()
    const scoped =
      cfg &&
      automaticStatus(
        {
          ...a,
          direction: 'IN',
          customer_email: cfg.to,
          reference: cfg.reference,
          inbound_body: a.body,
        },
        cfg,
      )
    const result = scoped
      ? {
          reference: cfg.reference,
          category: 'Shipment Status',
          customer: a.sender_name,
          urgency: /\b(?:urgent|asap)\b/i.test(a.subject + ' ' + a.body) ? 'Urgent' : 'Normal',
          requested_action: 'Reply with the last reported location, shipment status and available ETA.',
          summary: 'Customer requested a shipment update for ' + cfg.reference + '.',
          engine: 'Shipment status rules',
        }
      : await classify(a)
    await c.query('UPDATE jobs SET analysis=$1 WHERE id=$2', [result, j.id])
    return { id: j.id, intermediate: true }
  }
  const analysis = j.analysis
  ensure(analysis, 'Missing classification')
  const match =
    path === 'draft' &&
    (await one(
      c,
      `SELECT s.*,u.email AS customer_email FROM shipments s JOIN customers u ON u.id=s.customer_id
   WHERE s.id=$1 AND s.reference=$2 AND u.email=$3 FOR SHARE`,
      [shipmentId, analysis.reference, a.sender],
    ))
  const email = await one(
    c,
    `INSERT INTO emails(message_id,sender,sender_name,subject,body,attachments,received_at,shipment_id,status,source)
   VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT DO NOTHING RETURNING *`,
    [
      a.message_id,
      a.sender,
      a.sender_name,
      a.subject,
      a.body,
      JSON.stringify(a.attachments),
      a.received_at,
      match?.id,
      match ? 'NEW' : 'NEEDS_REVIEW',
      a.source,
    ],
  )
  if (!email) return { email_id: (await duplicate()).id, duplicate: true }
  await c.query('INSERT INTO email_classifications VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', [
    email.id,
    analysis.category,
    analysis.customer,
    analysis.reference,
    analysis.urgency,
    analysis.requested_action,
    analysis.summary,
    analysis.engine,
  ])
  await log(c, j.actor, 'Email received', a.subject, email.id, match?.id)
  await log(
    c,
    null,
    'Email classified',
    analysis.category + ' · ' + analysis.engine,
    email.id,
    match?.id,
  )
  if (match) {
    const automatic = automaticStatus({
      ...email,
      reference: match.reference,
      customer_email: match.customer_email,
      inbound_body: email.body,
    })
    const result = {
      email_id: email.id,
      draft_id: await saveDraft(c, email, match, analysis, null, automatic),
    }
    if (automatic) {
      result.gmail_job = randomUUID()
      await c.query("INSERT INTO jobs(id,kind,actor,input) VALUES ($1,'gmailSend',$2,$3)", [
        result.gmail_job,
        j.actor,
        { id: result.draft_id, version: 1, automatic: true, confirm: true, recipient: email.sender },
      ])
    }
    if (!demo() && email.source === 'Gmail') {
      const cfg = writeConfig()
      if (cfg.enabled && cfg.routes[match.reference]) {
        result.milog_job = randomUUID()
        await c.query("INSERT INTO jobs(id,kind,actor,input) VALUES ($1,'milogCreate',$2,$3)", [
          result.milog_job,
          j.actor,
          { id: email.id, automatic: true },
        ])
      }
    }
    return result
  }
  const task = await one(
    c,
    `INSERT INTO tasks(title,assignee,email_id,due_at,priority,kind) VALUES ($1,$2,$3,now()+interval '2 hours',$4,'MATCH') RETURNING id`,
    ['Identify shipment for ' + a.sender_name + ' · ' + a.subject, j.actor, email.id, analysis.urgency],
  )
  await log(c, null, 'Shipment review needed', analysis.reference || a.subject, email.id)
  return { email_id: email.id, task_id: task.id }
}
async function employee(c, j, user) {
  const a = j.input
  authorize(j.kind, user)
  if (j.kind === 'taskCreate') {
    ensure(await one(c, 'SELECT id FROM users WHERE id=$1', [a.assignee]), 'Select an employee.')
    const task = await one(
      c,
      'INSERT INTO tasks(title,assignee,due_at,priority,shipment_id,email_id) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id',
      [a.title, a.assignee, a.due_at, a.priority, a.shipment_id, a.email_id],
    )
    await log(c, user.id, 'Task created', a.title, a.email_id, a.shipment_id)
    return { task_id: task.id }
  }
  if (j.kind === 'taskComplete') {
    const task = await one(
      c,
      "UPDATE tasks SET status='DONE',completed_at=now() WHERE id=$1 AND status='OPEN' AND (assignee=$2 OR $3) RETURNING *",
      [a.id, user.id, user.role === 'Manager'],
    )
    ensure(task, 'Task is already closed or assigned to another employee.', 409)
    await c.query("UPDATE follow_ups SET status='DONE' WHERE task_id=$1", [task.id])
    await log(c, user.id, 'Task completed', task.title, task.email_id, task.shipment_id)
    return { task_id: task.id }
  }
  if (j.kind === 'link') {
    const email = await one(c, "SELECT * FROM emails WHERE id=$1 AND status='NEEDS_REVIEW' FOR UPDATE", [
      a.id,
    ])
    ensure(email, 'This email is already matched.', 409)
    const s = await one(
      c,
      'SELECT s.* FROM shipments s JOIN customers u ON s.customer_id=u.id WHERE s.id=$1 AND u.email=$2 FOR SHARE',
      [a.shipment_id, email.sender],
    )
    ensure(s, 'The customer email must match the sender.')
    await c.query("UPDATE emails SET shipment_id=$1,status='NEW' WHERE id=$2", [s.id, email.id])
    await c.query(
      "UPDATE tasks SET status='DONE',shipment_id=$1,completed_at=now() WHERE email_id=$2 AND kind='MATCH'",
      [s.id, email.id],
    )
    await log(c, user.id, 'Shipment linked', s.reference, email.id, s.id)
    const analysis = await one(c, 'SELECT * FROM email_classifications WHERE email_id=$1', [email.id])
    return { draft_id: await saveDraft(c, email, s, analysis, user.id), email_id: email.id }
  }
  const d = await one(
    c,
    `SELECT d.*,e.subject,e.sender,e.shipment_id,e.message_id FROM ai_drafts d JOIN emails e ON e.id=d.email_id WHERE d.id=$1 FOR UPDATE OF d`,
    [a.id],
  )
  ensure(d, 'Draft not found.', 404)
  ensure(
    d.version === a.version,
    'This version has changed. Refresh and review the latest version.',
    409,
  )
  ensure(
    ['PENDING', 'APPROVED', 'REJECTED'].includes(d.status),
    'This reply has already been processed.',
    409,
  )
  const audit = (event, detail) => log(c, user.id, event, detail || d.subject, d.email_id, d.shipment_id)
  if (j.kind === 'edit') {
    ensure(d.body !== a.body, 'Change the message before saving.')
    await c.query('INSERT INTO draft_versions(draft_id,version,body,editor) VALUES ($1,$2,$3,$4)', [
      d.id,
      d.version + 1,
      a.body,
      user.id,
    ])
    await c.query(
      "UPDATE ai_drafts SET body=$1,version=version+1,status='PENDING',updated_at=now() WHERE id=$2",
      [a.body, d.id],
    )
    await audit('Draft edited')
  } else if (['approve', 'reject'].includes(j.kind)) {
    ensure(d.status === 'PENDING', 'Review the current pending draft first.', 409)
    const decision = j.kind === 'approve' ? 'APPROVED' : 'REJECTED'
    await c.query(
      'INSERT INTO approvals(draft_id,version,user_id,decision,reason) VALUES ($1,$2,$3,$4,$5)',
      [d.id, d.version, user.id, decision, a.reason],
    )
    await c.query('UPDATE ai_drafts SET status=$1,updated_at=now() WHERE id=$2', [decision, d.id])
    await audit(decision === 'APPROVED' ? 'Draft approved' : 'Draft rejected', a.reason)
  } else {
    ensure(
      j.kind === 'send' &&
        d.status === 'APPROVED' &&
        (await one(
          c,
          `SELECT 1 FROM approvals a JOIN draft_versions v USING (draft_id,version)
    WHERE a.draft_id=$1 AND a.version=$2 AND a.decision='APPROVED' AND v.body=$3`,
          [d.id, d.version, d.body],
        )),
      'Approve this exact version before sending.',
      409,
    )
    const real = delivery()
    ensure(!real || !d.sender.endsWith('.example'), 'Sample addresses are local only.')
    const state = real ? 'SENDING' : 'PREVIEWED'
    const sent = await one(
      c,
      `INSERT INTO emails(message_id,sender,sender_name,recipient,subject,body,shipment_id,direction,status,source,read_at)
    VALUES ($1,$2,$3,$4,$5,$6,$7,'OUT',$8,$9,now()) RETURNING id`,
      [
        'out-' + j.id,
        real ? process.env.SMTP_FROM : 'local@flow.example',
        user.name,
        d.sender,
        /^re\s*:/i.test(d.subject) ? d.subject : 'Re: ' + d.subject,
        d.body,
        d.shipment_id,
        state,
        real ? 'SMTP' : 'Local outbox',
      ],
    )
    await c.query('UPDATE ai_drafts SET status=$1,outgoing_id=$2,updated_at=now() WHERE id=$3', [
      state,
      sent.id,
      d.id,
    ])
    await audit(real ? 'Send requested' : 'Reply saved to local outbox')
    return { draft_id: d.id, outgoing_id: sent.id, state }
  }
  return { draft_id: d.id }
}
// Reserve the approved version and commit before any SMTP operation. Never retry uncertain delivery automatically.
async function deliver(job, result) {
  const message = await one(pool(), 'SELECT * FROM emails WHERE id=$1', [result.outgoing_id])
  const env = process.env,
    port = Number(env.SMTP_PORT)
  const transport = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port,
    secure: port === 465,
    requireTLS: true,
    auth: { user: env.SMTP_USER, pass: env.SMTP_PASSWORD },
    connectionTimeout: 12000,
    socketTimeout: 30000,
    disableFileAccess: true,
    disableUrlAccess: true,
  })
  try {
    await transport.sendMail({
      from: env.SMTP_FROM,
      to: message.recipient,
      subject: message.subject,
      text: message.body,
      messageId: '<' + message.message_id + '@flow.local>',
    })
    result.state = 'SENT'
  } catch {
    result.state = 'CHECK_DELIVERY'
    result.error = 'Delivery uncertain. Check the SMTP mailbox before any further action.'
  }
  await transaction(async (c) => {
    await c.query('UPDATE emails SET status=$1 WHERE id=$2', [result.state, message.id])
    await c.query('UPDATE ai_drafts SET status=$1 WHERE id=$2', [result.state, result.draft_id])
    await c.query('UPDATE jobs SET result=$1 WHERE id=$2', [result, job])
    await log(
      c,
      null,
      result.state === 'SENT' ? 'Email sent' : 'Check delivery',
      message.subject,
      message.id,
      message.shipment_id,
    )
  })
}
async function reminders(tasks) {
  for (const flag of [false, true])
    await workspace(flag, () =>
      transaction(async (c) => {
        const inserted = await c.query(
          `INSERT INTO follow_ups(task_id) SELECT id FROM tasks WHERE id=ANY($1::int[]) AND status='OPEN'
    AND due_at<=now() ON CONFLICT DO NOTHING RETURNING task_id`,
          [tasks.filter((t) => t.demo === flag).map((t) => t.id)],
        )
        for (const t of inserted.rows) {
          const row = await one(c, 'SELECT * FROM tasks WHERE id=$1', [t.task_id])
          await log(c, null, 'Follow-up due', row.title, row.email_id, row.shipment_id)
        }
        await c.query("DELETE FROM jobs WHERE created_at < now()-interval '24 hours'")
        await c.query('DELETE FROM sessions WHERE expires<now()')
      }),
    )
  return { ok: true }
}
async function gmail({ message: m, attachments }) {
  const from = m.from?.value?.[0],
    addr = from?.address || String(m.from?.text || m.From || m.from).match(/[\w.+-]+@[\w.-]+/)?.[0]
  ensure(m.id || m.messageId, 'Missing Gmail message ID')
  const manager = await one(live, "SELECT id,role FROM users WHERE role='Manager' ORDER BY id LIMIT 1")
  const id = await enqueue(
    'intake',
    {
      sender: addr,
      sender_name: from?.name || addr,
      subject: (m.subject || m.Subject || 'No subject').slice(0, 400),
      body: (m.text || m.snippet || '(No plain text)').slice(0, 30000),
      message_id: 'gmail-' + (m.id || m.messageId),
      attachments,
      received_at: new Date(m.date || Number(m.internalDate) || Date.now()).toISOString(),
    },
    manager,
    'Gmail',
  )
  return { id }
}
export async function callback(path, data) {
  if (['gmail-start', 'gmail-prepare', 'gmail-receipt'].includes(path)) return gmailStep(path, data)
  if (path === 'milog') return sync()
  if (path === 'milog-write') {
    const id = z.uuid().parse(data.id)
    const job = await one(live, 'SELECT kind FROM jobs WHERE id=$1', [id])
    return job?.kind === 'milogEnquiry' ? submitEnquiry(id) : pushRequest(id)
  }
  if (path === 'gmail') return workspace(false, () => gmail(data))
  if (path === 'reminders') return reminders(data.tasks)
  const id = z.uuid().parse(data.id)
  const item = await one(live, 'SELECT demo FROM automation.flow_queue WHERE id=$1', [id])
  ensure(item, 'Expired job.', 410)
  return workspace(item.demo, async () => {
    const result = await transaction(async (c) => {
      const j = await one(c, 'SELECT * FROM jobs WHERE id=$1 FOR UPDATE', [id])
      ensure(j && !j.result, 'Job already processed.', 409)
      const u = await one(c, 'SELECT id,role,name FROM users WHERE id=$1', [j.actor])
      const route =
        j.kind === 'intake'
          ? ['duplicate', 'classify', 'unmatched', 'draft']
          : j.kind.startsWith('task')
            ? ['tasks']
            : j.kind === 'send'
              ? ['send']
              : ['review']
      ensure(route.includes(path), 'Unexpected action.')
      await c.query('SAVEPOINT action')
      let value
      try {
        value =
          j.kind === 'intake' ? await intake(c, j, path, data.shipment_id) : await employee(c, j, u)
      } catch (e) {
        if (!e.status) throw e
        await c.query('ROLLBACK TO SAVEPOINT action')
        value = { error: e.message, status: e.status }
      }
      if (!value.intermediate) await c.query('UPDATE jobs SET result=$1 WHERE id=$2', [value, j.id])
      return value
    })
    if (result.state === 'SENDING') await deliver(id, result)
    return result
  })
}

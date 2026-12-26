// The OAuth credential stays in n8n. Only the server can create status automation jobs.
import parseAddress from 'nodemailer/lib/addressparser'
import { z } from 'zod'
import { demo, log, one, transaction, workspace } from './db.js'
import { asksForStatus, incomingOnly, statusText } from './status.js'

const gmailId = /^[a-f0-9]{12,32}$/i
const blocked = (error, status = 409) => ({ error, status })
export function gmailConfig(env = process.env) {
  const from = env.GMAIL_FROM?.trim().toLowerCase()
  const to = env.GMAIL_TEST_RECIPIENT?.trim().toLowerCase()
  const reference = env.GMAIL_TEST_REFERENCE?.trim().toUpperCase()
  if (
    demo() ||
    env.ENABLE_GMAIL_SEND !== 'true' ||
    env.ENABLE_DELIVERY === 'true' ||
    !z.email().safeParse(from).success ||
    !z.email().safeParse(to).success ||
    from === to ||
    to.endsWith('.example') ||
    !/^[A-Z0-9-]{3,60}$/.test(reference || '')
  )
    return null
  const after = Date.parse(env.GMAIL_AUTO_STATUS_AFTER)
  return { from, to, reference, after: Number.isFinite(after) ? after : null }
}
export function eligibleGmail(d, config = gmailConfig()) {
  return !!(
    config &&
    d &&
    d.source === 'Gmail' &&
    d.direction === 'IN' &&
    d.sender === config.to &&
    d.customer_email === config.to &&
    d.reference === config.reference &&
    d.subject
      .toUpperCase()
      .split(/[^A-Z0-9_-]+/)
      .includes(config.reference) &&
    d.message_id.startsWith('gmail-') &&
    gmailId.test(d.message_id.slice(6))
  )
}
export function automaticStatus(d, config = gmailConfig()) {
  return (
    eligibleGmail(d, config) &&
    Number.isFinite(config.after) &&
    new Date(d.received_at).getTime() > config.after &&
    asksForStatus(d.subject, d.inbound_body, config.reference)
  )
}
export function checkApproval(d, input, config) {
  if (!eligibleGmail(d, config) || !config || input.recipient !== d.sender)
    return blocked('This message is outside the enabled Gmail test route.', 403)
  if (input.automatic === true) {
    if (
      input.confirm === true &&
      automaticStatus(d, config) &&
      d.status === 'PENDING' &&
      d.version === 1 &&
      d.engine === 'Shipment status template' &&
      !d.outgoing_id &&
      d.body === statusText({ ...d, status: d.shipment_status })
    )
      return null
    return blocked('Status or draft changed. Please review the reply manually.')
  }
  if (d.version !== input.version || d.approved_body !== d.body)
    return blocked('Approve the exact current version before sending.')
  if (d.status === 'APPROVED' && !d.outgoing_id) return null
  if (
    d.status === 'PREVIEWED' &&
    d.preview_status === 'PREVIEWED' &&
    d.preview_source === 'Local outbox' &&
    d.preview_to === d.sender &&
    d.preview_body === d.body
  )
    return null
  return blocked('This draft has already been processed or is awaiting delivery verification.')
}

// n8n reads the original message using the same Gmail credential that received it.
export function composeReply(d, config, original, automatic = false) {
  const headers = Object.entries(original?.headers || {}).map(([key, line]) => ({
    name: key.toLowerCase(),
    value: String(line)
      .replace(/^[^:]+:\s*/, '')
      .trim(),
  }))
  const header = (key) => {
    const matches = headers.filter((h) => h.name?.toLowerCase() === key)
    return matches.length === 1 ? matches[0].value?.trim() : ''
  }
  const profile = header('delivered-to') || (original?.to?.length === 1 && original.to[0].address)
  const from = parseAddress(header('from') || '', { flatten: true })
  const parent = header('message-id')
  const check = (ok, reason) => {
    if (!ok) throw Object.assign(new Error(reason), { verification: true })
  }
  check(
    !automatic || incomingOnly(headers),
    'Automated or mailing list message. Review the draft manually.',
  )
  check(eligibleGmail(d, config), 'This shipment or recipient is outside the enabled route.')
  if (original?.errorKind) {
    const reason = [
      [/credential|access to|permission/i, 'Check n8n permissions for the saved Gmail credential.'],
      [/token|authorization|invalid.grant|oauth|unauthorized/i, 'Reconnect the Gmail account in n8n.'],
      [
        /not found|could not be found|requested resource|404|invalid id/i,
        'Gmail did not find the original email.',
      ],
      [
        /dns|timeout|unreachable|econn|enotfound|EAI_AGAIN|connect to|network/i,
        'The Gmail service is unreachable from n8n.',
      ],
    ].find(([exp]) => exp.test(original.errorKind))
    check(false, reason?.[1] || 'Gmail could not read the original email in n8n.')
  }
  check(original?.id === d.message_id.slice(6), 'The original Gmail message ID could not be verified.')
  check(profile, 'The original Gmail recipient could not be verified.')
  check(
    profile?.toLowerCase() === config.from,
    'The connected Gmail account differs from the configured sender.',
  )
  check(gmailId.test(original?.threadId || ''), 'No valid Gmail thread was returned.')
  check(/^<[^<>\s]+@[^<>\s]+>$/.test(parent), 'Gmail did not return a valid Message-ID header.')
  check(
    from.length === 1 &&
      from[0].address?.toLowerCase() === d.sender &&
      original.from?.length === 1 &&
      original.from[0].address?.toLowerCase() === d.sender,
    'The original From header does not match the customer.',
  )
  const subject = /^re\s*:/i.test(d.subject) ? d.subject : 'Re: ' + d.subject
  return { text: d.body, originalId: original.id, threadId: original.threadId, subject }
}

async function handle(c, path, data) {
  const id = z.uuid().parse(data.id)
  const job = await one(
    c,
    `SELECT j.*,u.role,u.name FROM jobs j JOIN users u ON u.id=j.actor
    WHERE j.id=$1 AND j.kind='gmailSend' AND j.created_at > now()-interval '10 minutes' FOR UPDATE OF j`,
    [id],
  )
  if (!job) return blocked('No current Gmail request.', 404)
  const finish = async (result) => {
    await c.query('UPDATE jobs SET result=$1 WHERE id=$2', [result, id])
    return result
  }
  if (path === 'gmail-receipt') {
    const r = job.result
    if (r?.state !== 'SENDING') return blocked('No pending Gmail delivery.')
    const accepted = gmailId.test(data.messageId || '') && data.threadId === r.threadId
    const state = accepted ? 'SENT' : 'CHECK_DELIVERY'
    const result = {
      ...r,
      state,
      ...(accepted
        ? { messageId: data.messageId }
        : blocked('Gmail delivery unconfirmed. Check Sent before taking further action.')),
    }
    await c.query("UPDATE emails SET status=$1,gmail_id=$2 WHERE id=$3 AND status='SENDING'", [
      state,
      accepted ? data.messageId : null,
      r.outgoing_id,
    ])
    await c.query(
      "UPDATE ai_drafts SET status=$1,updated_at=now() WHERE id=$2 AND outgoing_id=$3 AND status='SENDING'",
      [state, r.draft_id, r.outgoing_id],
    )
    if (accepted && job.input.automatic) {
      await c.query(
        `UPDATE emails SET status='AUTO_REPLIED',read_at=COALESCE(read_at,now())
          WHERE direction='IN' AND id=(SELECT email_id FROM ai_drafts WHERE id=$1)`,
        [r.draft_id],
      )
    }
    await log(
      c,
      job.input.automatic ? null : job.actor,
      accepted
        ? job.input.automatic
          ? 'Automatic shipment update sent'
          : 'Sent via Gmail'
        : 'Check Gmail delivery',
      r.subject,
      r.outgoing_id,
      r.shipment_id,
    )
    return finish(result)
  }
  if (job.result) return blocked('This send job has already been handled.')
  const config = gmailConfig()
  if (!config || job.role !== 'Manager')
    return finish(blocked('Gmail sending is disabled or unauthorized.', 403))
  const input = job.input
  const d = await one(
    c,
    `SELECT d.*,e.source,e.direction,e.subject,e.sender,e.message_id,e.shipment_id,
      e.received_at,e.body AS inbound_body,s.origin,s.destination,s.status AS shipment_status,
      s.eta,s.last_location,s.location_at,s.reference,u.email AS customer_email,v.body AS approved_body,o.status AS preview_status,
      o.source AS preview_source,o.recipient AS preview_to,o.body AS preview_body
      FROM ai_drafts d JOIN emails e ON e.id=d.email_id JOIN shipments s ON s.id=e.shipment_id
      JOIN customers u ON u.id=s.customer_id LEFT JOIN emails o ON o.id=d.outgoing_id
      LEFT JOIN approvals a ON a.draft_id=d.id AND a.version=d.version AND a.decision='APPROVED'
      LEFT JOIN draft_versions v ON v.draft_id=a.draft_id AND v.version=a.version
      WHERE d.id=$1 FOR UPDATE OF d`,
    [input.id],
  )
  const bad = checkApproval(d, input, config)
  if (bad) return finish(bad)
  if (path === 'gmail-start') return { id, originalId: d.message_id.slice(6) }
  if (path !== 'gmail-prepare') return finish(blocked('Invalid Gmail step.'))
  let envelope
  try {
    envelope = composeReply(d, config, data.original, input.automatic)
  } catch (e) {
    const reason = e.verification ? e.message : 'Could not prepare a Gmail message.'
    await log(c, null, 'Gmail reply held', reason, d.email_id, d.shipment_id)
    return finish(blocked(reason + ' No mail was sent.'))
  }
  if (input.confirm !== true)
    return finish({ state: 'VERIFIED', draft_id: d.id, threadId: envelope.threadId })
  // Reserve a unique outbox record before releasing the payload, even if two requests arrive together.
  let out
  if (d.status === 'PREVIEWED') {
    out = await one(
      c,
      `UPDATE emails SET status='SENDING',source='Gmail',sender=$1,subject=$2,received_at=now()
      WHERE id=$3 AND direction='OUT' AND status='PREVIEWED' AND source='Local outbox'
      AND recipient=$4 AND body=$5 RETURNING id`,
      [config.from, envelope.subject, d.outgoing_id, d.sender, d.body],
    )
  } else {
    out = await one(
      c,
      `INSERT INTO emails(message_id,sender,sender_name,recipient,subject,body,shipment_id,direction,status,source,read_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'OUT','SENDING','Gmail',now()) RETURNING id`,
      ['out-' + id, config.from, job.name, d.sender, envelope.subject, d.body, d.shipment_id],
    )
  }
  if (!out) return finish(blocked('The local outbox changed. Refresh and review the draft.'))
  await c.query("UPDATE ai_drafts SET status='SENDING',outgoing_id=$1,updated_at=now() WHERE id=$2", [
    out.id,
    d.id,
  ])
  await log(
    c,
    input.automatic ? null : job.actor,
    input.automatic ? 'Automatic shipment update requested' : 'Gmail send requested',
    envelope.subject,
    d.email_id,
    d.shipment_id,
  )
  await finish({
    state: 'SENDING',
    draft_id: d.id,
    outgoing_id: out.id,
    threadId: envelope.threadId,
    subject: envelope.subject,
    shipment_id: d.shipment_id,
  })
  return { id, text: envelope.text, originalId: envelope.originalId, threadId: envelope.threadId }
}
export const gmailStep = (path, data) =>
  workspace(false, () => transaction((c) => handle(c, path, data)))

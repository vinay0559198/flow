import { z } from 'zod'
import { transaction, one, log, workspace } from './db.js'
import { sync } from './milog.js'
import { createOrFind, requestFields, writeConfig } from './milog-write.js'

const positive = z.number().int().positive()
const country = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{2}$/, 'Use a two-letter country code.')
export const submissionInput = z
  .object({
    id: positive,
    revision: positive,
    reference: z.string().regex(/^ENQ-[0-9A-F]{8}$/),
    from: country,
    to: country,
    test: z.boolean(),
    confirm: z.literal(true),
  })
  .strict()

// A successful Gmail acknowledgement or quote means that the original thread and
// sender have already passed the delivery checks. Never promote a website form.
export const verifiedEnquiry = `(e.source='Gmail' AND EXISTS (
  SELECT 1 FROM emails m WHERE m.enquiry_id=e.id AND m.thread_id=e.thread_id
    AND m.direction='IN' AND m.source='Gmail' AND m.sender=c.email
    AND m.message_id LIKE 'gmail-%' AND m.subject ~* '(^|[^A-Z0-9_-])FLOW-QUOTE($|[^A-Z0-9_-])'
) AND EXISTS (
  SELECT 1 FROM emails sent WHERE sent.enquiry_id=e.id AND sent.thread_id=e.thread_id
    AND sent.direction='OUT' AND sent.source='Gmail' AND sent.status='SENT'
    AND sent.gmail_id IS NOT NULL AND sent.recipient=c.email
))`

const field = z
  .string()
  .trim()
  .min(1)
  .max(180)
  .regex(/^[^\r\n]+$/)
const route = z.object({
  origin: field,
  destination: field,
  mode: z.enum(['Ocean', 'Air', 'Road', 'Rail']),
})
export function enquiryRequest(e, input) {
  const details = route.safeParse(e.details)
  if (
    !details.success ||
    !e.milog_verified ||
    e.source !== 'Gmail' ||
    e.state === 'CLOSED' ||
    e.id !== input.id ||
    e.reference !== input.reference ||
    e.revision !== input.revision ||
    !field.safeParse(e.contact).success ||
    !z.email().safeParse(e.email).success
  )
    return null
  const s = { reference: e.reference, customer: e.contact, email: e.email, ...details.data }
  return { s, body: requestFields(s, input) }
}

const fail = (error, status = 409) => ({ error, status })
const services = { config: writeConfig, submit: createOrFind, refresh: sync }

// Reserve before making a network call. Concurrent clicks, retries after timeout
// and subsequent customer replies must never create a second remote record.
export function submitEnquiry(id, service = services) {
  return workspace(false, async () => {
    const entry = await transaction(async (c) => {
      const j = await one(
        c,
        `SELECT j.*,u.role FROM jobs j JOIN users u ON u.id=j.actor
        WHERE j.id=$1 AND j.kind='milogEnquiry' AND j.created_at>now()-interval '10 minutes' FOR UPDATE OF j`,
        [id],
      )
      if (!j) return { result: fail('No active MiLog enquiry job.', 404) }
      if (j.result) return { result: j.result }
      const finish = async (result) => {
        await c.query('UPDATE jobs SET result=$1 WHERE id=$2', [result, id])
        return { result }
      }
      const parsed = submissionInput.safeParse(j.input)
      if (!parsed.success || j.role !== 'Manager')
        return finish(fail('Owner confirmation is required.', 403))
      const input = parsed.data
      const e = await one(
        c,
        `SELECT e.*,c.email,` +
          verifiedEnquiry +
          ` AS milog_verified
        FROM enquiries e JOIN customers c ON c.id=e.customer_id WHERE e.id=$1 FOR UPDATE OF e`,
        [input.id],
      )
      if (!e) return finish(fail('Enquiry not found.', 404))
      const old = e.milog_submission
      if (old?.state === 'LINKED')
        return finish({ linked: true, existing: true, external_id: old.external_id })
      if (old && old.state !== 'REJECTED')
        return finish(fail('Already submitted or awaiting verification. Check MiLog before proceeding.'))
      if (!service.config().enabled) return finish(fail('Connect a MiLog write key first.', 403))
      const payload = enquiryRequest(e, input)
      if (!payload)
        return finish(
          fail('Review the current Gmail enquiry, route and delivery receipt, then confirm again.'),
        )
      const reservation = {
        state: 'CREATING',
        revision: e.revision,
        job: id,
        from: input.from,
        to: input.to,
        test: input.test,
        submitted_at: new Date().toISOString(),
        detail: 'Submission in progress. If interrupted, check MiLog before retrying.',
      }
      await c.query('UPDATE enquiries SET milog_submission=$1 WHERE id=$2', [reservation, e.id])
      return { ...payload, reservation, enquiry: e.id, actor: j.actor }
    })
    if (entry.result) return entry.result
    let outcome
    try {
      outcome = await service.submit(entry.s, entry.body)
    } catch {
      outcome = {
        state: 'CHECK_REQUIRED',
        detail: 'Delivery uncertain. Check MiLog. Automatic retries are blocked.',
      }
    }
    const result =
      outcome.state === 'LINKED'
        ? { linked: true, external_id: outcome.external_id }
        : fail(outcome.detail)
    await transaction(async (c) => {
      await c.query(
        `UPDATE enquiries SET milog_submission=$1 WHERE id=$2 AND milog_submission->>'job'=$3`,
        [{ ...entry.reservation, ...outcome }, entry.enquiry, id],
      )
      await c.query('UPDATE jobs SET result=$1 WHERE id=$2', [result, id])
      await log(
        c,
        entry.actor,
        result.linked ? 'MiLog receipt saved' : 'MiLog review needed',
        entry.s.reference + ' · ' + outcome.detail,
      )
    })
    // A failed register read must not turn an accepted submission into a retry.
    if (result.linked) await service.refresh().catch(() => {})
    return result
  })
}

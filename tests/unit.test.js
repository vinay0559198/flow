import test from 'node:test'
import assert from 'node:assert/strict'
import { fallback, subjectIntent } from '../server/ai.js'
test('explicit shipment status request overrides a generic follow-up label', () => {
  const subject = 'Urgent shipment status request – ML-10001'
  assert.deepEqual(subjectIntent(subject, { category: 'Customer Follow-up', urgency: 'High' }), {
    category: 'Shipment Status',
    urgency: 'Urgent',
  })
  assert.equal(fallback({ subject, body: 'Please advise of any delays.' }).category, 'Shipment Status')
  assert.equal(
    fallback({ subject: 'Latest ETA', body: 'When is the arrival?' }).category,
    'Shipment Status',
  )
})
import { normalizeQuote } from '../server/milog.js'
import { shipment, authorize } from '../server/actions.js'
test('reference and classification when model is offline', () => {
  const email = fallback({ subject: 'Urgent delay', body: 'What is the ETA of ML-40817?' })
  assert.equal(email.category, 'Delay')
  assert.equal(email.reference, 'ML-40817')
  assert.equal(email.urgency, 'Urgent')
})
test('quote field mapping', () => {
  assert.deepEqual(
    normalizeQuote({
      id: 18,
      name: 'Test',
      email: 'A@B.example',
      from_country: 'NL',
      to_country: 'KZ',
      shipment_type: 'auto',
    }),
    ['18', '', 'Test', 'a@b.example', 'NL', 'KZ', '', 'auto', ''],
  )
})
test('operator cannot approve or deliver', () => {
  for (const action of ['send', 'approve', 'reject', 'link'])
    assert.throws(() => authorize(action, { role: 'Operator' }))
})
test('invalid dates and addresses rejected', () => {
  assert.equal(shipment.safeParse({ reference: 'AAA', email: 'x', eta: '2026-02-30' }).success, false)
})
import { eligible, toQuote, createOrFind } from '../server/milog-write.js'
const route = {
  origin: 'Chennai',
  destination: 'Dubai',
  mode: 'Ocean',
  from: 'IN',
  to: 'AE',
  test: true,
}
const data = {
  ...route,
  reference: 'ML-10001',
  customer: 'Example Exports',
  email: 'client@demo.example',
  sender: 'client@demo.example',
  direction: 'IN',
  source: 'Gmail',
  subject: 'Test ML-10001',
  body: 'private content',
}
test('outbound MiLog writes are limited to matched Gmail and the configured route', () => {
  assert(eligible(data, route))
  for (const delta of [
    { source: 'Manual' },
    { email: 'wrong@example.com' },
    { subject: 'unrelated' },
    { subject: 'Re: ML-100010' },
    { subject: 'Re: PRE-ML-10001' },
    { origin: 'Rome' },
    { mode: 'Rail' },
    { direction: 'OUT' },
  ]) {
    assert(!eligible({ ...data, ...delta }, route))
  }
  assert.throws(() => authorize('milogCreate', { role: 'Operator' }))
  const payload = toQuote(data, route)
  assert(!JSON.stringify(payload).includes('private content'))
  assert.match(payload.name, /TEST.*ML-10001/)
})
test('one MiLog create and no duplicate for a second event', async () => {
  const body = toQuote(data, route),
    rows = []
  let calls = 0
  const post = async (url, options) => {
    calls++
    assert.equal(url, 'https://portal.milog.org/api/quotes')
    assert.equal(options.method, 'POST')
    rows.push({ id: 44, ...JSON.parse(options.body) })
    return Response.json({ id: 44 })
  }
  for (let i = 0; i < 2; i++) {
    const r = await createOrFind(data, body, async () => rows, post, 'fake')
    assert.equal(r.external_id, '44')
  }
  assert.equal(calls, 1)
})
test('an API receipt alone does not claim that the quote is in the register', async () => {
  const received = await createOrFind(
    data,
    toQuote(data, route),
    async () => [],
    async () => Response.json({ id: 'reference-123' }),
    'fake',
  )
  assert.deepEqual(received, {
    state: 'LINKED',
    external_id: 'reference-123',
    detail: 'Submitted to MiLog',
  })
})
test('lost POST response resolves from the register or requires review without resending', async () => {
  for (const saved of [false, true]) {
    const body = toQuote(data, route)
    let rows = [],
      calls = 0
    const result = await createOrFind(
      data,
      body,
      async () => rows,
      async () => {
        calls++
        if (saved) rows = [{ id: 23, ...body }]
        throw Error('timeout')
      },
      'fake',
    )
    assert.equal(calls, 1)
    assert.equal(result.state, saved ? 'LINKED' : 'CHECK_REQUIRED')
  }
})
test('MiLog unavailable before submission prevents a blind write', async () => {
  const r = await createOrFind(
    data,
    toQuote(data, route),
    async () => {
      throw Error('read failed')
    },
    () => assert.fail('no write'),
    'fake',
  )
  assert.equal(r.state, 'REJECTED')
})

import {
  gmailConfig,
  automaticStatus,
  checkApproval,
  composeReply,
  eligibleGmail,
} from '../server/gmail.js'
import { asksForStatus, statusText } from '../server/status.js'
import { formats } from '../server/actions.js'
import { workspace } from '../server/db.js'
const env = {
  ENABLE_GMAIL_SEND: 'true',
  GMAIL_FROM: 'operations@demo.test',
  GMAIL_TEST_RECIPIENT: 'tester@demo.test',
  GMAIL_TEST_REFERENCE: 'ML-10001',
  GMAIL_AUTO_STATUS_AFTER: '2026-06-01T00:00:00Z',
}
const cfg = gmailConfig(env)
const msg = {
  ...data,
  source: 'Gmail',
  direction: 'IN',
  sender: cfg.to,
  customer_email: cfg.to,
  message_id: 'gmail-1234567890abcdef',
  subject: 'Re: ML-10001',
  inbound_body: 'Where is my shipment?',
  received_at: '2026-06-02T09:00:00Z',
  version: 1,
  status: 'APPROVED',
  shipment_status: 'In transit',
  body: 'The approved text.',
  approved_body: 'The approved text.',
}
const send = { version: 1, recipient: cfg.to, confirm: true }
const original = {
  id: '1234567890abcdef',
  threadId: '1234567890abcded',
  from: [{ address: cfg.to }],
  headers: {
    'message-id': 'Message-ID: <abc@demo.test>',
    from: 'From: Customer <tester@demo.test>',
    'delivered-to': 'Delivered-To: operations@demo.test',
    'reply-to': 'Reply-To: other@demo.test',
    cc: 'Cc: copy@demo.test',
  },
}
test('Gmail requires a live opt-in, matching customer and a user confirmation', () => {
  assert.equal(gmailConfig({}), null)
  assert.equal(
    workspace(true, () => gmailConfig(env)),
    null,
  )
  assert.equal(gmailConfig({ ...env, ENABLE_DELIVERY: 'true' }), null)
  assert.equal(formats.gmailSend.safeParse({ id: 1, ...send, automatic: true }).success, false)
  assert.equal(formats.gmailSend.safeParse({ id: 1, recipient: cfg.to, version: 1 }).success, false)
  assert.throws(() => authorize('gmailSend', { role: 'Operator' }))
  for (const bad of [
    { source: 'Manual' },
    { sender: 'other@demo.test' },
    { customer_email: 'other@demo.test' },
    { subject: 'ML-100010' },
    { direction: 'OUT' },
    { message_id: 'manual-12345' },
  ])
    assert(!eligibleGmail({ ...msg, ...bad }, cfg))
})
test('one approved version and one matching local preview are eligible, uncertain or sent mail is blocked', () => {
  assert.equal(checkApproval(msg, send, cfg), null)
  const preview = {
    ...msg,
    status: 'PREVIEWED',
    preview_status: 'PREVIEWED',
    preview_source: 'Local outbox',
    preview_to: cfg.to,
    preview_body: msg.body,
    outgoing_id: 4,
  }
  assert.equal(checkApproval(preview, send, cfg), null)
  assert(checkApproval({ ...preview, preview_body: 'modified' }, send, cfg))
  for (const status of ['PENDING', 'REJECTED', 'SENDING', 'SENT', 'CHECK_DELIVERY'])
    assert(checkApproval({ ...msg, status }, send, cfg))
  assert(checkApproval({ ...msg, approved_body: 'another text' }, send, cfg))
  assert(checkApproval(msg, { ...send, version: 2 }, cfg))
  assert(checkApproval(msg, { ...send, recipient: 'different@demo.test' }, cfg))
})
test('reply uses exactly the original Gmail message and approved text', () => {
  const mail = composeReply(msg, cfg, original)
  assert.equal(mail.threadId, original.threadId)
  assert.equal(mail.originalId, original.id)
  assert.equal(mail.text, msg.body)
  assert.equal(mail.subject, 'Re: ML-10001')
  assert(!JSON.stringify(mail).includes('other@'))
  assert.throws(() =>
    composeReply(msg, cfg, {
      ...original,
      headers: { ...original.headers, 'delivered-to': 'Delivered-To: other@demo.test' },
    }),
  )
  assert.throws(() => composeReply(msg, cfg, { ...original, id: 'wrong' }))
  assert.throws(() =>
    composeReply(msg, cfg, { ...original, from: [...original.from, { address: 'other@demo.test' }] }),
  )
})
test('only new direct tracking questions qualify for automatic replies', () => {
  assert(automaticStatus(msg, cfg))
  assert(!automaticStatus({ ...msg, received_at: '2026-05-21T08:44:00Z' }, cfg))
  for (const text of [
    'Where is the shipment?',
    'What is the current location?',
    'Please confirm ETA',
    'Where is my shipment ML-10001?',
    'what is the status of ML-10001?',
  ])
    assert(asksForStatus('ML-10001', text, cfg.reference), text)
  for (const text of [
    'Thanks!\nOn Sat, Bob wrote:\n> Where is my shipment?',
    'Quote and status please',
    'Where is ML-20002?',
    'Where is the office?',
    'When is the meeting?',
    'Please cancel this shipment',
    'Where is my shipment? Also change the address.',
    'OK',
  ])
    assert(!asksForStatus('Re: ML-10001', text, cfg.reference), text)
  assert(!asksForStatus('Fwd: ML-10001', 'Where is my shipment?', cfg.reference))
})
test('status templates avoid fictitious locations, stale dates and automated response loops', async () => {
  const now = new Date('2026-12-26T00:00:00Z')
  const s = { ...msg, status: 'In transit', eta: '2027-01-10' }
  const text = statusText(s, now)
  assert(text.includes('10 January 2027') && text.includes('do not have a confirmed current location'))
  assert(!statusText({ ...s, eta: '2025-01-10' }, now).includes('2025'))
  assert(
    statusText({ ...s, last_location: 'Chennai port', location_at: now }, now).includes('Chennai port'),
  )
  const auto = {
    ...msg,
    engine: 'Shipment status template',
    status: 'PENDING',
    body: statusText({ ...s, eta: null }),
  }
  assert.equal(checkApproval(auto, { ...send, automatic: true }, cfg), null)
  assert(checkApproval({ ...auto, shipment_status: 'Delivered' }, { ...send, automatic: true }, cfg))
  const meta = {
    ...original,
    headers: { ...original.headers, 'auto-submitted': 'Auto-Submitted: auto-replied' },
  }
  assert.throws(() => composeReply(auto, cfg, meta, true))
  assert.equal(composeReply(auto, cfg, original, true).text, auto.body)
})

import { calculate } from '../server/desk.js'
test('charge arithmetic rounds once after markup and refuses an empty rate', () => {
  const charges = { freight: 0.1, originFees: 0.2, destinationFees: 0.7, other: 0, markup: 12.5 }
  assert.deepEqual(calculate(charges), { cost: 1, selling: 1.13 })
  assert.throws(
    () => calculate({ ...charges, freight: 0, originFees: 0, destinationFees: 0 }),
    /verified charges/,
  )
})

import { enquiryRequest, submissionInput } from '../server/milog-enquiry.js'

test('MiLog requires an owner, current verified Gmail enquiry and explicit confirmation', () => {
  const details = { origin: 'Chennai', destination: 'Dubai', mode: 'Ocean', cargo: 'Private cargo' }
  const e = {
    id: 9,
    reference: 'ENQ-ABCDEF00',
    revision: 2,
    source: 'Gmail',
    contact: 'Test Sender',
    email: 'test@demo.example',
    milog_verified: true,
    details,
    state: 'SENT',
  }
  const input = submissionInput.parse({
    id: e.id,
    reference: e.reference,
    revision: 2,
    from: 'in',
    to: 'ae',
    test: true,
    confirm: true,
  })
  assert.throws(() => authorize('milogEnquiry', { role: 'Operator' }))
  for (const change of [
    { from: 'India' },
    { to: '' },
    { confirm: false },
    { email: 'other@demo.example' },
    { revision: 0 },
    { test: undefined },
  ])
    assert(!submissionInput.safeParse({ ...input, ...change }).success)
  for (const change of [
    { source: 'Website' },
    { milog_verified: false },
    { state: 'CLOSED' },
    { revision: 3 },
    { id: 8 },
    { details: { ...details, mode: '' } },
    { details: { ...details, origin: 'x\ny' } },
    { contact: '' },
  ])
    assert.equal(enquiryRequest({ ...e, ...change }, input), null)
  const { body } = enquiryRequest(e, input)
  assert.deepEqual(body, {
    name: 'Test Sender [TEST · ENQ-ABCDEF00]',
    email: e.email,
    from_country: 'IN',
    to_country: 'AE',
    from_city: 'Chennai',
    to_city: 'Dubai',
    shipment_type: 'sea',
    message:
      'TEST · ENQ-ABCDEF00 · Chennai → Dubai · Ocean · Integration test only. No booking or quotation required.',
  })
})

test('A lead receipt prevents a second write even before the quote is in the register', async () => {
  let reads = 0
  const r = await createOrFind(
    {},
    {},
    async () => {
      reads++
      return []
    },
    async () => new Response(JSON.stringify({ lead_id: 123 }), { status: 201 }),
    'demo',
  )
  assert.equal(r.state, 'LINKED')
  assert.equal(r.external_id, '123')
  assert.equal(reads, 1)
})

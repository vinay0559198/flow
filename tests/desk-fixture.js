// Loaded after the status fixture, only in the isolated test containers.
const { deskCallback, deskMail, readQuoteMail } = await import('./server/desk.js')
const { transaction } = await import('./server/db.js')
Object.assign(process.env, {
  FLOW_QUOTE_SCOPE: 'any',
  FLOW_QUOTE_AFTER: new Date(Date.now() - 100000).toISOString(),
})
const msg = {
  id: 'fbaabc001aaabab1',
  threadId: 'abcd001aaabab124',
  subject: 'Urgent FLOW-QUOTE',
  date: new Date().toISOString(),
  from: { value: [{ address: recipient, name: 'Test Sender' }] },
  text: 'Origin: Chennai\nDestination: Dubai\nMode: Air\nCargo: Tea\nWeight: 90 kg\nDimensions: 3 pallets\nPickup: tomorrow\nDocuments: invoice',
}
assert((await readQuoteMail({ ...msg, subject: 'other' })).ignored)
assert((await readQuoteMail({ ...msg, date: '2000-01-01' })).ignored)
const start = await readQuoteMail(msg)
assert(start.gmail_job)
assert((await readQuoteMail(msg)).duplicate)
const originalMail = { ...original, id: msg.id, threadId: msg.threadId }
async function simulate(key, path, opts = {}) {
  return transaction(async (c) =>
    deskMail(
      c,
      path,
      { id: key, ...opts },
      await one(c, 'SELECT * FROM jobs WHERE id=$1 FOR UPDATE', [key]),
    ),
  )
}
async function deliverQuote(key, pattern, outId) {
  const begin = await simulate(key, 'gmail-start')
  assert.equal(begin.originalId, msg.id)
  const responses = await Promise.all(
    [1, 2].map(() =>
      simulate(key, 'gmail-prepare', { original: originalMail, attachmentSupport: 'pdf-v1' }),
    ),
  )
  const bodies = responses.filter((r) => r.text)
  assert.equal(bodies.length, 1, responses.map((r) => r.error).join(' '))
  assert.match(bodies[0].text, pattern)
  const payload = bodies[0]
  if (payload.filename) {
    const db = await one(live, 'SELECT * FROM quotation_documents WHERE filename=$1', [payload.filename])
    const bytes = Buffer.from(payload.pdf, 'base64')
    assert(db.content.equals(bytes) && bytes.subarray(0, 5).toString() === '%PDF-')
    assert.match(payload.text, /please reply to confirm/i)
    assert(!payload.text.includes('markup'))
  } else assert(!payload.pdf && /Thank you for contacting/.test(payload.text))
  const end = await simulate(key, 'gmail-receipt', { messageId: outId, threadId: msg.threadId })
  assert.equal(end.state, 'SENT')
}
await deliverQuote(start.gmail_job, /Thank you for contacting us/, 'abcefaaa12344933')
const staffId = (await one(live, "SELECT id FROM users WHERE role='Operator' ORDER BY id LIMIT 1")).id
async function command(op, payload, actor = staffId) {
  const id = randomUUID()
  await live.query("INSERT INTO jobs(id,kind,input,actor) VALUES ($1,'desk',$2,$3)", [
    id,
    { op, payload },
    actor,
  ])
  return deskCallback('desk', { id })
}
const rates = {
  carrier: 'Test',
  service: 'Economy',
  freight: 300,
  originFees: 25,
  destinationFees: 45,
  other: 30,
  markup: 15,
  currency: 'USD',
  validity: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
  terms: 'Subject to space',
}
const target = { enquiry: start.enquiry, revision: 1 }
const draft = await command('build', { ...target, previous: 0, rates })
assert.equal(draft.version, 1, JSON.stringify(draft))
const confirm = { ...target, quote: draft.id, recipient, version: 1, confirm: true }
assert((await command('send', confirm)).error)
assert((await command('approve', { ...confirm, recipient: 'other@demo.test' })).error)
assert((await command('approve', confirm)).approved)
const newer = await command('build', { ...target, previous: 1, rates })
assert((await command('send', confirm)).error)
const valid = { ...confirm, version: 2, quote: newer.id }
assert((await command('approve', valid)).approved)
assert((await command('send', valid, 1)).error)
const storedPDF = await one(live, 'SELECT * FROM quotation_documents WHERE quote_id=$1', [valid.quote])
assert.equal(storedPDF.filename, 'Flow-Quotation-' + start.reference + '-v2.pdf')
await live.query("UPDATE quotation_documents SET content='invalid' WHERE quote_id=$1", [valid.quote])
assert((await command('send', valid)).error)
await live.query('UPDATE quotation_documents SET content=$1 WHERE quote_id=$2', [
  storedPDF.content,
  valid.quote,
])
const ready = await command('send', valid)
await deliverQuote(ready.gmail_job, /USD 460.00/, 'abcefaaa12344934')
assert((await command('send', valid)).error)
assert((await command('pdfCopy', { ...valid, digest: storedPDF.digest })).error)
const sent = await one(live, 'SELECT * FROM emails WHERE message_id=$1', ['quote-' + valid.quote])
assert.deepEqual(sent.attachments, [storedPDF.filename])
// No credentials or remote endpoints. Exercise the real database and the reservation lock.
const { submitEnquiry } = await import('./server/milog-enquiry.js')
const milogTestInput = {
  id: start.enquiry,
  reference: start.reference,
  revision: 1,
  from: 'IN',
  to: 'AE',
  test: true,
  confirm: true,
}
async function miJob(changes = {}, actor = 1) {
  const id = randomUUID()
  await live.query("INSERT INTO jobs(id,kind,input,actor) VALUES ($1,'milogEnquiry',$2,$3)", [
    id,
    { ...milogTestInput, ...changes },
    actor,
  ])
  return id
}
let posts = 0,
  refreshes = 0
const miService = {
  config: () => ({ enabled: true }),
  submit: async (s, body) => {
    posts++
    assert.equal(body.email, recipient)
    assert.equal(body.shipment_type, 'air')
    assert.equal(body.name, 'Test Sender [TEST · ' + start.reference + ']')
    assert(!JSON.stringify(body).includes('460.00'))
    return { state: 'LINKED', external_id: 'demo-receipt', detail: 'Submitted to MiLog' }
  },
  refresh: async () => {
    refreshes++
  },
}
assert.equal((await submitEnquiry(await miJob({}, staffId), miService)).status, 403)
assert.equal((await submitEnquiry(await miJob({ revision: 2 }), miService)).status, 409)
assert.equal(posts, 0)
const miJobs = await Promise.all([miJob(), miJob()])
const receipts = await Promise.all(miJobs.map((id) => submitEnquiry(id, miService)))
assert(receipts.some((r) => r.linked && r.external_id === 'demo-receipt'))
assert((await submitEnquiry(miJobs[receipts.findIndex((r) => r.linked)], miService)).linked)
assert((await submitEnquiry(await miJob(), miService)).existing)
assert.equal(posts, 1)
assert.equal(refreshes, 1)
console.log(
  'PASS · One MiLog submission per verified enquiry across concurrent requests and webhook retries',
)
// Simulate a historical text quote and authorize exactly one matching PDF copy.
await live.query('UPDATE quote_approvals SET pdf_digest=NULL WHERE quote_id=$1', [valid.quote])
await live.query('UPDATE emails SET body=(SELECT body FROM quotations WHERE id=$1) WHERE id=$2', [
  valid.quote,
  sent.id,
])
const legacy = { ...valid, digest: storedPDF.digest }
const resend = await command('pdfCopy', legacy)
assert(resend.gmail_job)
await deliverQuote(resend.gmail_job, /PDF copy/, 'abcefaaa12344935')
assert((await command('pdfCopy', legacy)).error)
assert.equal(
  (await one(live, 'SELECT outgoing_id FROM quotations WHERE id=$1', [valid.quote])).outgoing_id,
  sent.id,
)
console.log(
  'PASS · Stored PDF content, approval integrity, customer cover, attachment and single historical copy',
)
await live.query("UPDATE quotations SET sent_at=now()-interval '3 days' WHERE status='SENT'")
await deskCallback('desk-due', {})
await deskCallback('desk-due', {})
assert.equal((await one(live, "SELECT count(*)::int AS n FROM tasks WHERE kind LIKE 'REMIND-%'")).n, 2)
const again = await readQuoteMail({
  ...msg,
  id: 'fbaabc001aaabab2',
  text: 'Thanks, please arrange pickup',
})
assert(!again.gmail_job && again.enquiry === start.enquiry)
assert.equal(
  (await one(live, "SELECT count(*)::int AS n FROM tasks WHERE kind LIKE 'REMIND-%' AND status='OPEN'"))
    .n,
  0,
)
const web = {
  key: randomUUID(),
  contact: 'Web test',
  email: recipient,
  origin: 'A',
  destination: 'B',
  mode: 'Air',
  cargo: 'Tea',
  notes: 'Pick up please',
}
const req = await command('submit', web, null)
assert(req.reference && !req.gmail_job)
const second = await command('submit', web, null)
assert(second.duplicate && second.reference === req.reference)
assert((await command('build', { enquiry: req.enquiry, revision: 1, previous: 0, rates })).error)
const blocked = await readQuoteMail({ ...msg, id: 'fbaabc001aaabab3', threadId: 'abcd001aaabab125' })
const held = await simulate(blocked.gmail_job, 'gmail-prepare', {
  original: {
    ...originalMail,
    threadId: 'abcd001aaabab125',
    id: 'fbaabc001aaabab3',
    headers: { ...original.headers, 'auto-submitted': 'Auto-Submitted: auto-replied' },
  },
})
assert(held.error && !held.text)
const different = 'other@demo.test'
const otherMail = {
  ...msg,
  from: { value: [{ address: different, name: 'Another Customer' }] },
  id: 'fbaabc001aaabab4',
  threadId: 'abcd001aaabab126',
}
const differentSender = await readQuoteMail(otherMail)
assert(differentSender.gmail_job)
const check = await simulate(differentSender.gmail_job, 'gmail-prepare', {
  original: {
    ...originalMail,
    from: otherMail.from.value,
    id: otherMail.id,
    threadId: otherMail.threadId,
    headers: { ...original.headers, from: 'From: ' + different },
  },
})
assert.match(check.text, /Dear Another Customer/)
const pending = await simulate(differentSender.gmail_job, 'gmail-receipt', {
  messageId: '',
  threadId: otherMail.threadId,
})
assert.equal(pending.state, 'CHECK_DELIVERY')
for (const item of [req, blocked, differentSender]) {
  const result = await submitEnquiry(
    await miJob({ id: item.enquiry, reference: item.reference }),
    miService,
  )
  assert(result.error)
}
assert.equal(posts, 1)
console.log('PASS · Website, auto-reply and unconfirmed delivery cannot submit to MiLog')
assert((await simulate(differentSender.gmail_job, 'gmail-start')).error)
assert(
  (
    await one(live, 'SELECT count(*)::int AS n FROM desk_errors WHERE enquiry_id=$1', [
      differentSender.enquiry,
    ])
  ).n === 1,
)
console.log(
  'PASS · Enquiry deduplication, scoped acknowledgement, versioning, employee and recipient checks, simulated quote receipt, reminders, replies, web intake and automated-mail hold.',
)
process.exit(0)

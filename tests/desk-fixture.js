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
    [1, 2].map(() => simulate(key, 'gmail-prepare', { original: originalMail })),
  )
  const bodies = responses.filter((r) => r.text)
  assert.equal(bodies.length, 1, JSON.stringify(responses))
  assert.match(bodies[0].text, pattern)
  const end = await simulate(key, 'gmail-receipt', { messageId: outId, threadId: msg.threadId })
  assert.equal(end.state, 'SENT')
}
await deliverQuote(start.gmail_job, /Thank you for contacting us/, 'abcefaaa12344933')
async function command(op, payload, actor = 2) {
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
const ready = await command('send', valid)
await deliverQuote(ready.gmail_job, /USD 460.00/, 'abcefaaa12344934')
assert((await command('send', valid)).error)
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

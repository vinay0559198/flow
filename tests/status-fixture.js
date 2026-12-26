// Only used as stdin for tests/auto-status.js in the offline test container.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
assert.equal(process.env.PGHOST, '127.0.0.1')
assert.equal(process.env.PGDATABASE, 'postgres')
assert.equal(process.env.N8N_URL, undefined)
const recipient = 'tester@demo.test',
  mailbox = 'ops@demo.test'
Object.assign(process.env, {
  ADMIN_PASSWORD: randomUUID(),
  STAFF_PASSWORD: randomUUID(),
  READER_PASSWORD: randomUUID(),
  FLOW_KEY: randomUUID(),
  ENABLE_GMAIL_SEND: 'true',
  GMAIL_FROM: mailbox,
  GMAIL_TEST_RECIPIENT: recipient,
  GMAIL_TEST_REFERENCE: 'ML-10001',
  GMAIL_AUTO_STATUS_AFTER: '2026-01-01T00:00:00Z',
})
const { init, live, one } = await import('./server/db.js')
const { callback } = await import('./server/actions.js')
await init()
await live.query("INSERT INTO customers(name,email) VALUES ('Example', $1)", [recipient])
await live.query(
  "INSERT INTO shipments(reference,customer_id,origin,destination,mode,status,eta,last_location,location_at,source) VALUES ('ML-10001',1,'Chennai','Dubai','Ocean','In transit',current_date+5,'Chennai port',now(),'Manual')",
)
const receive = async (messageId, body) => {
  const { id } = await callback('gmail', {
    message: {
      id: messageId,
      from: { value: [{ address: recipient }] },
      subject: 'ML-10001',
      text: body,
      date: new Date().toISOString(),
    },
    attachments: [],
  })
  const result = await callback('classify', { id })
  if (result.duplicate) return result
  const matched = await one(live, 'select shipment_id from automation.flow_matches where id=$1', [id])
  return callback('draft', { id, shipment_id: matched.shipment_id })
}
const original = {
  id: '1234567890abcdef',
  threadId: '1234567890abcdea',
  from: [{ address: recipient }],
  headers: {
    'message-id': 'Message-ID: <demo@demo.test>',
    from: 'From: ' + recipient,
    'delivered-to': 'Delivered-To: ' + mailbox,
  },
}
const first = await receive(original.id, 'Where is my shipment?')
assert(first.gmail_job)
const id = first.gmail_job
const prior = await callback('gmail-start', { id })
assert.equal(prior.originalId, original.id)
const prepared = await Promise.all([
  callback('gmail-prepare', { id, original }),
  callback('gmail-prepare', { id, original }),
])
assert.equal(prepared.filter((p) => p.text).length, 1)
const reply = prepared.find((p) => p.text)
assert.match(reply.text, /Chennai port/)
assert.match(reply.text, /in transit/)
assert.match(reply.text, /Estimated arrival/)
assert.equal(reply.threadId, original.threadId)
const ack = await callback('gmail-receipt', {
  id,
  threadId: original.threadId,
  messageId: '1234567890abcde1',
})
assert.equal(ack.state, 'SENT')
assert((await receive(original.id, 'Where is my shipment?')).duplicate)
assert((await callback('gmail-prepare', { id, original })).error)
assert.equal((await one(live, "SELECT count(*)::int AS n FROM emails WHERE direction='OUT'")).n, 1)
assert.equal(
  (await one(live, 'SELECT status FROM emails WHERE id=$1', [first.email_id])).status,
  'AUTO_REPLIED',
)
const other = await receive('1234567890abcde2', 'Where is the shipment?')
assert(other.gmail_job)
await live.query("UPDATE shipments SET status='Delivered'")
const stale = await callback('gmail-start', { id: other.gmail_job })
assert(stale.error && !stale.originalId)
console.log(
  'PASS · Gmail intake, shipment lookup, status reply, simulated receipt, duplicate collision and changed shipment. No external messages.',
)
process.exit(0)

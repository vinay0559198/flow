// Only synthetic mail and local outbox in the isolated sample workspace.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
const env = process.env
if (
  ![
    'FLOW_TEST_OWNER',
    'FLOW_TEST_OWNER_PASSWORD',
    'FLOW_TEST_EMPLOYEE',
    'FLOW_TEST_EMPLOYEE_PASSWORD',
  ].every((k) => env[k])
)
  throw new Error(
    'Provide both test logins in temporary environment variables. See docs/integrations.md.',
  )
const origin = 'http://127.0.0.1:4337'
let cookie = ''
async function api(url, body, status = 200) {
  const res = await fetch(origin + '/api/' + url, {
    method: body ? 'POST' : 'GET',
    headers: {
      Origin: origin,
      Cookie: cookie,
      'Content-Type': 'application/json',
      'X-Workspace': 'sample',
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (res.headers.get('set-cookie')) cookie = res.headers.get('set-cookie').split(';')[0]
  const data = await res.json()
  assert.equal(res.status, status, url + ' ' + res.status + ' ' + (data.error || ''))
  console.log('✓', url, status)
  return data
}
await api('dashboard', null, 401)
await api('login', { login: env.FLOW_TEST_OWNER, password: env.FLOW_TEST_OWNER_PASSWORD })
const initial = await api('dashboard')
assert.equal(initial.mode, 'sample')
assert.equal(initial.delivery, false)
console.log('services', initial.n8n, initial.ai, initial.milog?.success)
const uid = randomUUID()
const msg = {
  message_id: uid,
  sender: 'sofia.lind@nordictimber.example',
  sender_name: 'Sofia Lind',
  subject: 'Arrival window for Warsaw',
  body: 'Hi, could you please confirm the latest ETA for shipment ML-40817 to Warsaw? We need to plan unloading today. Thanks, Sofia',
}
const first = await api('emails/process', msg)
assert.ok(first.draft_id)
const again = await api('emails/process', msg)
assert.ok(again.duplicate && first.email_id === again.email_id)
const dash = await api('dashboard')
const email = dash.emails.find((e) => e.id === first.email_id)
const draft = dash.drafts.find((d) => d.id === first.draft_id)
console.log('Classification:', email.category, email.engine, 'Draft:', draft.engine, draft.body)
const endpoint = 'drafts/' + first.draft_id + '/'
const v = { version: 1 }
await api(endpoint + 'send', v, 409)
await api(endpoint + 'approve', v)
await api(endpoint + 'edit', { ...v, body: draft.body + '\nOperations desk' })
await api(endpoint + 'send', v, 409)
await api(endpoint + 'send', { version: 2 }, 409)
await api(endpoint + 'reject', { version: 2, reason: 'Update signature' })
await api(endpoint + 'edit', { version: 2, body: draft.body })
await api(endpoint + 'approve', { version: 3 })
const sent = await api(endpoint + 'send', { version: 3 })
assert.equal(sent.state, 'PREVIEWED')
await api(endpoint + 'send', { version: 3 }, 409)
const unmatched = await api('emails/process', {
  ...msg,
  message_id: uid + '-2',
  sender: 'operations@unknown.example',
  sender_name: 'Hailey Moore',
})
assert.ok(unmatched.task_id && !unmatched.draft_id)
await api(
  'emails/' + unmatched.email_id + '/link',
  { shipment_id: initial.shipments.find((s) => s.reference === 'ML-40817').id },
  400,
)
await api('tasks/' + unmatched.task_id + '/complete', {})
const task = await api('tasks', {
  title: 'Confirm delivery slot in Warsaw',
  assignee: initial.me.id,
  due_at: new Date().toISOString(),
  priority: 'Normal',
})
await api('tasks/' + task.task_id + '/complete', {})
await api('login', { login: env.FLOW_TEST_EMPLOYEE, password: env.FLOW_TEST_EMPLOYEE_PASSWORD })
await api(endpoint + 'approve', v, 403)
await api('logout', {})
console.log('Integration suite passed. Sample message ID', uid)

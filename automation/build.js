// Generate one editable n8n workflow. Credentials are references, never values.
import { writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
const nodes = [],
  connections = {}
const http = { httpHeaderAuth: { name: 'Flow · Private API', id: 'FFlowHeader2026A' } }
const db = { postgres: { name: 'Flow · Read-only views', id: 'FFlowReader2026A' } }
function add(name, type, typeVersion, x, y, parameters, extra = {}) {
  nodes.push({
    name,
    type: 'n8n-nodes-base.' + type,
    typeVersion,
    parameters,
    id: randomUUID(),
    position: [x, y],
    ...extra,
  })
  return name
}
function connect(left, right, slot = 0) {
  const main = (connections[left] ??= { main: [] }).main
  while (main.length <= slot) main.push([])
  main[slot].push({ node: right, type: 'main', index: 0 })
}
function query(name, x, y, sql, value = '$json.id') {
  return add(
    name,
    'postgres',
    2.6,
    x,
    y,
    {
      operation: 'executeQuery',
      query: sql,
      options: value
        ? { queryReplacement: '={{ [' + value + '] }}', queryBatching: 'independently' }
        : {},
    },
    { credentials: db },
  )
}
function api(name, x, y, path, body = '{ id: $json.id }') {
  return add(
    name,
    'httpRequest',
    4.2,
    x,
    y,
    {
      method: 'POST',
      url: 'http://flow-app:4338/' + path,
      authentication: 'genericCredentialType',
      genericAuthType: 'httpHeaderAuth',
      sendBody: true,
      specifyBody: 'json',
      jsonBody: '={{ ' + body + ' }}',
      options: { timeout: 125000 },
    },
    { credentials: http },
  )
}
function branch(name, x, y, expr) {
  return add(name, 'if', 2.2, x, y, {
    conditions: {
      options: { caseSensitive: true, leftValue: '', typeValidation: 'strict', version: 2 },
      conditions: [
        {
          id: randomUUID(),
          leftValue: '={{ ' + expr + ' }}',
          rightValue: '',
          operator: { type: 'boolean', operation: 'true', singleValue: true },
        },
      ],
      combinator: 'and',
    },
    options: {},
  })
}
function note(x, y, width, height, color, content) {
  add('Guide ' + nodes.length, 'stickyNote', 1, x, y, { content, width, height, color })
}
note(
  -80,
  -450,
  670,
  730,
  5,
  '## 01  ·  Intake\nWeb app events carry a job ID only. Enable Gmail after connecting OAuth and publishing the workflow.',
)
note(
  620,
  -450,
  1690,
  610,
  4,
  '## 02  ·  Email intelligence\nCheck message ID → classify with local Ollama → verify customer and shipment → prepare a reply or request manual matching.',
)
note(
  620,
  205,
  1190,
  615,
  6,
  '## 03  ·  Employee actions\nThe API locks each job and validates employee permissions, approval and version again before acting.',
)
note(
  -80,
  865,
  1240,
  580,
  3,
  '## 04  ·  Follow-ups\nSync MiLog requests and notify employees once per overdue task.',
)
const webhook = add(
  'Web app event',
  'webhook',
  2.1,
  0,
  100,
  {
    httpMethod: 'POST',
    path: 'flow-v1-event',
    authentication: 'headerAuth',
    responseMode: 'lastNode',
    options: {},
  },
  { webhookId: randomUUID(), credentials: http },
)
const gmail = add(
  'Gmail · connect OAuth',
  'gmailTrigger',
  1.3,
  -475,
  -260,
  {
    pollTimes: { item: [{ mode: 'everyMinute' }] },
    simple: false,
    filters: { q: 'in:inbox -from:me subject:"ML-10001"', readStatus: 'both' },
    options: { downloadAttachments: false },
  },
  { disabled: true },
)
const normalize = api(
  'Normalize Gmail message',
  415,
  -260,
  'gmail',
  '{ message:$json, attachments: Object.values($binary || {}).map(b => b.fileName || "Attachment") }',
)
const load = query(
  'Load authorized job',
  410,
  100,
  'SELECT id, kind, message_id FROM flow_queue WHERE id=$1::uuid',
  '$json.body?.id || $json.id',
)
const inbox = branch('Incoming email?', 700, 80, "$json.kind === 'intake'")
const unique = query(
  'Check message ID',
  930,
  -140,
  'SELECT q.id, m.id AS existing FROM flow_queue q LEFT JOIN flow_messages m ON m.demo=q.demo AND m.message_id=q.message_id WHERE q.id=$1::uuid',
)
const duplicate = branch('Already received?', 1160, -140, '!!$json.existing')
const skip = api('Return original record', 1390, -315, 'duplicate')
const cls = api('Classify + parse JSON', 1390, -80, 'classify')
const lookup = query(
  'Match reference + sender',
  1620,
  -80,
  'SELECT q.id, m.shipment_id FROM flow_queue q LEFT JOIN flow_matches m ON q.id=m.id WHERE q.id=$1::uuid',
)
const found = branch('Verified shipment?', 1850, -80, '!!$json.shipment_id')
const draft = api(
  'Draft reply + save',
  2070,
  -250,
  'draft',
  '{id:$json.id, shipment_id:$json.shipment_id}',
)
const manual = api('Create matching task', 2070, 0, 'unmatched')
const task = branch('Task action?', 950, 380, "$json.kind.startsWith('task')")
const work = api('Assign or resolve task', 1210, 310, 'tasks')
const send = branch('Send request?', 1210, 600, "$json.kind === 'send'")
const delivery = api('Check approval + deliver', 1510, 430, 'send')
const review = api('Edit, review or link', 1510, 655, 'review')
const every = add('Every 30 minutes', 'scheduleTrigger', 1.2, 0, 1030, {
  rule: { interval: [{ field: 'minutes', minutesInterval: 30 }] },
})
const sync = api('Sync MiLog requests', 250, 1250, 'milog', '{}')
connect(every, sync)
const due = query(
  'Find overdue tasks',
  250,
  1030,
  "SELECT COALESCE(json_agg(json_build_object('id',id,'demo',demo)),'[]'::json) AS tasks FROM flow_due",
  null,
)
const pending = branch('Reminders due?', 530, 1030, '$json.tasks.length > 0')
const remind = api('Notify assignees', 820, 1005, 'reminders', '{ tasks:$json.tasks }')
note(
  2360,
  -450,
  875,
  740,
  5,
  '## 05  ·  MiLog requests\nThe owner confirms a verified Gmail enquiry in Flow. Configured shipment routes can also submit. Keep one receipt per enquiry or shipment and check the MiLog register.',
)
const eligible = branch('MiLog job ready?', 2440, -200, '!!$json.milog_job')
const managerRequest = add(
  'Owner · MiLog request',
  'webhook',
  2.1,
  2440,
  60,
  {
    httpMethod: 'POST',
    path: 'flow-v1-milog',
    authentication: 'headerAuth',
    responseMode: 'lastNode',
    options: {},
  },
  { webhookId: randomUUID(), credentials: http },
)
const write = api(
  'Create or link MiLog request',
  2860,
  -90,
  'milog-write',
  '{ id:$json.milog_job || $json.body?.id }',
)
connect(draft, eligible)
connect(eligible, write)
connect(managerRequest, write)
connect(webhook, load)
const checkSubject = branch(
  'Test subject only?',
  200,
  -260,
  '($json.subject || $json.Subject || "").toUpperCase().includes("ML-10001")',
)

connect(checkSubject, normalize)
connect(normalize, load)
connect(load, inbox)
connect(inbox, unique)
connect(unique, duplicate)
connect(duplicate, skip)
connect(duplicate, cls, 1)
connect(cls, lookup)
connect(lookup, found)
connect(found, draft)
connect(found, manual, 1)
connect(inbox, task, 1)
connect(task, work)
connect(task, send, 1)
connect(send, delivery)
connect(send, review, 1)
connect(every, due)
connect(due, pending)
connect(pending, remind)
// OAuth is assigned separately inside n8n. The web app and the trigger share this send branch.
note(
  1820,
  335,
  2850,
  790,
  2,
  '## 06  ·  Gmail delivery\nValidate the exact approved reply or a new scoped status question. Verify the account and thread. Reserve one message, send once and record Gmail’s receipt. No automatic retry.',
)
const gmailManager = add(
  'Manager · Gmail reply',
  'webhook',
  2.1,
  1880,
  835,
  {
    httpMethod: 'POST',
    path: 'flow-v1-gmail',
    authentication: 'headerAuth',
    responseMode: 'lastNode',
    options: {},
  },
  { webhookId: randomUUID(), credentials: http },
)
const autoReady = branch('Status reply ready?', 1880, 540, '!!$json.gmail_job')
const startSend = api(
  'Validate Gmail job',
  2130,
  675,
  'gmail-start',
  '{id:$json.gmail_job || $json.body?.id}',
)
const authorized = branch('Gmail job valid?', 2360, 675, '!!$json.originalId')
// The same credential that received the scoped email must also own the original message.
// Gmail 2.1 with sender-only replies uses From and never expands Reply-To or other recipients.
const source = add(
  'Read original headers',
  'gmail',
  2.1,
  2680,
  565,
  {
    authentication: 'oAuth2',
    resource: 'message',
    operation: 'get',
    messageId: '={{ $json.originalId }}',
    simple: false,
    options: { downloadAttachments: false },
  },
  { retryOnFail: false, onError: 'continueRegularOutput' },
)
const reserve = api(
  'Reserve verified reply',
  3030,
  565,
  'gmail-prepare',
  "{id:$('Validate Gmail job').item.json.id,attachmentSupport:'pdf-v1',original:{id:$json.id,threadId:$json.threadId,headers:$json.headers || null,from:$json.from?.value || [],to:$json.to?.value || [],errorKind:String($json.error?.message || $json.error || '').slice(0,200) } }",
)
const approved = branch(
  'Ready to send once?',
  3260,
  565,
  '!!$json.text && !!$json.originalId && !!$json.threadId',
)
const sendOnce = add(
  'Gmail · Send in thread',
  'gmail',
  2.1,
  3940,
  780,
  {
    authentication: 'oAuth2',
    resource: 'message',
    operation: 'reply',
    messageId: '={{ $json.originalId }}',
    emailType: 'text',
    message: '={{ $json.text }}',
    options: { replyToSenderOnly: true },
  },
  { retryOnFail: false, onError: 'continueRegularOutput' },
)
const receipt = api(
  'Record Gmail receipt',
  4320,
  645,
  'gmail-receipt',
  "{id:$('Reserve verified reply').item.json.id,messageId:$json.id || '',threadId:$json.threadId || ''}",
)
const held = add('No email sent', 'noOp', 1, 3500, 860, {})
connect(approved, held, 1)
connect(authorized, held, 1)
connect(draft, autoReady)
connect(autoReady, startSend)
connect(gmailManager, startSend)
connect(startSend, authorized)
connect(authorized, source)
connect(source, reserve)
connect(reserve, approved)
const attachment = branch('Quotation PDF?', 3500, 535, '!!$json.pdf')
const convert = add('Prepare PDF attachment', 'convertToFile', 1.2, 3730, 505, {
  operation: 'toBinary',
  sourceProperty: 'pdf',
  binaryPropertyName: 'quotation',
  options: { fileName: '={{ $json.filename }}', mimeType: 'application/pdf' },
})
const sendPDF = add(
  'Gmail · Reply with PDF',
  'gmail',
  2.1,
  4000,
  505,
  {
    authentication: 'oAuth2',
    resource: 'message',
    operation: 'reply',
    messageId: "={{ $('Reserve verified reply').item.json.originalId }}",
    emailType: 'text',
    message: "={{ $('Reserve verified reply').item.json.text }}",
    options: {
      replyToSenderOnly: true,
      attachmentsUi: { attachmentsBinary: [{ property: 'quotation' }] },
    },
  },
  { retryOnFail: false, onError: 'continueRegularOutput' },
)
connect(approved, attachment)
connect(attachment, convert)
connect(convert, sendPDF)
connect(sendPDF, receipt)
connect(attachment, sendOnce, 1)
connect(sendOnce, receipt)

// The quote branch handles its own timestamp and sender checks and never enters shipment automation.
note(
  -82,
  -1010,
  1950,
  515,
  6,
  '## 07  ·  Enquiries and quotations\nOne acknowledgement per new Gmail thread. Enquiries, employee rates, versioned approvals and reminders live in PostgreSQL. Only approved quotes can reach the sender-only delivery branch.',
)
const quoteSubject = branch(
  'FLOW-QUOTE subject?',
  -230,
  -285,
  '/(?:^|[^A-Z0-9_-])FLOW-QUOTE(?:$|[^A-Z0-9_-])/i.test($json.subject || $json.Subject || "")',
)
const enquiryMail = api('Save enquiry or thread reply', 100, -750, 'desk-mail', '{ message:$json }')
const desk = add(
  'Website or quotation event',
  'webhook',
  2.1,
  480,
  -750,
  {
    httpMethod: 'POST',
    path: 'flow-v1-desk',
    authentication: 'headerAuth',
    responseMode: 'lastNode',
    options: {},
  },
  { webhookId: randomUUID(), credentials: http },
)
const deskProcess = api('Validate event and quote version', 790, -750, 'desk', '{ id:$json.body.id }')
const hasMail = branch('Acknowledgement or confirmed quote?', 1270, -750, '!!$json.gmail_job')
const done = add('Saved in Flow', 'noOp', 1, 1580, -620, {})
const monitor = api('Check replies and quote expiry', 600, 1250, 'desk-due', '{}')
connect(gmail, quoteSubject)
connect(quoteSubject, enquiryMail)
connect(quoteSubject, checkSubject, 1)
connect(desk, deskProcess)
connect(deskProcess, hasMail)
connect(enquiryMail, hasMail)
connect(hasMail, startSend)
connect(hasMail, done, 1)
connect(every, monitor)
const workflow = {
  id: 'Flow26Ops',
  name: 'Flow • Enquiries, quotes & shipment updates',
  nodes,
  connections,
  active: false,
  settings: {
    executionOrder: 'v1',
    timezone: 'Asia/Kolkata',
    saveDataSuccessExecution: 'none',
    saveDataErrorExecution: 'none',
    saveManualExecutions: false,
    executionTimeout: 300,
  },
}
writeFileSync(new URL('./flow.json', import.meta.url), JSON.stringify(workflow, null, 2) + '\n')

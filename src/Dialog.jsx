import React, { useState, useEffect, useRef } from 'react'
import Papa from 'papaparse'
import { Team, ChangePassword } from './Access'
import {
  X,
  Check,
  Sparkles,
  ExternalLink,
  Send,
  Loader2,
  ArrowRight,
  Plus,
  Clock3,
  Copy,
  Search,
  Upload,
  Mail,
  ChevronRight,
  Paperclip,
  AlertCircle,
  Download,
  FilePenLine,
} from 'lucide-react'
import {
  useApp,
  date,
  time,
  Badge,
  MailRows,
  Empty,
  icons,
  Avatar,
  pages,
  overdue,
  ago,
  MiLogLink,
  MiLogStatus,
} from './shared'
const fields = (e) => Object.fromEntries(new FormData(e.currentTarget))
const local = (v) => new Date(v - new Date(v).getTimezoneOffset() * 60000).toISOString().slice(0, 16)
const lookup = (rows, id) => rows.find((x) => x.id === id)
function Submit({ children, Icon = Check, waiting = 'Working…' }) {
  const { busy } = useApp()
  return (
    <button type="submit" className="btn primary" disabled={busy}>
      {busy ? <Loader2 className="spin" /> : <Icon />}
      {busy ? waiting : children}
    </button>
  )
}
function SelectShip({ rows, value, optional = false }) {
  return (
    <label>
      Shipment
      <select name="shipment_id" required={!optional} defaultValue={value || ''}>
        <option value="">{optional ? 'None' : 'Select a shipment'}</option>
        {rows.map((s) => (
          <option key={s.id} value={s.id}>
            {s.reference} · {s.origin} → {s.destination}
          </option>
        ))}
      </select>
    </label>
  )
}
function Intake() {
  const { show, act, mode, d } = useApp()
  const example =
    d.shipments.find((s) => s.reference === 'ML-40831' && s.source === 'Sample') || d.shipments[0]
  const [messageId] = useState(() => crypto.randomUUID())
  const [data, set] = useState({ sender: '', sender_name: '', subject: '', body: '' })
  const field = (k) => ({
    name: k,
    value: data[k],
    required: true,
    onChange: (e) => set({ ...data, [k]: e.target.value }),
  })
  function process(e) {
    e.preventDefault()
    const msg = fields(e)
    if (!msg.message_id) msg.message_id = messageId
    act(
      'emails/process',
      msg,
      (r) =>
        r.duplicate
          ? 'Already received'
          : r.draft_id
            ? 'Draft ready for review'
            : 'Shipment review task created',
      (r) => show('email', r.email_id),
    )
  }
  return (
    <form className="stack" onSubmit={process}>
      <div className="notice">
        {example
          ? 'For a reply draft, use the shipment’s customer email and include its reference in the message. '
          : 'No shipments yet. Add a shipment first to test a reply draft, or process an email now to create a shipment review task. '}
        {mode === 'sample' && example && (
          <button
            type="button"
            className="link"
            onClick={() =>
              set({
                sender_name: example.customer,
                sender: example.email,
                subject: example.destination + ' arrival confirmation',
                body: `Hello, can you confirm the latest ETA for ${example.reference} to ${example.destination}? We need to arrange a truck for pickup. Thank you.`,
              })
            }
          >
            Use a sample email <ArrowRight />
          </button>
        )}
      </div>
      <div className="two">
        <label>
          Sender name
          <input {...field('sender_name')} placeholder="Customer name" />
        </label>
        <label>
          Sender email
          <input type="email" {...field('sender')} placeholder="name@company.com" />
        </label>
      </div>
      <label>
        Subject
        <input {...field('subject')} placeholder="Shipment status request" />
      </label>
      <label>
        Message
        <textarea
          {...field('body')}
          rows="6"
          placeholder="Paste the email here, including its shipment reference."
        />
      </label>
      <label>
        Message ID (optional)
        <input name="message_id" placeholder="Use the original ID to prevent duplicates" />
      </label>
      <footer>
        <Submit Icon={Sparkles} waiting="Analyzing email…">
          Process email
        </Submit>
      </footer>
    </form>
  )
}
function Message({ id }) {
  const { d, manager, show, act, go } = useApp()
  const [confirmMi, setConfirmMi] = useState(false)
  const m = lookup(d.emails, id),
    valid = d.shipments.filter((s) => s.email === m.sender)
  const shipment = valid.find((s) => s.id === m.shipment_id)
  const rule = d.milogWrites.routes[m.reference]
  const linked = d.links.find((l) => l.shipment_id === m.shipment_id)
  return (
    <div className="stack">
      <div className="flex items-center gap-3">
        <Avatar name={m.sender_name} />
        <div className="min-w-0 grow">
          <strong>{m.sender_name}</strong>
          <div className="sub truncate">{m.recipient ? 'To ' + m.recipient : m.sender}</div>
        </div>
        <time>
          {date(m.received_at)} · {time(m.received_at)}
        </time>
      </div>
      <h2>{m.subject}</h2>
      {m.enquiry_id && (
        <button className="link" onClick={() => go('enquiries', m.enquiry_id)}>
          Open enquiry and quotation <ArrowRight />
        </button>
      )}
      <div className="flex flex-wrap gap-2">
        <Badge value={m.category || m.status} />
        {m.urgency && <Badge value={m.urgency} />}{' '}
        {m.shipment_id && (
          <button className="link" onClick={() => show('ship', m.shipment_id)}>
            {m.reference}
            <ChevronRight />
          </button>
        )}
      </div>
      <div className="message">{m.body}</div>
      {m.attachments.map((a, i) => (
        <span className="sub flex gap-2" key={i}>
          <Paperclip size={15} />
          {a}
        </span>
      ))}
      {m.summary && (
        <div className="notice purpleNote">
          <strong className="flex items-center gap-2">
            <Sparkles size={15} />
            Summary · {m.engine}
          </strong>
          <p>{m.summary}</p>
          <p>{m.requested_action}</p>
        </div>
      )}
      {d.mode === 'live' &&
        manager &&
        m.source === 'Gmail' &&
        shipment &&
        rule &&
        d.milogWrites.enabled && (
          <div className="notice">
            <strong>MiLog request · {m.reference}</strong>
            {linked && <MiLogStatus link={linked} />}
            {linked?.state === 'LINKED' ? (
              <MiLogLink link={linked} className="link mt-2" />
            ) : (
              (!linked || linked.state === 'REJECTED') &&
              (confirmMi ? (
                <div className="stack mt-2">
                  <p>
                    Create one {rule.test ? 'test ' : ''}request in MiLog for {shipment.customer} (
                    {shipment.email}), {shipment.origin} → {shipment.destination} by{' '}
                    {shipment.mode.toLowerCase()}? The email body stays here.
                  </p>
                  <footer>
                    <button className="btn" onClick={() => setConfirmMi(false)}>
                      Cancel
                    </button>
                    <button
                      className="btn primary"
                      onClick={() =>
                        act(
                          'emails/' + id + '/milog',
                          { confirm: true },
                          (r) => (r.existing ? 'Already linked to MiLog' : 'MiLog submission recorded'),
                          () => setConfirmMi(false),
                        )
                      }
                    >
                      Confirm creation
                    </button>
                  </footer>
                </div>
              ) : (
                <button className="link mt-2" onClick={() => setConfirmMi(true)}>
                  Create MiLog request <ArrowRight />
                </button>
              ))
            )}
          </div>
        )}
      {m.status === 'NEEDS_REVIEW' && (
        <div className="notice">
          <strong>Shipment review required</strong>
          <p>
            No verified match for {m.reference || 'this message'} and {m.sender}.
          </p>
          {manager && !!valid.length && (
            <form
              className="stack mt-3"
              onSubmit={(e) => {
                e.preventDefault()
                act(
                  'emails/' + id + '/link',
                  { shipment_id: Number(fields(e).shipment_id) },
                  'Shipment linked',
                  (r) => show('draft', r.draft_id),
                )
              }}
            >
              <SelectShip rows={valid} />
              <Submit waiting="Preparing reply…">Link and draft</Submit>
            </form>
          )}
          {manager && (
            <button
              className="link mt-2"
              onClick={() =>
                show('newShip', null, {
                  reference: m.reference,
                  customer: m.sender_name,
                  email: m.sender,
                  email_id: id,
                })
              }
            >
              <Plus />
              Add shipment
            </button>
          )}
        </div>
      )}
      <footer>
        <button
          className="btn"
          onClick={() =>
            show('newTask', null, {
              email_id: id,
              shipment_id: m.shipment_id,
              title: m.requested_action,
            })
          }
        >
          <Plus />
          Create task
        </button>
        {m.draft_id && (
          <button className="btn primary" onClick={() => show('draft', m.draft_id)}>
            <FilePenLine />
            {m.status === 'AUTO_REPLIED' ? 'View sent reply' : 'Review draft'}
          </button>
        )}
      </footer>
    </div>
  )
}
function Draft({ id }) {
  const { d, show, manager, act, busy } = useApp(),
    draft = lookup(d.drafts, id)
  const [base, setBase] = useState(draft),
    [body, setBody] = useState(draft.body),
    [intent, setIntent] = useState('')
  const dirty = base.body !== body,
    stale = base.version !== draft.version,
    editable = ['APPROVED', 'PENDING', 'REJECTED'].includes(draft.status)
  const gmail = d.gmail && draft.gmailEligible
  const perform = (kind, payload, info) =>
    act('drafts/' + id + '/' + kind, { version: base.version, ...payload }, info, () => {
      setIntent('')
      if (kind === 'edit') setBase({ ...base, version: base.version + 1, body })
    })
  return (
    <div className="stack">
      <div>
        <h2>{/^re\s*:/i.test(draft.subject) ? draft.subject : 'Re: ' + draft.subject}</h2>
        <div className="sub">
          To {draft.sender} · Version {draft.version} · {draft.engine}
        </div>
      </div>
      <div className="flex flex-wrap gap-3">
        <Badge value={draft.status} />
        <button className="link" onClick={() => show('email', draft.email_id)}>
          Original email
        </button>
        <button className="link" onClick={() => show('ship', draft.shipment_id)}>
          {draft.reference}
        </button>
      </div>
      {draft.status === 'PREVIEWED' && (
        <p className="notice">Saved on this Mac. The recipient has not been emailed.</p>
      )}
      {draft.gmail_id && (
        <p className="notice">
          Gmail accepted this reply for {draft.sender}. You can find it in Gmail Sent.
        </p>
      )}
      {['SENDING', 'CHECK_DELIVERY'].includes(draft.status) && (
        <p className="notice">
          Check Gmail Sent for this reply. Repeat sends are blocked while the result is uncertain.
        </p>
      )}
      {draft.reason && (
        <p className="notice">
          Rejected by {draft.reviewer} · {draft.reason}
        </p>
      )}
      <textarea
        aria-label="Reply"
        className="draftText"
        value={body}
        rows="11"
        readOnly={!editable || ['send', 'reject'].includes(intent) || busy}
        onChange={(e) => setBody(e.target.value)}
      />
      <details>
        <summary>Version history ({draft.versions.length})</summary>
        {draft.versions.map((v) => (
          <div key={v.version} className="message mt-2">
            <strong>Version {v.version}</strong>
            {v.body}
          </div>
        ))}
      </details>
      {stale ? (
        <p className="danger">This draft has changed. Reopen it to review the latest version.</p>
      ) : intent === 'reject' ? (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault()
            perform('reject', fields(e), 'Draft rejected')
          }}
        >
          <label>
            Reason for rejection
            <input name="reason" required maxLength={500} />
          </label>
          <footer>
            <button className="btn" type="button" onClick={() => setIntent('')}>
              Cancel
            </button>
            <Submit>Confirm rejection</Submit>
          </footer>
        </form>
      ) : intent === 'send' ? (
        <div className="stack">
          <p className="notice">
            {gmail
              ? 'Send this approved reply from ' +
                d.gmail.from +
                ' to ' +
                draft.sender +
                ' in the original Gmail thread?'
              : d.delivery
                ? 'Send this approved reply to ' + draft.sender + ' via SMTP?'
                : 'This saves the approved reply to your local outbox. No email will leave this Mac.'}
          </p>
          <footer>
            <button className="btn" onClick={() => setIntent('')}>
              Cancel
            </button>
            <button
              className="btn primary"
              disabled={busy}
              onClick={() =>
                gmail
                  ? perform('gmail', { confirm: true, recipient: draft.sender }, 'Sent via Gmail')
                  : perform('send', {}, d.delivery ? 'Email sent' : 'Saved to local outbox')
              }
            >
              <Send />
              {gmail ? 'Confirm Gmail send' : d.delivery ? 'Confirm send' : 'Save to local outbox'}
            </button>
          </footer>
        </div>
      ) : dirty ? (
        <>
          <p className="sub">Saving an edit requires a new approval.</p>
          <footer>
            <button className="btn" onClick={() => setBody(base.body)}>
              Discard edits
            </button>
            <button
              className="btn primary"
              disabled={!body.trim() || busy}
              onClick={() => perform('edit', { body }, 'New version saved')}
            >
              Save changes
            </button>
          </footer>
        </>
      ) : (
        <footer>
          <button
            className="btn mr-auto"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(body)
                setIntent('copied')
              } catch {
                setIntent('select')
              }
            }}
          >
            <Copy />
            {intent === 'copied' ? 'Copied' : intent === 'select' ? 'Select text manually' : 'Copy'}
          </button>
          {manager && draft.status === 'PENDING' && (
            <>
              <button className="btn reject" onClick={() => setIntent('reject')}>
                Reject
              </button>
              <button
                className="btn primary"
                disabled={busy}
                onClick={() => perform('approve', {}, 'Approved. Sending is a separate step.')}
              >
                <Check />
                Approve reply
              </button>
            </>
          )}
          {manager && (draft.status === 'APPROVED' || (gmail && draft.status === 'PREVIEWED')) && (
            <button className="btn primary" onClick={() => setIntent('send')}>
              <Send />
              {gmail ? 'Send via Gmail' : d.delivery ? 'Send reply' : 'Save locally'}
            </button>
          )}
        </footer>
      )}
    </div>
  )
}
function NewTask({ extra = {} }) {
  const { d, act } = useApp()
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault()
        const f = fields(e)
        act(
          'tasks',
          {
            ...f,
            assignee: +f.assignee,
            shipment_id: +f.shipment_id || null,
            email_id: extra.email_id,
            due_at: new Date(f.due_at).toISOString(),
          },
          'Task created',
        )
      }}
    >
      <label>
        Task name
        <input
          name="title"
          defaultValue={extra.title}
          maxLength={240}
          required
          placeholder="Confirm delivery with carrier"
        />
      </label>
      <SelectShip rows={d.shipments} value={extra.shipment_id} optional />
      <div className="two">
        <label>
          Assign to
          <select name="assignee" defaultValue={d.me.id}>
            {d.users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Priority
          <select name="priority">
            {['Normal', 'High', 'Urgent'].map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        </label>
      </div>
      <label>
        Due date and time
        <input
          type="datetime-local"
          name="due_at"
          required
          defaultValue={local(Date.now() + 2 * 3600000)}
        />
      </label>
      <p className="sub">
        n8n checks for overdue tasks every 30 minutes and adds a reminder for the assignee.
      </p>
      <footer>
        <Submit Icon={Plus}>Create task</Submit>
      </footer>
    </form>
  )
}
function Task({ id }) {
  const { d, act, show, manager } = useApp(),
    t = lookup(d.tasks, id)
  return (
    <div className="stack">
      <h2>{t.title}</h2>
      <p>
        {t.employee} · {t.priority} priority ·{' '}
        {t.status === 'DONE' ? 'Completed' : overdue(t) ? 'Overdue' : 'Open'}
      </p>
      <p>
        Due {date(t.due_at)} at {time(t.due_at)}
      </p>
      {t.email_id && (
        <button className="link" onClick={() => show('email', t.email_id)}>
          View email <ArrowRight />
        </button>
      )}
      {t.shipment_id && (
        <button className="link" onClick={() => show('ship', t.shipment_id)}>
          View {t.reference} <ArrowRight />
        </button>
      )}
      {t.status === 'OPEN' && (manager || d.me.id === t.assignee) && (
        <footer>
          <button
            className="btn primary"
            onClick={() => act('tasks/' + id + '/complete', {}, 'Task completed')}
          >
            <Check />
            Complete task
          </button>
        </footer>
      )}
    </div>
  )
}
function Shipment({ id }) {
  const { d, show, manager, flash } = useApp(),
    s = lookup(d.shipments, id)
  return (
    <div className="stack">
      <div className="flex items-center gap-3">
        <h2>{s.reference}</h2>
        <Badge value={s.status} />
      </div>
      <div className="notice">
        <strong>
          {s.origin} → {s.destination}
        </strong>
        <p>
          {s.mode} freight · ETA {date(s.eta, { dateStyle: 'medium' })}
        </p>
      </div>
      <p>
        {s.customer} · {s.email}
      </p>
      <div className="sub">Source · {s.source}</div>
      <p className="notice">
        {s.last_location
          ? 'Last reported location · ' +
            s.last_location +
            ' · ' +
            date(s.location_at, { dateStyle: 'medium' })
          : 'No confirmed location recorded. Status replies will use the route and available ETA.'}
      </p>
      <div className="flex gap-2 flex-wrap">
        <a
          className="btn"
          rel="noreferrer"
          target="_blank"
          href="https://portal.milog.org/track"
          onClick={() =>
            navigator.clipboard
              ?.writeText(s.tracking_code || s.reference)
              .then(() => flash('Tracking reference copied'))
              .catch(() => {})
          }
        >
          Track in MiLog <ExternalLink />
        </a>
        {manager && (
          <button className="btn" onClick={() => show('newShip', s.id, s)}>
            Edit shipment
          </button>
        )}
        <button className="btn" onClick={() => show('newTask', null, { shipment_id: id })}>
          <Plus />
          Task
        </button>
      </div>
      <div className="card">
        <header>
          <h2>Email history</h2>
        </header>
        <MailRows rows={d.emails.filter((m) => m.shipment_id === id)} compact />
      </div>
    </div>
  )
}
function NewShip({ extra: s = {} }) {
  const { show, act } = useApp()
  const input = (name, label, required = true, type = 'text') => (
    <label>
      {label}
      <input
        name={name}
        type={type}
        required={required}
        readOnly={!!s.id && ['reference', 'email'].includes(name)}
        defaultValue={s[name] || ''}
      />
    </label>
  )
  const mode = { auto: 'Road', sea: 'Ocean', air: 'Air', rail: 'Rail' }[s.mode] || s.mode
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault()
        const row = fields(e)
        row.eta = row.eta || null
        act(
          'shipments',
          { rows: [row], source: s.external_id ? 'MiLog' : s.source },
          'Shipment saved',
          (r) => (s.email_id ? show('email', s.email_id) : show('ship', r.ids[0])),
        )
      }}
    >
      {s.external_id && (
        <div className="notice">
          Check these MiLog details before saving. Request status · {s.status || 'Unknown'}
        </div>
      )}
      <div className="two">
        {input('reference', 'Reference')}
        {input('tracking_code', 'Tracking code (optional)', false)}
      </div>
      <div className="two">
        {input('customer', 'Customer')}
        {input('email', 'Customer email', true, 'email')}
      </div>
      <div className="two">
        {input('origin', 'Origin')}
        {input('destination', 'Destination')}
      </div>
      <div className="two">
        <label>
          Mode
          <select name="mode" defaultValue={mode || ''} required>
            <option value="">Select mode</option>
            {Object.keys(icons).map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </label>
        <label>
          Status
          <select name="status" defaultValue={s.status || 'Booked'}>
            {['Booked', 'In transit', 'Customs', 'Delayed', 'Delivered'].map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </label>
      </div>
      {input('eta', 'Estimated arrival', false, 'date')}
      {input('last_location', 'Last reported location for customer replies (optional)', false)}
      <p className="sub">
        Saving an existing reference updates the route and status for the same customer.
      </p>
      <footer>
        <Submit>Save shipment</Submit>
      </footer>
    </form>
  )
}
function ImportCSV() {
  const { act, flash } = useApp(),
    [rows, set] = useState([])
  function parse(e) {
    set([])
    const file = e.target.files[0]
    if (!file) return
    if (file.size > 1500000) return flash('Choose a CSV smaller than 1.5 MB.', true)
    Papa.parse(file, {
      header: true,
      skipEmptyLines: 'greedy',
      transformHeader: (v) => v.trim().toLowerCase().replace(/ /g, '_'),
      transform: (v) => v.trim(),
      complete: (r) => {
        if (
          r.errors.length ||
          !r.data.length ||
          !r.meta.fields.includes('reference') ||
          r.data.length > 500
        )
          return flash('Check the file format. Use the template for up to 500 shipments.', true)
        set(r.data.map((x) => ({ ...x, eta: x.eta || null })))
      },
    })
  }
  return (
    <div className="stack">
      <p>
        Use the template columns for your exported shipment data. Matching references update the existing
        route and status.
      </p>
      <a className="link" href="/shipments.csv" download>
        <Download />
        Download CSV template
      </a>
      <input type="file" accept=".csv" onChange={parse} />
      {rows.length > 0 && (
        <>
          <h3>Preview · {rows.length} shipments</h3>
          {rows.slice(0, 8).map((s, i) => (
            <p key={i}>
              {s.reference} · {s.origin} → {s.destination} · {s.customer}
            </p>
          ))}
          <footer>
            <button
              className="btn primary"
              onClick={() => act('shipments', { rows, source: 'CSV' }, 'Shipments imported')}
            >
              <Upload />
              Import {rows.length}
            </button>
          </footer>
        </>
      )}
    </div>
  )
}
function QuickSearch() {
  const [q, set] = useState(''),
    { d, show, mark, go } = useApp()
  const rows = [
    ...d.shipments.map((s) => [
      'ship',
      s,
      s.reference + ' · ' + s.origin + ' → ' + s.destination + ' · ' + s.customer,
    ]),
    ...d.emails.map((e) => ['email', e, e.subject + ' · ' + e.sender_name]),
    ...d.tasks.map((t) => ['task', t, t.title]),
    ...d.drafts.map((t) => ['draft', t, 'Draft · ' + t.subject]),
  ]
  const found = rows
    .filter(([type, r, title]) =>
      [title, r.sender, r.email, r.reference, r.body].join(' ').toLowerCase().includes(q.toLowerCase()),
    )
    .slice(0, 25)
  return (
    <div className="stack">
      <input
        autoFocus
        type="search"
        placeholder="Search emails, shipments, drafts or tasks"
        value={q}
        onChange={(e) => set(e.target.value)}
      />
      {!q ? (
        Object.entries(pages).map(([id, [name, Icon]]) => (
          <button key={id} className="result" onClick={() => go(id)}>
            <Icon size={18} />
            {name}
          </button>
        ))
      ) : found.length ? (
        found.map(([type, r, title]) => (
          <button
            className="result"
            key={type + r.id}
            onClick={() => {
              if (type === 'email') mark(r)
              show(type, r.id)
            }}
          >
            <span className="truncate">{title}</span>
            <ChevronRight size={15} />
          </button>
        ))
      ) : (
        <Empty />
      )}
    </div>
  )
}
function Notifications() {
  const { d, reminders, show, act } = useApp()
  const all = d.tasks.filter((t) => t.assignee === d.me.id && t.status === 'OPEN' && t.reminder)
  return (
    <div className="stack">
      {all.length ? (
        all.map((t) => (
          <button key={t.id} className="result" onClick={() => show('task', t.id)}>
            <Clock3 size={16} />
            {t.title} · {ago(t.due_at)}
          </button>
        ))
      ) : (
        <Empty>No reminders right now</Empty>
      )}
      {reminders.length > 0 && (
        <button className="link" onClick={() => act('reminders/read', {}, 'Reminders marked as read')}>
          Mark all as read
        </button>
      )}
    </div>
  )
}
function Settings() {
  const { d, go, workflow } = useApp()
  return (
    <div className="stack">
      <a href={workflow} className="link" target="_blank" rel="noreferrer">
        n8n · {d.n8n ? 'Connected' : 'Offline'}
        <ExternalLink />
      </a>
      <button className="link" onClick={() => go('milog')}>
        MiLog ·{' '}
        {d.milog?.success
          ? d.milogWrites.enabled
            ? 'Connected, read and create'
            : 'Connected, read only'
          : 'Check connection'}
        <ArrowRight />
      </button>
      <p>Ollama · {d.ai ? d.model : 'Offline, using rules and templates'}</p>
      <p>
        Delivery ·{' '}
        {d.gmail ? 'Gmail for ' + d.gmail.reference : d.delivery ? 'SMTP enabled' : 'Local outbox only'}
      </p>
      {d.quoteMailbox && (
        <p className="notice">
          FLOW-QUOTE · {d.quoteMailbox} acknowledges new enquiries. A quotation requires approval and a
          separate confirmation.
        </p>
      )}
      {d.gmail?.after && (
        <p className="notice">
          Automatic status replies are enabled for {d.gmail.to} on {d.gmail.reference}. Other messages
          need review.
        </p>
      )}
      <p className="notice">
        Gmail intake uses the live workspace. Manage the Gmail connection and its subject filter in n8n.
      </p>
    </div>
  )
}
const dialogs = {
  team: ['Team access', Team],
  password: ['Change password', ChangePassword],
  intake: ['Process email', Intake],
  email: ['Email details', Message],
  draft: ['Review reply', Draft],
  newTask: ['New task', NewTask],
  task: ['Task details', Task],
  ship: ['Shipment details', Shipment],
  newShip: ['Shipment information', NewShip],
  import: ['Import shipments', ImportCSV],
  search: ['Search workspace', QuickSearch],
  notifications: ['Reminders', Notifications],
  settings: ['Connections', Settings],
}
export default function Dialog(props) {
  const { show, busy } = useApp(),
    [title, Body] = dialogs[props.type],
    ref = useRef()
  useEffect(() => {
    const old = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = old
    }
  }, [])
  return (
    <div
      className="overlay"
      onMouseDown={(e) => {
        if (!busy && e.target === e.currentTarget) show(null)
      }}
    >
      <section className="dialog card" role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <header>
          <h2>{title}</h2>
          <button disabled={busy} aria-label="Close" onClick={() => show(null)}>
            <X size={20} />
          </button>
        </header>
        <div className="padded">
          <fieldset disabled={busy}>
            <Body {...props} />
          </fieldset>
        </div>
      </section>
    </div>
  )
}

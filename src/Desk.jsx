import React, { useState, useEffect } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  FileText,
  Send,
  Copy,
  Download,
  ChevronRight,
  Clock3,
  Mail,
  TriangleAlert,
  Plus,
  Users,
} from 'lucide-react'
import {
  useApp,
  MailRows,
  TaskRows,
  Timeline,
  date,
  time,
  overdue,
  nice,
  ago,
  Badge,
  Empty,
} from './shared'
import './desk.css'
import { MiLogEnquiry } from './MiLogEnquiry'

const target = (e) => ({ enquiry: e.id, revision: e.revision })
const names = {
  origin: 'Origin',
  destination: 'Destination',
  mode: 'Transport mode',
  cargo: 'Cargo',
  weight: 'Weight with unit',
  dimensions: 'Dimensions',
  pickup: 'Pickup date',
  documents: 'Document requirements',
}
const charges = {
  freight: 'Base freight',
  originFees: 'Origin charges',
  destinationFees: 'Destination charges',
  other: 'Other charges',
}
const day = (v) => date(v, { day: 'numeric', month: 'short', year: 'numeric' })
const opened = () => Number(location.hash.split('/')[1]) || 0
const format = (n, currency) =>
  currency +
  ' ' +
  Number(n).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const lane = (e) =>
  (e.details.origin || 'Origin pending') + ' → ' + (e.details.destination || 'Destination pending')
export function DeskStats() {
  const { d, go } = useApp()
  const incoming = d.enquiries.filter((e) => ['OPEN', 'REPLIED'].includes(e.state))
  const reviewing = d.quotes.filter((q) => q.status === 'PENDING')
  const approved = d.quotes.filter(
    (q) =>
      q.status === 'APPROVED' && d.enquiries.some((e) => e.id === q.enquiry_id && e.source === 'Gmail'),
  )
  const steps = [
    [
      'Open an enquiry',
      'Check the customer’s message and fill in any missing details.',
      incoming.length,
      () => go('enquiries'),
    ],
    [
      'Prepare a PDF',
      'Open an enquiry, enter your charges and select Create PDF.',
      null,
      () => (incoming.length === 1 ? go('enquiries', incoming[0].id) : go('enquiries')),
    ],
    [
      'Approve and send',
      'Check the PDF, approve it, then confirm who will receive it.',
      reviewing.length + approved.length,
      () => go('quotes'),
    ],
  ]
  return (
    <section className="card flow-steps">
      <div className="desk-line">
        <h2>How to send a quotation</h2>
        {d.exceptions.length > 0 && (
          <button className="link" onClick={() => go('exceptions')}>
            {d.exceptions.length} issues to check <ArrowRight />
          </button>
        )}
      </div>
      <div className="guide-grid">
        {steps.map(([heading, description, count, action], i) => (
          <button key={heading} onClick={action}>
            <span>{i + 1}</span>
            <div>
              <strong>
                {heading} <ArrowRight size={15} />
              </strong>
              <p>{description}</p>
              {!!count && <b>{count} waiting</b>}
            </div>
          </button>
        ))}
      </div>
      {d.quoteMailbox && (
        <div className="guide-mail">
          <Mail size={16} />
          <span>
            To test, send a new email from another account to <b>{d.quoteMailbox}</b> with{' '}
            <b>FLOW-QUOTE</b> in the subject. Check Enquiries in a minute.
          </span>
        </div>
      )}
      {d.mode === 'sample' && (
        <div className="guide-mail">
          Sample data only. Switch to Live workspace to see customer email.
        </div>
      )}
    </section>
  )
}
function nextStep(e, q) {
  if (e.state === 'CLOSED') return 'Closed'
  if (q?.status === 'SUPERSEDED') return 'Replaced version'
  if (e.missing.length) return 'Add missing details'
  if (q?.status === 'CHECK_DELIVERY') return 'Check Gmail Sent'
  if (q?.status === 'SENDING') return 'Sending…'
  if (q?.status === 'SENT') return 'Sent · View PDF'
  if (q?.status === 'PENDING') return 'Review PDF'
  if (q?.status === 'APPROVED') return e.source === 'Gmail' ? 'Send PDF' : 'Download PDF'
  return 'Prepare quotation'
}
async function downloadPDF(d, q, flash) {
  try {
    const r = await fetch('/api/quotes/' + q.id + '/pdf', { headers: { 'X-Workspace': d.mode } })
    if (!r.ok) throw Error((await r.json()).error || 'Could not download this quotation.')
    const url = URL.createObjectURL(await r.blob())
    const a = document.createElement('a')
    a.href = url
    a.download =
      r.headers.get('content-disposition')?.match(/filename="([^"]+)"/)?.[1] ||
      'Flow-Quotation-v' + q.version + '.pdf'
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 60000)
  } catch (error) {
    flash(error.message, true)
  }
}
function CaseRow({ e, q, select }) {
  const { d } = useApp()
  const current = q || d.quotes.find((item) => item.enquiry_id === e.id && item.revision === e.revision)
  return (
    <button className="case-row" onClick={select}>
      <div>
        <strong>{q ? e.reference + ' · v' + q.version : e.company || e.contact}</strong>
        <small>{q ? e.email : e.reference + ' · ' + e.source}</small>
      </div>
      <div>
        <strong>{lane(e)}</strong>
        <small>
          {q
            ? 'Valid through ' + day(q.valid_until)
            : e.missing.length
              ? e.missing.length + ' details missing'
              : e.details.mode + ' · ' + e.details.cargo}
        </small>
      </div>
      <div>
        {q ? <strong>{format(q.selling, q.currency)}</strong> : <Badge value={e.priority} />}
        <small>{q ? q.approver || q.creator : e.employee}</small>
      </div>
      <div>
        <span className="step-link">{nextStep(e, current)}</span>
        <small>{ago(q?.created_at || e.updated_at)}</small>
      </div>
      <ChevronRight size={17} />
    </button>
  )
}
function Cost({ r, cost, selling }) {
  const profit = selling - cost
  return (
    <div className="cost-grid">
      {[
        ['Total cost', format(cost, r.currency)],
        ['Selling price', format(selling, r.currency)],
        ['Gross profit', format(profit, r.currency)],
        ['Margin', selling ? ((profit * 100) / selling).toFixed(2) + '%' : '—'],
      ].map(([k, v]) => (
        <div key={k}>
          {k}
          <strong>{v}</strong>
        </div>
      ))}
    </div>
  )
}
function Builder({ e, latest, done }) {
  const { busy, act } = useApp()
  const [rates, set] = useState(
    latest?.rates || {
      carrier: '',
      service: '',
      currency: 'USD',
      freight: '',
      originFees: 0,
      destinationFees: 0,
      other: 0,
      markup: '',
      validity: '',
      terms: '',
    },
  )
  const cents = Object.keys(charges).reduce((sum, k) => sum + Math.round(+rates[k] * 100), 0)
  const selling = (cents + Math.round((cents * Math.round(+rates.markup * 100)) / 10000)) / 100
  function change({ target: t }) {
    set({ ...rates, [t.name]: t.type === 'number' && t.value !== '' ? Number(t.value) : t.value })
  }
  const hints = {
    carrier: 'Shipping company name',
    service: 'e.g. Port to port',
    terms: 'What is included or excluded?',
    freight: 'Base cost',
    markup: 'e.g. 10 for 10%',
  }
  const field = (k, label, type = 'text') => (
    <label key={k}>
      {label}
      <input
        required
        type={type}
        value={rates[k]}
        placeholder={hints[k]}
        onChange={change}
        name={k}
        min={type === 'date' ? new Date().toISOString().slice(0, 10) : type === 'number' ? 0 : undefined}
        max={k === 'markup' ? 500 : undefined}
        step={type === 'number' ? '.01' : undefined}
        maxLength={k === 'terms' ? 600 : 120}
      />
    </label>
  )
  return (
    <form
      className="card panel-desk stack"
      onSubmit={(evt) => {
        evt.preventDefault()
        act(
          'desk/build',
          { ...target(e), previous: latest?.version || 0, rates },
          'PDF ready. Check the details before you approve.',
          (r) => done(r.id),
        )
      }}
    >
      <div className="desk-line">
        <h2>Quotation builder · v{(latest?.version || 0) + 1}</h2>
        <Badge value={e.details.mode} />
      </div>
      <p className="sub">
        Enter your supplier’s costs and the percentage you want to add. The customer sees the total
        price. Your costs and profit stay private.
      </p>
      <div className="desk-grid">
        {field('carrier', 'Carrier or agent')}
        {field('service', 'Service')}
        {Object.entries(charges).map(([k, label]) => field(k, label, 'number'))}
        <label>
          Currency
          <select name="currency" value={rates.currency} onChange={change}>
            {['USD', 'EUR', 'INR', 'AED', 'GBP'].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        {field('markup', 'Markup on cost (%)', 'number')}
        {field('validity', 'Valid through', 'date')}
        {field('terms', 'Terms and exclusions')}
      </div>
      <Cost r={rates} cost={cents / 100} selling={selling} />
      <div className="desk-line">
        <button className="btn" type="button" onClick={() => done()}>
          Cancel
        </button>
        <button className="btn primary" disabled={busy || cents <= 0}>
          {busy ? 'Preparing…' : 'Create PDF'} <ArrowRight />
        </button>
      </div>
    </form>
  )
}
function Quote({ e, q }) {
  const { d, act, busy, flash } = useApp()
  const [confirm, set] = useState(false)
  const payload = { ...target(e), quote: q.id, version: q.version, recipient: q.recipient }
  const delivered = d.emails.find(
    (m) =>
      m.enquiry_id === e.id &&
      m.direction === 'OUT' &&
      m.status === 'SENT' &&
      q.pdf_name &&
      m.attachments?.includes(q.pdf_name),
  )
  const expired = q.valid_until < new Date().toISOString().slice(0, 10)
  return (
    <section className="card panel-desk stack">
      <div className="desk-line">
        <h2>Quotation · v{q.version}</h2>
        <Badge value={q.status} />
      </div>
      <div className="desk-line">
        <div>
          <span className="sub">Customer price</span>
          <strong className="quote-total">{format(q.selling, q.currency)}</strong>
        </div>
        <button className="btn" onClick={() => downloadPDF(d, q, flash)}>
          <Download /> Download PDF
        </button>
      </div>
      {delivered && (
        <div className="guide-mail">
          <Check size={17} />
          PDF sent to {q.recipient} on {day(delivered.received_at)} at {time(delivered.received_at)}
        </div>
      )}
      <details className="cost-only" open={q.status === 'PENDING'}>
        <summary>Internal costs and profit</summary>
        <div className="desk-grid">
          {Object.entries(charges).map(([k, label]) => (
            <div className="sub" key={k}>
              {label}
              <strong>{format(q.rates[k], q.currency)}</strong>
            </div>
          ))}
        </div>
        <Cost r={q.rates} cost={Number(q.cost)} selling={Number(q.selling)} />
        <div className="desk-line">
          <span className="sub">
            {q.creator} · {q.rates.markup}% markup · {q.engine}
          </span>
          <button
            className="link"
            onClick={() =>
              navigator.clipboard.writeText(location.origin + '/#quotes/' + q.id).then(
                () => flash('Private quotation link copied'),
                () => flash('Clipboard unavailable', true),
              )
            }
          >
            <Copy /> Team link
          </button>
        </div>
      </details>
      {e.source === 'Gmail' && (
        <details className="cover-preview" open={['PENDING', 'APPROVED'].includes(q.status)}>
          <summary>{q.status === 'SENT' ? 'View sent email' : 'Email to ' + q.recipient}</summary>
          <div className="print-quote">
            <div>{delivered?.body || q.cover || q.body}</div>
          </div>
        </details>
      )}
      {q.approved_at && (
        <p className="sub">
          Approved by {q.approver} · {day(q.approved_at)} at {time(q.approved_at)}
          {q.sent_at && ' · Sent ' + day(q.sent_at) + ' at ' + time(q.sent_at)}
        </p>
      )}
      {expired && (
        <p className="notice">This quotation has expired. Prepare a new version to continue.</p>
      )}
      {q.status === 'PENDING' && !expired && (
        <button
          disabled={busy}
          className="btn primary"
          onClick={() =>
            act(
              'desk/approve',
              payload,
              e.source === 'Gmail'
                ? 'Approved. Choose Send PDF when you’re ready.'
                : 'Approved. Your PDF is ready to download.',
            )
          }
        >
          <Check /> Approve PDF · v{q.version}
        </button>
      )}
      {q.status === 'APPROVED' &&
        !expired &&
        (e.source !== 'Gmail' || !d.quoteMailbox ? (
          <p className="notice">
            Download the PDF above. Only enquiries received through Gmail can be emailed from Flow.
          </p>
        ) : q.employee !== d.me.id ? (
          <p className="notice">Only {q.approver} can confirm this version.</p>
        ) : confirm ? (
          <div className="notice stack">
            <strong>
              Send PDF version {q.version} to {q.recipient} for {format(q.selling, q.currency)}?
            </strong>
            <div className="desk-line">
              <button className="btn" onClick={() => set(false)}>
                Cancel
              </button>
              <button
                className="btn primary"
                disabled={busy}
                onClick={() =>
                  act('desk/send', { ...payload, confirm: true }, 'PDF sent via Gmail', () => set(false))
                }
              >
                Confirm and send PDF
              </button>
            </div>
          </div>
        ) : (
          <button className="btn primary" onClick={() => set(true)}>
            <Send /> Send PDF to customer
          </button>
        ))}
    </section>
  )
}
function Details({ e, edit, toggle }) {
  const { act, d, busy } = useApp()
  const save = (event) => {
    event.preventDefault()
    const { owner, ...details } = Object.fromEntries(new FormData(event.currentTarget))
    act(
      'desk/update',
      { ...target(e), details, owner: Number(owner) },
      'Details saved. Check the latest version before approval.',
      () => toggle(false),
    )
  }
  return (
    <form className="card panel-desk stack" onSubmit={save}>
      <div className="desk-line">
        <h2>Shipment details</h2>
        {e.state !== 'CLOSED' && (
          <button type="button" className="link" onClick={() => toggle(!edit)}>
            {edit ? 'Cancel' : 'Edit details'}
          </button>
        )}
      </div>
      {e.missing.length > 0 && (
        <p className="notice">Missing {e.missing.map((k) => names[k].toLowerCase()).join(', ')}.</p>
      )}
      <div className="desk-grid">
        {Object.entries(names).map(([k, v]) =>
          edit ? (
            <label key={k}>
              {v}
              {k === 'mode' ? (
                <select name={k} defaultValue={e.details[k]}>
                  <option value="">Choose mode</option>
                  {['Ocean', 'Air', 'Road', 'Rail'].map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </select>
              ) : (
                <input name={k} defaultValue={e.details[k]} maxLength={120} />
              )}
            </label>
          ) : (
            <div key={k} className="sub">
              {v}
              <strong>{e.details[k] || 'Pending'}</strong>
            </div>
          ),
        )}
      </div>
      {edit && (
        <>
          <label>
            Assigned employee
            <select name="owner" defaultValue={e.owner_id}>
              {d.users.map((u) => (
                <option value={u.id} key={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
          </label>
          <p className="sub">
            Saving replaces any pending or approved quotation. Sent versions stay in the history.
          </p>
          <button className="btn primary" disabled={busy}>
            Save changes
          </button>
        </>
      )}
    </form>
  )
}
function Case({ e, quote, back }) {
  const { d, go, act, busy, flash } = useApp()
  const [edit, toggle] = useState(false),
    [build, builder] = useState(false),
    [selected, view] = useState(quote || null)
  const thread = d.emails.filter((m) => m.enquiry_id === e.id)
  const tasks = d.tasks.filter((t) => t.enquiry_id === e.id)
  const quotes = d.quotes.filter((q) => q.enquiry_id === e.id)
  const q = quotes.find((q) => q.id === selected) || quotes[0]
  const active = e.state !== 'CLOSED'
  const canBuild =
    active && !e.missing.length && !['SENDING', 'CHECK_DELIVERY'].includes(quotes[0]?.status)
  const message =
    'Dear ' +
    e.contact +
    ',\n\n' +
    (e.missing.length
      ? 'To prepare your freight quotation, could you please confirm the following details?\n\n' +
        e.missing.map((k) => '• ' + names[k]).join('\n')
      : e.state === 'SENT'
        ? 'Have you had a chance to review our quotation ' +
          e.reference +
          ' for ' +
          lane(e) +
          '? Please let us know if you have questions or would like to proceed.'
        : 'We are reviewing your enquiry ' +
          e.reference +
          ' for ' +
          lane(e) +
          '. Please let us know if any shipment details have changed.') +
    '\n\nBest regards,\nFlow Freight Operations'
  return (
    <div className="stack">
      <div className="desk-line">
        <button className="link" onClick={back}>
          <ArrowLeft /> Back to list
        </button>
        {active && (
          <button
            className="btn"
            disabled={busy}
            onClick={() => {
              if (window.confirm('Close this enquiry, cancel open quotes and complete related tasks?'))
                act('desk/close', target(e), 'Enquiry closed')
            }}
          >
            Close enquiry
          </button>
        )}
      </div>
      <div className="card panel-desk stack">
        <div className="desk-line">
          <div>
            <strong>
              {e.reference} · {e.company || e.contact}
            </strong>
            <p className="sub">
              {e.email} {e.phone} · {e.employee} · {e.source}
            </p>
          </div>
          <Badge value={e.state} />
          <Badge value={e.priority} />
          <button className="link" onClick={() => go('customers', e.email)}>
            Customer history <ArrowRight />
          </button>
        </div>
        <div>{e.summary}</div>
        {active && (
          <div className="guide-mail">
            <ArrowRight size={16} />
            <span>
              {edit
                ? 'Check the details and save your changes.'
                : build
                  ? 'Enter the charges below, then select Create PDF.'
                  : e.missing.length
                    ? 'Select Edit details and fill in the missing fields.'
                    : q?.status === 'APPROVED'
                      ? e.source === 'Gmail'
                        ? 'Select Send PDF to customer and check the email address before confirming.'
                        : 'Your quote is ready to download. Website requests stay local.'
                      : q?.status === 'PENDING'
                        ? 'Download the PDF to check the price and terms, then select Approve PDF.'
                        : q?.status === 'SENT'
                          ? 'Quotation sent. Check the conversation below for replies.'
                          : q?.status === 'CHECK_DELIVERY'
                            ? 'Check Gmail Sent before taking further action.'
                            : 'Check the shipment details, then choose Prepare quotation.'}
            </span>
          </div>
        )}
      </div>
      <div className={'desk-cols ' + ((build || q) && !edit && !e.missing.length ? 'quote-focus' : '')}>
        <div className="stack">
          <Details
            key={e.revision}
            e={e}
            edit={edit}
            toggle={(v) => {
              toggle(v)
              builder(false)
            }}
          />
          {!edit && <MiLogEnquiry key={e.id + '-' + e.revision} e={e} />}
          {active && (
            <details className="card panel-desk" open={!!e.missing.length}>
              <summary>
                {e.missing.length ? 'Ask the customer for missing details' : 'Suggested follow-up email'}
              </summary>
              <div className="desk-draft">{message}</div>
              <button
                className="link"
                onClick={() =>
                  navigator.clipboard.writeText(message).then(
                    () => flash('Draft copied'),
                    () => flash('Clipboard unavailable', true),
                  )
                }
              >
                <Copy /> Copy draft
              </button>
            </details>
          )}
          <div className="card">
            <header>
              <h2>Team tasks</h2>
            </header>
            <TaskRows rows={tasks} />
          </div>
        </div>
        <div className="stack">
          {canBuild && !edit && !build && (
            <button className={q ? 'btn' : 'btn primary'} onClick={() => builder(true)}>
              <Plus />
              {q ? 'Change price or terms' : 'Prepare quotation'}
            </button>
          )}
          {build && canBuild ? (
            <Builder
              e={e}
              latest={quotes[0]}
              done={(id) => {
                builder(false)
                if (id) view(id)
              }}
            />
          ) : q ? (
            <>
              {quotes.length > 1 && (
                <div className="desk-line">
                  <label>
                    Quote history
                    <select value={q.id} onChange={(ev) => view(Number(ev.target.value))}>
                      {quotes.map((row) => (
                        <option key={row.id} value={row.id}>
                          Version {row.version} · {nice(row.status)}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              )}
              <Quote key={q.id} e={e} q={q} />
            </>
          ) : (
            active && (
              <div className="notice">
                {edit
                  ? 'Save your changes to continue.'
                  : 'Complete missing details before creating a PDF.'}
              </div>
            )
          )}
          <div className="card">
            <header>
              <h2>Conversation · {thread.length}</h2>
            </header>
            <MailRows rows={thread} compact />
          </div>
          <div className="card">
            <header>
              <h2>Activity</h2>
            </header>
            <Timeline rows={d.history.filter((a) => thread.some((m) => m.id === a.email_id))} />
          </div>
        </div>
      </div>
    </div>
  )
}

function Customers({ query }) {
  const { d, go, show } = useApp()
  const groups = new Set([
    ...d.enquiries.map((e) => e.email),
    ...d.shipments.map((s) => s.email),
    ...d.requests.map((r) => r.email).filter(Boolean),
  ])
  const list = [...groups]
    .map((email) => {
      const enquiries = d.enquiries.filter((e) => e.email === email),
        ships = d.shipments.filter((s) => s.email === email)
      const tasks = d.tasks.filter(
        (t) =>
          t.status === 'OPEN' &&
          (enquiries.some((e) => e.id === t.enquiry_id) || ships.some((s) => s.id === t.shipment_id)),
      )
      const requests = d.requests.filter((r) => r.email === email)
      const quotes = d.quotes.filter((q) => q.recipient === email)
      return {
        email,
        ships,
        requests,
        enquiries,
        tasks,
        quotes,
        name:
          ships[0]?.customer ||
          enquiries[0]?.company ||
          enquiries[0]?.contact ||
          requests[0]?.customer ||
          email,
      }
    })
    .filter((o) => (o.email + ' ' + o.name).toLowerCase().includes(query.toLowerCase()))
  return list.length ? (
    list.map(({ email, ships, requests, enquiries, tasks, quotes, name }) => (
      <details className="card panel-desk" key={email} open={list.length === 1}>
        <summary>
          {name} · {email}
          <div className="sub">
            {enquiries.length} enquiries · {quotes.length} quotations · {ships.length} shipments ·{' '}
            {tasks.length} open tasks
          </div>
        </summary>
        {enquiries.map((e) => (
          <CaseRow e={e} key={e.id} select={() => go('enquiries', e.id)} />
        ))}
        {ships.map((s) => (
          <button key={s.id} className="record" onClick={() => show('ship', s.id)}>
            {s.reference} · {s.origin} → {s.destination}
            <Badge value={s.status} />
          </button>
        ))}
        {requests.map((r) => (
          <button key={r.external_id} className="record" onClick={() => go('milog')}>
            MiLog · {r.reference || r.external_id} · {r.origin} → {r.destination}
            <Badge value={r.status || 'Registered'} />
          </button>
        ))}
        {!!tasks.length && <TaskRows rows={tasks} />}
      </details>
    ))
  ) : (
    <Empty icon={Users}>No customers found</Empty>
  )
}
export default function Desk() {
  const { d, page, filter, go, act, busy } = useApp()
  const [search, set] = useState(page === 'customers' ? filter : ''),
    [state, status] = useState(page === 'quotes' ? filter : '')
  const [value, select] = useState(opened)
  useEffect(() => {
    select(opened())
  }, [page, filter, location.hash])
  useEffect(() => {
    const change = () => select(opened())
    window.addEventListener('hashchange', change)
    return () => window.removeEventListener('hashchange', change)
  }, [])
  const quote = page === 'quotes' ? d.quotes.find((q) => q.id === value) : null
  const match = (e) =>
    [e.reference, e.contact, e.company, e.email, e.summary, lane(e)]
      .join(' ')
      .toLowerCase()
      .includes(search.toLowerCase())
  const current = d.enquiries.find(
    (e) => e.id === (quote?.enquiry_id || (page === 'enquiries' ? Number(filter) || value : 0)),
  )
  const open = (e, q) => {
    location.hash = q ? 'quotes/' + q.id : 'enquiries/' + e.id
    window.scrollTo(0, 0)
  }
  if (current)
    return (
      <Case
        key={current.id}
        e={current}
        quote={quote?.id}
        back={() => {
          select(0)
          go(page)
        }}
      />
    )
  const rows =
    page === 'quotes'
      ? d.quotes.map((q) => ({ q, e: d.enquiries.find((e) => e.id === q.enquiry_id) }))
      : d.enquiries.map((e) => ({ e }))
  const list = rows.filter(({ e, q }) => e && match(e) && (!state || (q?.status || e.state) === state))
  const tasks = d.tasks.filter((t) => t.enquiry_id && t.status === 'OPEN')
  if (page === 'exceptions')
    return (
      <div className="stack">
        {d.milog?.success === false && (
          <button className="notice" onClick={() => go('milog')}>
            Check MiLog · {d.milog.message}
          </button>
        )}
        {d.emails
          .filter((m) => m.status === 'CHECK_DELIVERY')
          .map((m) => (
            <button key={m.id} className="notice" onClick={() => go('inbox', 'Outbox')}>
              Check Gmail Sent · {m.subject}
            </button>
          ))}
        {d.exceptions.length ? (
          d.exceptions.map((x) => (
            <div key={x.id} className="card panel-desk desk-line">
              <TriangleAlert />
              <div>
                <strong>{x.reason}</strong>
                <small>
                  {day(x.created_at)} · {time(x.created_at)}
                </small>
              </div>
              {x.enquiry_id && (
                <button className="link" onClick={() => go('enquiries', x.enquiry_id)}>
                  View enquiry
                </button>
              )}
              <button
                className="btn"
                disabled={busy}
                onClick={() => act('desk/resolve', { error: x.id }, 'Marked reviewed')}
              >
                Mark reviewed
              </button>
            </div>
          ))
        ) : (
          <div className="card">
            <Empty icon={Check}>No open enquiry exceptions</Empty>
          </div>
        )}
      </div>
    )
  if (page === 'followup')
    return (
      <div className="stack">
        <div className="notice">
          New enquiries and replies create assigned tasks. Every 30 minutes Flow checks for unanswered
          requests, quotes nearing expiry and customers who have not replied in 48 hours.
        </div>
        <section className="card">
          {tasks.length ? (
            tasks.map((t) => (
              <button className="record" key={t.id} onClick={() => go('enquiries', t.enquiry_id)}>
                <Clock3 size={20} />
                <div className="flex-1">
                  <strong>{t.title}</strong>
                  <div className="sub">
                    {t.employee} · Due {day(t.due_at)} at {time(t.due_at)}
                  </div>
                </div>
                <Badge value={overdue(t) ? 'Urgent' : t.priority} />
                <ChevronRight />
              </button>
            ))
          ) : (
            <Empty icon={Clock3}>No pending enquiry tasks</Empty>
          )}
        </section>
      </div>
    )
  return (
    <div className="stack">
      {page !== 'customers' && (
        <p className="page-help">
          {page === 'enquiries'
            ? 'Open a customer request to check the details and prepare a price.'
            : 'Select a quotation to review its PDF, send it or check when it was sent.'}
        </p>
      )}
      <div className="desk-line tools-desk">
        <input
          value={search}
          onChange={(e) => set(e.target.value)}
          placeholder="Search by customer, reference or route"
          aria-label="Search records"
        />
        {page !== 'customers' && (
          <select value={state} onChange={(e) => status(e.target.value)} aria-label="Status">
            <option value="">All statuses</option>
            {[
              ...new Set([...rows.map(({ q, e }) => q?.status || e?.state), ...(state ? [state] : [])]),
            ].map((s) => (
              <option key={s} value={s}>
                {nice(s)}
              </option>
            ))}
          </select>
        )}
        {page === 'quotes' && (
          <button className="btn primary" onClick={() => go('enquiries')}>
            <FileText /> Choose an enquiry
          </button>
        )}
        {page === 'enquiries' && (
          <a href="#welcome" className="btn primary">
            <Plus /> Request a quote
          </a>
        )}
      </div>
      {page === 'customers' ? (
        <Customers query={search} />
      ) : (
        <section className="card">
          {list.length ? (
            list.map(({ e, q }) => <CaseRow key={q?.id || e.id} e={e} q={q} select={() => open(e, q)} />)
          ) : (
            <Empty icon={Mail}>
              {search || state
                ? 'No matches'
                : page === 'quotes'
                  ? 'Open a complete enquiry to prepare your first quotation.'
                  : d.mode === 'sample'
                    ? 'Switch to the live workspace to see website enquiries.'
                    : 'Website requests and new FLOW-QUOTE emails will appear here.'}
            </Empty>
          )}
        </section>
      )}
    </div>
  )
}

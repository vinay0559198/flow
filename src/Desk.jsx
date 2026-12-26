import React, { useState, useEffect } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  FileText,
  Send,
  Copy,
  Printer,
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
  const stats = [
    [
      'Enquiries today',
      d.enquiries.filter((e) => new Date(e.created_at).toDateString() === new Date().toDateString())
        .length,
      'enquiries',
    ],
    ['Quotes for review', d.quotes.filter((q) => q.status === 'PENDING').length, 'quotes', 'PENDING'],
    ['Quotes sent', d.quotes.filter((q) => q.status === 'SENT').length, 'quotes', 'SENT'],
    ['Overdue tasks', d.counts.overdue, 'tasks', 'Overdue'],
    ['Exceptions', d.exceptions.length, 'exceptions'],
  ]
  return (
    <div className="card desk-stats">
      {stats.map(([name, value, to, f]) => (
        <button key={name} onClick={() => go(to, f)}>
          {name}
          <strong>
            {value}
            <ChevronRight size={15} />
          </strong>
        </button>
      ))}
    </div>
  )
}
function CaseRow({ e, q, select }) {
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
        <Badge value={q?.status || e.state} />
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
  const field = (k, label, type = 'text') => (
    <label key={k}>
      {label}
      <input
        required
        type={type}
        value={rates[k]}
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
          'Quotation ready for review',
          (r) => done(r.id),
        )
      }}
    >
      <div className="desk-line">
        <h2>Quotation builder · v{(latest?.version || 0) + 1}</h2>
        <Badge value={e.details.mode} />
      </div>
      <p className="sub">
        Enter verified costs. Customers see the total, service and terms. Internal margins stay private.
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
          {busy ? 'Preparing…' : 'Prepare quotation'} <ArrowRight />
        </button>
      </div>
    </form>
  )
}
function Quote({ e, q }) {
  const { d, act, busy, flash } = useApp()
  const [confirm, set] = useState(false)
  const payload = { ...target(e), quote: q.id, version: q.version, recipient: q.recipient }
  const expired = q.valid_until < new Date().toISOString().slice(0, 10)
  return (
    <section className="card panel-desk stack">
      <div className="desk-line">
        <h2>Quotation · v{q.version}</h2>
        <Badge value={q.status} />
      </div>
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
        <button className="link" onClick={() => window.print()}>
          <Printer /> Print / PDF
        </button>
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
      <div className="print-quote">
        <strong>Flow · {q.recipient}</strong>
        <div>{q.body}</div>
      </div>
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
          onClick={() => act('desk/approve', payload, 'Approved. No message has been sent.')}
        >
          <Check /> Approve version {q.version}
        </button>
      )}
      {q.status === 'APPROVED' &&
        !expired &&
        (e.source !== 'Gmail' || !d.quoteMailbox ? (
          <p className="notice">
            Local approval only. Website contact details have not been verified through Gmail. You can
            print or save this quote as a PDF.
          </p>
        ) : q.employee !== d.me.id ? (
          <p className="notice">Only {q.approver} can confirm this version.</p>
        ) : confirm ? (
          <div className="notice stack">
            <strong>
              Send version {q.version} to {q.recipient} for {format(q.selling, q.currency)}?
            </strong>
            <div className="desk-line">
              <button className="btn" onClick={() => set(false)}>
                Cancel
              </button>
              <button
                className="btn primary"
                disabled={busy}
                onClick={() =>
                  act('desk/send', { ...payload, confirm: true }, 'Gmail accepted the quotation', () =>
                    set(false),
                  )
                }
              >
                Confirm Gmail send
              </button>
            </div>
          </div>
        ) : (
          <button className="btn primary" onClick={() => set(true)}>
            <Send /> Send quotation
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
      </div>
      <div className="desk-cols">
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
          {active && (
            <div className="card panel-desk stack">
              <h2>{e.missing.length ? 'Missing details request' : 'Follow-up draft'}</h2>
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
            </div>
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
            <button className="btn primary" onClick={() => builder(true)}>
              <Plus />
              {q ? 'Prepare a new version' : 'Build quotation'}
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
              <Quote key={q.id} e={e} q={q} />
            </>
          ) : (
            active && (
              <div className="notice">
                Complete the shipment details to unlock the quotation builder. Enter “None required” only
                when confirmed.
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
            <FileText /> Build from enquiry
          </button>
        )}
        {page === 'enquiries' && (
          <a href="#welcome" className="btn primary">
            <Plus /> Website form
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

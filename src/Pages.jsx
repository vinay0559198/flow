import React, { useState } from 'react'
import { EnquiryList } from './MiLogEnquiry'
import {
  Search,
  ArrowRight,
  ChevronRight,
  ExternalLink,
  Link2,
  ClipboardCheck,
  Ship,
  Mail,
  FilePenLine,
  Plus,
} from 'lucide-react'
import {
  useApp,
  icons,
  MailRows,
  TaskRows,
  Timeline,
  Empty,
  Avatar,
  Badge,
  MiLogStatus,
  MiLogLink,
  overdue,
  date,
  ago,
  nice,
} from './shared'

function MiLog() {
  const { d, mode, switchMode, manager, show } = useApp()
  const portals = [
    ['Request register', 'crm/requests'],
    ['Consignments', 'consignments'],
    ['CRM', 'crm'],
    ['Mail', 'inbox'],
    ['Load calculator', 'ldm'],
    ['Tracking', 'track'],
    ['API settings', 'integration'],
  ]
  return (
    <div className="stack">
      <section className="card padded stack">
        <div className="flex items-center gap-3">
          <span className="metricIcon teal">
            <Link2 size={19} />
          </span>
          <div>
            <h2>MiLog requests</h2>
            <p className="sub">
              {d.milog?.success
                ? d.milogWrites.enabled
                  ? 'Connected · Read and create'
                  : 'Connected · Read only'
                : 'Connection unavailable'}{' '}
              · {d.milog?.checked_at ? 'Last checked ' + ago(d.milog.checked_at) : 'No sync yet'}
            </p>
          </div>
        </div>
        <p>
          Flow reads the MiLog request register every 30 minutes. Sync now only reads the register.{' '}
          {d.milogWrites.enabled &&
            'To submit a new Gmail enquiry, open it below and choose Review for MiLog. The owner confirms each submission.'}
        </p>
        {mode === 'sample' ? (
          <div className="notice">
            MiLog requests are kept in your live workspace.{' '}
            <button className="link" onClick={() => switchMode('live', 'milog')}>
              View live requests <ArrowRight />
            </button>
          </div>
        ) : (
          <div className="notice">
            Latest register check · {d.milog?.message || 'No requests synced'}
          </div>
        )}
        <div className="flex gap-2 flex-wrap">
          {portals.map(([label, slug]) => (
            <a
              className="btn"
              href={'https://portal.milog.org/' + slug}
              target="_blank"
              rel="noreferrer"
              key={label}
            >
              {label}
              <ExternalLink />
            </a>
          ))}
        </div>
      </section>
      {mode === 'live' && <EnquiryList />}
      {mode === 'live' && d.milogWrites.enabled && Object.keys(d.milogWrites.routes).length > 0 && (
        <section className="card">
          <header>
            <h2>Configured shipment routes</h2>
            <span className="sub">Matching booking and quote emails can submit automatically.</span>
          </header>
          {Object.entries(d.milogWrites.routes).map(([ref, rule]) => {
            const link = d.links.find((l) => l.reference === ref)
            const mail = d.emails.find(
              (e) =>
                e.reference === ref && e.source === 'Gmail' && e.direction === 'IN' && e.shipment_id,
            )
            return (
              <div key={ref} className="record flex-wrap">
                <span className="metricIcon blue">
                  <Ship size={18} />
                </span>
                <div className="grow min-w-0">
                  <strong>
                    {ref} · {rule.origin} → {rule.destination}
                  </strong>
                  <p className="sub">
                    {rule.test ? 'Test route · ' : ''}
                    {link?.customer ||
                      (mail ? 'Review this email to create a request' : 'Waiting for a matching email')}
                  </p>
                  {link && <MiLogStatus link={link} />}
                </div>
                {link?.state === 'LINKED' && <MiLogLink link={link} />}
                {mail && (
                  <button className="btn" onClick={() => show('email', mail.id)}>
                    View email
                  </button>
                )}
              </div>
            )
          })}
        </section>
      )}
      {mode === 'live' && (
        <section className="card">
          <header>
            <h2>Imported requests</h2>
            <span className="sub">{d.requests.length} stored</span>
          </header>
          {d.requests.length ? (
            d.requests.map((r) => {
              const linked = d.links.find((l) => l.external_id === r.external_id)
              return (
                <div className="record" key={r.external_id}>
                  <div className="flex-1">
                    <strong>{r.customer || r.email || r.reference || 'MiLog request'}</strong>
                    <p className="sub">
                      {r.origin} → {r.destination} · {r.status}
                    </p>
                  </div>
                  {linked ? (
                    <button className="btn" onClick={() => show('ship', linked.shipment_id)}>
                      {linked.reference}
                      <ArrowRight />
                    </button>
                  ) : (
                    manager && (
                      <button className="btn" onClick={() => show('newShip', r.external_id, r)}>
                        <Plus />
                        Review shipment
                      </button>
                    )
                  )}
                </div>
              )
            })
          ) : (
            <Empty icon={Mail}>
              Quotes will appear here when MiLog returns them in the request register.
            </Empty>
          )}
        </section>
      )}
    </div>
  )
}
export default function Pages() {
  const { page, d, filter, setFilter, go, show, mode, manager } = useApp()
  const [q, search] = useState('')
  if (page === 'milog') return <MiLog />
  const tracked =
    d.gmail?.after &&
    d.shipments.find((s) => s.reference === d.gmail.reference && s.email === d.gmail.to)
  const tabs = {
    inbox: [
      'All emails',
      'Unread',
      'Needs review',
      ...(d.gmail?.after ? ['Auto-replied'] : []),
      'Outbox',
    ],
    ships: ['All shipments', 'In transit', 'Delayed', 'Customs', 'Booked', 'Delivered'],
    tasks: ['Open', 'Overdue', 'My tasks', 'Completed'],
    drafts: ['All drafts', 'Pending', 'Approved', 'Rejected', 'Local outbox', 'Sent'],
    approvals: ['Pending', 'Approved', 'Rejected'],
    activity: ['All activity', 'Automation', 'Employees'],
  }
  const selected = filter || tabs[page][0]
  const match = (row) =>
    Object.values(row).some(
      (v) => typeof v === 'string' && v.toLowerCase().includes(q.trim().toLowerCase()),
    )
  const drafts = d.drafts.filter(
    (x) =>
      match(x) &&
      (selected === 'All drafts' ||
        (x.status === 'PREVIEWED' ? 'Local outbox' : nice(x.status)) === selected),
  )
  const ships = d.shipments.filter(
    (x) => match(x) && (selected === 'All shipments' || x.status === selected),
  )
  const tasks = d.tasks.filter(
    (x) =>
      match(x) &&
      {
        Open: x.status === 'OPEN',
        Overdue: overdue(x),
        'My tasks': x.assignee === d.me.id && x.status === 'OPEN',
        Completed: x.status === 'DONE',
      }[selected],
  )
  return (
    <div className="stack">
      {d.quoteMailbox && page === 'inbox' && (
        <section className="notice">
          <strong>Gmail enquiries · {d.quoteMailbox}</strong>New threads with FLOW-QUOTE in their subject
          receive an acknowledgement. Review prices and approve a version in Quotations.
        </section>
      )}
      {d.gmail?.after && ['drafts', 'inbox'].includes(page) && (
        <section className="notice">
          <strong>
            {tracked ? 'Gmail status replies are on' : 'Gmail replies paused · shipment match required'}{' '}
            · {d.gmail.reference}
          </strong>
          <p>
            {tracked
              ? 'Tracking questions from ' +
                d.gmail.to +
                ' receive the saved status, last reported location and available ETA. Other requests need review.'
              : 'Check that the shipment and customer email match your Gmail settings.'}
          </p>
          {tracked && (
            <div className="flex flex-wrap items-center gap-3 mt-2">
              <span>
                {tracked.origin} → {tracked.destination} · {tracked.status} ·{' '}
                {tracked.last_location || 'Location unavailable'}
              </span>
              {manager && (
                <button className="link" onClick={() => show('newShip', tracked.id, tracked)}>
                  Update shipment <ArrowRight />
                </button>
              )}
            </div>
          )}
        </section>
      )}
      <section className="card">
        <div className="toolbar">
          <div className="tabs">
            {tabs[page].map((t) => (
              <button key={t} className={selected === t ? 'active' : ''} onClick={() => setFilter(t)}>
                {t}
              </button>
            ))}
          </div>
          <div className="search in">
            <Search size={16} />
            <input value={q} placeholder="Filter records..." onChange={(e) => search(e.target.value)} />
          </div>
        </div>
        {page === 'inbox' && (
          <MailRows
            rows={d.emails.filter(
              (m) =>
                match(m) &&
                (selected === 'Outbox'
                  ? m.direction === 'OUT'
                  : m.direction === 'IN' &&
                    (selected === 'All emails' ||
                      (selected === 'Unread'
                        ? !m.read_at
                        : selected === 'Auto-replied'
                          ? m.status === 'AUTO_REPLIED'
                          : m.status === 'NEEDS_REVIEW'))),
            )}
          />
        )}
        {page === 'tasks' && <TaskRows rows={tasks} />}
        {page === 'activity' && (
          <Timeline
            rows={d.history.filter(
              (a) =>
                match(a) &&
                (selected === 'All activity' || (selected === 'Automation' ? !a.user_id : !!a.user_id)),
            )}
          />
        )}
        {['drafts', 'approvals'].includes(page) &&
          (drafts.length ? (
            drafts.map((r) => (
              <button className="record" key={r.id} onClick={() => show('draft', r.id)}>
                <span className="metricIcon purple">
                  <FilePenLine size={18} />
                </span>
                <div className="flex-1 min-w-0">
                  <strong className="truncate">{r.subject}</strong>
                  <p className="sub truncate">
                    {r.sender_name} · {r.reference} · Version {r.version}
                  </p>
                  <p className="truncate mt-2">{r.body.replaceAll('\n', ' ')}</p>
                </div>
                <Badge value={r.status} />
                <ChevronRight size={16} />
              </button>
            ))
          ) : (
            <Empty icon={ClipboardCheck}>No drafts in this view</Empty>
          ))}
        {page === 'ships' &&
          (ships.length ? (
            ships.map((s) => {
              const Icon = icons[s.mode]
              return (
                <button className="record shiprow" key={s.id} onClick={() => show('ship', s.id)}>
                  <span className="metricIcon blue">
                    <Icon size={19} />
                  </span>
                  <div className="flex-1 min-w-0">
                    <strong>{s.reference}</strong>
                    <div className="sub truncate">{s.customer}</div>
                  </div>
                  <div className="route">
                    <strong className="truncate">
                      {s.origin} → {s.destination}
                    </strong>
                    <div className="sub">
                      {s.mode} · ETA {date(s.eta)}
                    </div>
                  </div>
                  <Badge value={s.status} />
                  <ChevronRight size={16} />
                </button>
              )
            })
          ) : (
            <Empty icon={Ship}>No matching shipments</Empty>
          ))}
      </section>
      {page === 'ships' && (
        <button className="link self-start" onClick={() => go('milog')}>
          Open MiLog connection <ArrowRight size={16} />
        </button>
      )}
    </div>
  )
}

import React, { createContext, useContext } from 'react'
import {
  FileText,
  ChartNoAxesColumn,
  Users,
  AlarmClock,
  CircleAlert,
  LayoutDashboard,
  Inbox,
  Ship,
  Sparkles,
  ClipboardCheck,
  ListTodo,
  History,
  ArrowRight,
  Plane,
  Truck,
  TrainFront,
  Search,
  Check,
  Mail,
  Link2,
  ExternalLink,
} from 'lucide-react'
export const Ctx = createContext({})
export const useApp = () => useContext(Ctx)
export const pages = {
  home: ['Dashboard', LayoutDashboard],
  inbox: ['Inbox', Inbox],
  enquiries: ['Enquiries', ChartNoAxesColumn],
  quotes: ['Quotations', FileText],
  customers: ['Customers', Users],
  ships: ['Shipments', Ship],
  followup: ['Follow-ups', AlarmClock],
  drafts: ['Email drafts', Sparkles],
  approvals: ['Reply approvals', ClipboardCheck],
  tasks: ['Tasks', ListTodo],
  activity: ['Activity log', History],
  exceptions: ['Issues to check', CircleAlert],
  milog: ['MiLog', Link2],
}
export const icons = { Ocean: Ship, Air: Plane, Road: Truck, Rail: TrainFront }
export const nice = (t) =>
  t
    ?.replaceAll('_', ' ')
    .toLowerCase()
    .replace(/^./, (c) => c.toUpperCase())
export const date = (v, opt = { day: 'numeric', month: 'short' }) =>
  v ? new Intl.DateTimeFormat('en-GB', opt).format(new Date(v)) : '—'
export const time = (v) => date(v, { hour: '2-digit', minute: '2-digit', hour12: true }).toUpperCase()
export function ago(v) {
  let m = Math.floor((Date.now() - new Date(v)) / 60000)
  return m <= 0 ? 'Just now' : m < 60 ? m + 'm ago' : m < 1440 ? Math.floor(m / 60) + 'h ago' : date(v)
}
export const overdue = (t) => t.status === 'OPEN' && new Date(t.due_at) < new Date()
export function MiLogStatus({ link }) {
  if (link.state !== 'LINKED') return <p className="sub">{link.detail}</p>
  return (
    <div className="mt-2 flex flex-col items-start gap-1">
      <div className="flex flex-wrap gap-2">
        {link.client_url && <span className="badge teal">CRM contact verified</span>}
        <span className={'badge ' + (link.registered_at ? 'teal' : 'amber')}>
          {link.registered_at ? 'Quote in register' : 'Receipt saved · Register unconfirmed'}
        </span>
      </div>
      <p className="sub break-all">MiLog submission ID · {link.external_id}</p>
      {!link.registered_at && (
        <p className="sub">
          Check MiLog CRM for the contact. The latest register check has not confirmed a quote.
          Flow blocks duplicate submissions.
        </p>
      )}
    </div>
  )
}
export function MiLogLink({ link, className = 'btn' }) {
  const contact = link.client_url?.startsWith('https://portal.milog.org/client?seed=crm_contact&')
  return (
    <a
      className={className}
      target="_blank"
      rel="noreferrer"
      href={contact ? link.client_url : 'https://portal.milog.org/crm/requests'}
    >
      {contact ? 'View CRM contact' : 'Open request register'} <ExternalLink />
    </a>
  )
}
export function Avatar({ name = '', i }) {
  const n = i ?? name.length
  return (
    <span className={'avatar a' + (n % 6)}>
      {name
        .split(' ')
        .slice(0, 2)
        .map((a) => a[0])
        .join('')
        .toUpperCase()}
    </span>
  )
}
export function Badge({ value }) {
  const [label, tone] = {
    'Shipment Status': ['Shipment status', 'blue'],
    'Booking Request': ['Booking', 'teal'],
    'Customer Follow-up': ['Follow-up', 'purple'],
    'Quotation Inquiry': ['Quotation', 'purple'],
    'Missing Documents': ['Documents', 'amber'],
    Delay: ['Delay', 'red'],
    Urgent: ['Urgent', 'red'],
    High: ['High', 'amber'],
    Normal: ['Normal', 'slate'],
    APPROVED: ['Approved', 'teal'],
    PENDING: ['Pending', 'amber'],
    REJECTED: ['Rejected', 'red'],
    PREVIEWED: ['Local outbox', 'blue'],
    SENT: ['Sent', 'teal'],
    AUTO_REPLIED: ['Auto-replied', 'teal'],
    SENDING: ['Sending', 'blue'],
    CHECK_DELIVERY: ['Check delivery', 'amber'],
    'In transit': ['In transit', 'blue'],
    Delivered: ['Delivered', 'teal'],
    Delayed: ['Delayed', 'red'],
    Customs: ['Customs', 'amber'],
    Booked: ['Booked', 'purple'],
    NEEDS_REVIEW: ['Review needed', 'amber'],
  }[value] || [nice(value), 'slate']
  return <span className={'badge ' + tone}>{label}</span>
}
export function More({ page, label = 'View all' }) {
  const { go } = useApp()
  return (
    <button className="link" onClick={() => go(page)}>
      {label}
      <ArrowRight size={14} />
    </button>
  )
}
export function Empty({ children = 'No results found', icon: Icon = Search }) {
  return (
    <div className="empty">
      <Icon size={26} />
      <div>{children}</div>
    </div>
  )
}
export function MailRows({ rows, compact = false }) {
  const { show, mark } = useApp()
  return rows.length ? (
    rows.map((m, i) => (
      <button
        className={'mailrow ' + (compact ? 'compact' : '')}
        key={m.id}
        onClick={() => {
          show('email', m.id)
          mark(m)
        }}
      >
        <div className="avatar-wrap">
          {!m.read_at && <i />}
          <Avatar name={m.direction === 'OUT' ? m.recipient : m.sender_name} i={i} />
        </div>
        <div className="flex-1 min-w-0">
          <strong className="truncate">{m.subject}</strong>
          <div className="sub truncate">
            {m.direction === 'OUT' ? m.recipient : m.sender_name}
            {m.reference && (
              <>
                <b>·</b>
                {m.reference}
              </>
            )}
          </div>
        </div>
        {!compact && (
          <div className="list-extra">
            <Badge value={m.status === 'NEEDS_REVIEW' ? m.status : m.urgency || m.status} />
          </div>
        )}
        <Badge value={m.status === 'AUTO_REPLIED' ? m.status : m.category || m.source} />
        <time>{ago(m.received_at)}</time>
      </button>
    ))
  ) : (
    <Empty icon={Mail}>No emails in this view</Empty>
  )
}
export function TaskRows({ rows, compact = false }) {
  const { show, act, busy, d } = useApp()
  return rows.length ? (
    rows.map((t) => (
      <div className={'taskrow ' + (t.status === 'DONE' ? 'done' : '')} key={t.id}>
        <button
          className="checkbox"
          disabled={busy || t.status === 'DONE' || (d.me.role !== 'Manager' && d.me.id !== t.assignee)}
          aria-label={'Complete ' + t.title}
          onClick={() => act('tasks/' + t.id + '/complete', {}, 'Task completed')}
        >
          {t.status === 'DONE' && <Check size={13} />}
        </button>
        <button className="grow min-w-0 text-left" onClick={() => show('task', t.id)}>
          <strong className="truncate">{t.title}</strong>
          <span className="sub">
            {t.reference || 'No shipment'}
            <b>·</b>
            {t.employee}
          </span>
        </button>
        <Badge value={t.priority} />
        <time className={overdue(t) ? 'danger' : ''}>
          {overdue(t) ? 'Overdue' : date(t.due_at) === date(Date.now()) ? 'Today' : date(t.due_at)}
          <br />
          {time(t.due_at)}
        </time>
      </div>
    ))
  ) : (
    <Empty icon={ListTodo}>No tasks in this view</Empty>
  )
}
export function Timeline({ rows }) {
  return rows.length ? (
    rows.map((h) => (
      <div className="event" key={h.id}>
        <span className="event-dot">
          {h.actor === 'Automation' ? <Sparkles size={15} /> : <Check size={15} />}
        </span>
        <div className="min-w-0 flex-1">
          <strong>{h.event}</strong>
          <div className="sub truncate">{h.detail}</div>
        </div>
        <time title={new Date(h.created_at).toLocaleString()}>{ago(h.created_at)}</time>
      </div>
    ))
  ) : (
    <Empty icon={History}>No activity yet</Empty>
  )
}

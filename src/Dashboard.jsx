import React from 'react'
import { Mail, ClipboardCheck, Clock3, ListTodo, ArrowUpRight, Globe2 } from 'lucide-react'
import { useApp, MailRows, TaskRows, Timeline, More } from './shared'
const metrics = [
  ['inbox', 'New emails', Mail, 'blue', [4, 7, 6, 9, 6, 8, 8, 11, 10, 12, 9, 11, 10, 13]],
  [
    'approvals',
    'Pending approvals',
    ClipboardCheck,
    'purple',
    [2, 4, 3, 5, 5, 7, 4, 6, 5, 6, 8, 6, 7, 7],
  ],
  ['tasks', 'Open tasks', ListTodo, 'teal', [5, 7, 7, 10, 8, 7, 9, 10, 8, 9, 11, 9, 10, 13]],
  ['overdue', 'Overdue follow-ups', Clock3, 'red', [1, 2, 1, 1, 2, 3, 2, 1, 2, 2, 1, 1, 2, 1]],
]
function Spark({ values, id }) {
  const max = Math.max(...values) + 1,
    min = Math.min(...values) - 1
  const points = values.map((n, i) => [i * 8, 39 - ((n - min) * 38) / (max - min)])
  let path = 'M' + points[0]
  for (let i = 1; i < points.length; i++) {
    const [x, y] = points[i]
    path += ' C' + (x - 4) + ',' + points[i - 1][1] + ' ' + (x - 4) + ',' + y + ' ' + x + ',' + y
  }
  return (
    <svg className="spark" viewBox="0 0 112 44" aria-label="Sample activity trend">
      <defs>
        <linearGradient id={id} x2="0" y2="1">
          <stop stopColor="currentColor" stopOpacity=".20" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={path + ' L112,44 L0,44 Z'} fill={'url(#' + id + ')'} />
      <path d={path} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  )
}
const ports = {
  'Los Angeles': [-118, 34],
  'New York': [-74, 41],
  Rotterdam: [4, 52],
  Shanghai: [121, 31],
  Singapore: [104, 1],
  Mumbai: [73, 19],
  Hamburg: [10, 54],
  Dubai: [55, 25],
  Milan: [9, 45],
  Seoul: [127, 37],
  Frankfurt: [9, 50],
  Sydney: [151, -34],
  Santos: [-46, -24],
  Colombo: [80, 7],
  Vancouver: [-123, 49],
  Tokyo: [140, 36],
  Tallinn: [25, 59],
  Warsaw: [21, 52],
  London: [0, 51],
  Berlin: [13, 52],
  Paris: [2, 49],
  Oslo: [11, 60],
  Vienna: [16, 48],
  Stockholm: [18, 59],
  Riga: [24, 57],
}
function World({ active }) {
  const { show } = useApp()
  const proj = ([lon, lat]) => [360 + lon * 2, 169 - lat * 2]
  const visible = active.filter(
    (s) =>
      Object.hasOwn(ports, s.origin) &&
      Object.hasOwn(ports, s.destination) &&
      Math.abs(ports[s.origin][0] - ports[s.destination][0]) > 22,
  )
  return (
    <svg viewBox="0 0 720 292" className="world" aria-label="Selected active shipment routes">
      <image href="/land.svg" width="720" height="292" />
      {visible.slice(0, 8).map((s, i) => {
        const [x, y] = proj(ports[s.origin]),
          [a, b] = proj(ports[s.destination])
        const col = s.status === 'Delayed' ? '#f27343' : '#387bfa'
        const arc = Math.min(125, Math.abs(x - a) * 0.32)
        return (
          <g key={s.id} onClick={() => show('ship', s.id)}>
            <title>{s.reference + ' · ' + s.origin + ' → ' + s.destination}</title>
            <path
              d={`M${x},${y} Q${(x + a) / 2},${Math.max(-60, Math.min(y, b) - arc)} ${a},${b}`}
              fill="none"
              stroke={col}
              strokeWidth="2.6"
              opacity=".76"
              strokeDasharray={i % 3 === 2 ? '6 5' : 'none'}
            />
            {[
              [x, y],
              [a, b],
            ].map(([cx, cy], k) => (
              <g key={k}>
                <circle cx={cx} cy={cy} r="13" fill={col} opacity=".16" />
                <circle cx={cx} cy={cy} r="6.5" fill={col} stroke="white" strokeWidth="2.5" />
              </g>
            ))}
          </g>
        )
      })}
    </svg>
  )
}
export default function Dashboard() {
  const { d, go } = useApp()
  const hasExamples = d.mode === 'sample' && d.shipments.some((s) => s.source === 'Sample')
  const active = d.shipments.filter((s) => s.status !== 'Delivered')
  const open = d.tasks.filter((t) => t.status === 'OPEN')
  return (
    <>
      <div className="metrics">
        {metrics.map(([key, title, Icon, color, trend]) => (
          <button
            key={key}
            className={'card metric ' + color}
            onClick={() =>
              go(
                key === 'overdue' ? 'tasks' : key,
                key === 'overdue' ? 'Overdue' : key === 'inbox' ? 'Unread' : '',
              )
            }
          >
            <div className="flex items-center gap-2.5">
              <span className="metricIcon">
                <Icon size={18} />
              </span>
              {title}
            </div>
            <div className="stat">
              {d.counts[key]}
              {hasExamples ? (
                <Spark id={'a' + key} values={[...trend, d.counts[key]]} />
              ) : (
                <ArrowUpRight size={18} />
              )}
            </div>
          </button>
        ))}
      </div>
      <div className="overview">
        <section className="card recent">
          <header>
            <h2>Recent emails</h2>
            <More page="inbox" label="View inbox" />
          </header>
          <MailRows compact rows={d.emails.filter((m) => m.direction === 'IN').slice(0, 5)} />
        </section>
        <section className="card mapcard">
          <header>
            <h2>Shipment overview</h2>
            <More page="ships" />
          </header>
          <div className="active-count">
            <strong>{active.length}</strong> active shipments
          </div>
          <div className="maparea">
            <World active={active} />
          </div>
          <div className="statuses">
            {['In transit', 'Booked', 'Customs', 'Delayed'].map((s, i) => (
              <button key={s} onClick={() => go('ships', s)}>
                <span>
                  <i className={'dot d' + i} />
                  {s}
                </span>
                <strong>{active.filter((a) => a.status === s).length}</strong>
              </button>
            ))}
          </div>
        </section>
        <section className="card">
          <header>
            <h2>Upcoming tasks</h2>
            <More page="tasks" />
          </header>
          <TaskRows compact rows={open.slice(0, 4)} />
        </section>
        <section className="card">
          <header>
            <h2>Recent activity</h2>
            <More page="activity" />
          </header>
          <Timeline rows={d.history.slice(0, 4)} />
        </section>
      </div>
    </>
  )
}

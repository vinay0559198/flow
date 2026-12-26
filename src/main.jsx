import React, { useState, useEffect, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import './style.css'
import {
  PanelLeft,
  ChevronRight,
  ChevronDown,
  ChevronsUpDown,
  Bell,
  Plus,
  MailPlus,
  Search,
  Workflow,
  ArrowUpRight,
  CalendarDays,
  RefreshCw,
  Link2,
  User,
  FlaskConical,
  Building2,
  Check,
  X,
  Loader2,
  Settings2,
  Upload,
  LogOut,
  KeyRound,
  UserPlus,
  Menu,
} from 'lucide-react'
import { pages, Ctx, Avatar, date } from './shared'
import Dashboard from './Dashboard'
import Pages from './Pages'
import Dialog from './Dialog'

import Portal from './Portal'
import { Login } from './Access'
import Desk, { DeskStats } from './Desk'
const current = () => location.hash.slice(1).split('/')[0]
const route = () => (Object.hasOwn(pages, current()) ? current() : 'home')
function Site() {
  const [publicView, set] = useState(!location.hash || current() === 'welcome')
  useEffect(() => {
    const change = () => {
      set(!location.hash || current() === 'welcome')
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', change)
    return () => window.removeEventListener('hashchange', change)
  }, [])
  return publicView ? <Portal /> : <App />
}
function App() {
  const [mode, setMode] = useState(localStorage.getItem('ff-mode') === 'sample' ? 'sample' : 'live')
  const [d, set] = useState(),
    [offline, setOffline] = useState(''),
    [busy, lock] = useState(false),
    [toast, notify] = useState()
  const [page, select] = useState(route())
  const [filter, setFilter] = useState(''),
    [modal, open] = useState(null),
    [menu, toggle] = useState(false),
    [pop, drop] = useState('')
  const msgTimer = useRef(),
    active = useRef(mode),
    seq = useRef(0)
  const flash = (text, bad = false) => {
    clearTimeout(msgTimer.current)
    notify({ text, bad })
    msgTimer.current = setTimeout(() => notify(null), 5000)
  }
  const show = (type, id, extra) => {
    drop('')
    toggle(false)
    open(type ? { type, id, extra } : null)
  }
  function go(to, f = '') {
    show(null)
    select(to)
    setFilter(f)
    history.pushState({}, '', '#' + to + (typeof f === 'number' && to === 'enquiries' ? '/' + f : ''))
    window.scrollTo(0, 0)
  }
  async function api(url, body) {
    const response = await fetch('/api/' + url, {
      method: body ? 'POST' : 'GET',
      headers: { 'X-Workspace': mode, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    })
    const value = await response.json()
    if (response.status === 401) {
      show(null)
      set(null)
    }
    if (!response.ok) throw Error(value.error || 'Request failed')
    return value
  }
  async function reload() {
    const n = ++seq.current
    try {
      const data = await api('dashboard')
      if (active.current === mode && seq.current === n) {
        set(data)
        setOffline('')
      }
    } catch (e) {
      if (seq.current === n) setOffline(e.message)
    }
  }
  useEffect(() => {
    reload()
    const t = setInterval(() => {
      if (!document.hidden) reload()
    }, 30000)
    return () => clearInterval(t)
  }, [mode])
  useEffect(() => {
    const keys = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault()
        show('search')
      }
      if (e.key === 'Escape' && !busy) show(null)
    }
    const back = () => {
      select(route())
      setFilter('')
      show(null)
    }
    window.addEventListener('keydown', keys)
    window.addEventListener('popstate', back)
    return () => {
      window.removeEventListener('keydown', keys)
      window.removeEventListener('popstate', back)
    }
  }, [busy])
  async function act(path, body = {}, message, after) {
    if (busy) return
    lock(true)
    try {
      const r = await api(path, body)
      await reload()
      if (message) flash(typeof message === 'function' ? message(r) : message)
      if (after) after(r)
      else show(null)
      return r
    } catch (e) {
      flash(e.message, true)
      await reload()
    } finally {
      lock(false)
    }
  }
  function switchMode(next, target = 'home') {
    if (busy) return
    if (mode !== next) {
      active.current = next
      localStorage.setItem('ff-mode', next)
      setMode(next)
      set(undefined)
    }
    go(target)
  }
  const mark = (m) => {
    if (!m.read_at)
      api('emails/' + m.id + '/read', {})
        .then(reload)
        .catch((e) => flash(e.message, true))
  }
  if (d === null)
    return (
      <Login
        api={api}
        done={async () => {
          show(null)
          await reload()
        }}
      />
    )
  if (!d)
    return (
      <div className="login">
        <div className="stack items-center">
          <img src="/brand.svg" width="44" />
          {offline ? (
            <>
              <p>{offline}</p>
              <button onClick={reload} className="btn">
                Retry
              </button>
            </>
          ) : (
            <Loader2 className="spin" />
          )}
        </div>
      </div>
    )
  const reminders = d.tasks.filter(
    (t) => t.status === 'OPEN' && t.reminder === 'UNREAD' && t.assignee === d.me.id,
  )
  const workflow = 'http://localhost:5678/workflow/' + encodeURIComponent(d.workflowId || 'Flow26Ops')
  const manager = d.me.role === 'Manager'
  const sample = mode === 'sample'
  const extra = ['customers', 'drafts', 'approvals', 'activity', 'exceptions']
  const navItem = ([id, [name, Icon]]) => (
    <button className={id === page ? 'selected' : ''} key={id} onClick={() => go(id)}>
      <Icon />
      {name}
      {['inbox', 'approvals'].includes(id) && !!d.counts[id] && <em>{d.counts[id]}</em>}
    </button>
  )
  const label = sample ? 'Sample workspace' : 'Live workspace'
  const menuButton = (key) => drop(pop === key ? '' : key)
  const action = (kind, text, Icon, primary = true) => (
    <button className={'btn ' + (primary ? 'primary' : '')} onClick={() => show(kind)}>
      <Icon />
      {text}
    </button>
  )
  return (
    <Ctx.Provider
      value={{
        d,
        mode,
        manager,
        page,
        go,
        filter,
        setFilter,
        show,
        act,
        api,
        busy,
        mark,
        flash,
        switchMode,
        workflow,
        reminders,
      }}
    >
      <div
        className="shell"
        onClick={() => {
          if (pop) drop('')
        }}
      >
        {menu && (
          <button className="nav-overlay" aria-label="Close menu" onClick={() => toggle(false)} />
        )}
        <aside className={menu ? 'visible' : ''}>
          <button className="brand" onClick={() => go('home')}>
            <img src="/brand.svg" alt="" />
            Flow
          </button>
          <div className="navlabel">Workspace</div>
          <nav>
            {Object.entries(pages)
              .filter(([id]) => id !== 'milog' && !extra.includes(id))
              .map(navItem)}
          </nav>
          <details
            key={extra.includes(page) ? 'active' : 'idle'}
            open={extra.includes(page)}
            className="other-tools"
          >
            <summary>
              More tools <ChevronDown size={15} />
            </summary>
            <nav>
              {Object.entries(pages)
                .filter(([id]) => extra.includes(id))
                .map(navItem)}
            </nav>
          </details>
          <div className="navlabel borderline">Connections</div>
          <nav>
            {manager && (
              <button onClick={() => show('team')}>
                <UserPlus />
                Team access
              </button>
            )}
            <button className={page === 'milog' ? 'selected' : ''} onClick={() => go('milog')}>
              <Link2 />
              MiLog
              <i className={'status-dot ' + (d.milog?.success ? 'on' : '')} />
            </button>
            <a href="#welcome">
              <ArrowUpRight />
              Public website
            </a>
            <a target="_blank" rel="noreferrer" href={workflow}>
              <Workflow />
              n8n workflow
              <ArrowUpRight className="external" />
            </a>
          </nav>
          <div className="sidebarBottom">
            <button
              className="workspace"
              onClick={(e) => {
                e.stopPropagation()
                menuButton('space')
              }}
            >
              {sample ? <FlaskConical /> : <Building2 />}
              <span>{label}</span>
              <ChevronsUpDown size={15} />
            </button>
            {pop === 'space' && (
              <div className="pop ws">
                <button onClick={() => switchMode('sample')}>
                  <FlaskConical />
                  Sample workspace{sample && <Check />}
                </button>
                <button onClick={() => switchMode('live')}>
                  <Building2 />
                  Live workspace{!sample && <Check />}
                </button>
              </div>
            )}
            <button className="health" onClick={() => show('settings')}>
              <i className={'status-dot ' + (d.n8n ? 'on' : '')} />
              {d.n8n ? 'n8n connected' : 'n8n offline'}
              <Settings2 size={16} />
            </button>
          </div>
        </aside>
        <main>
          <div className="top">
            <button className="hamburger" onClick={() => toggle(true)} aria-label="Open menu">
              <Menu size={21} />
            </button>
            <div className="crumb">
              <span>Workspace</span>
              <ChevronRight size={15} />
              {pages[page][0]}
            </div>
            <button className="search" onClick={() => show('search')}>
              <Search size={16} />
              <span>Search anything...</span>
              <kbd>⌘ K</kbd>
            </button>
            <button className="bell" aria-label="Reminders" onClick={() => show('notifications')}>
              <Bell size={20} />
              {reminders.length > 0 && <i />}
            </button>
            <div className="relative">
              <button
                className="user"
                onClick={(e) => {
                  e.stopPropagation()
                  menuButton('user')
                }}
              >
                <Avatar name={d.me.name} i={0} />
                <span>
                  {d.me.name}
                  <small>{manager ? 'Owner' : 'Employee'}</small>
                </span>
                <ChevronDown size={15} />
              </button>
              {pop === 'user' && (
                <div className="pop">
                  {manager && (
                    <button onClick={() => show('team')}>
                      <UserPlus />
                      Team access
                    </button>
                  )}
                  <button onClick={() => show('password')}>
                    <KeyRound />
                    Change password
                  </button>
                  <button onClick={() => show('settings')}>
                    <Settings2 />
                    Connections
                  </button>
                  <button onClick={() => switchMode(sample ? 'live' : 'sample')}>
                    <Building2 />
                    Switch to {sample ? 'live' : 'sample'}
                  </button>
                  <button
                    onClick={async () => {
                      await api('logout', {})
                      seq.current++
                      show(null)
                      go('home')
                      set(null)
                    }}
                  >
                    <LogOut />
                    Sign out
                  </button>
                </div>
              )}
            </div>
          </div>
          <div className="body">
            {offline && <p className="notice danger">{offline}</p>}
            <div className="heading">
              <div>
                <h1>
                  {page === 'home'
                    ? 'Your dashboard'
                    : page === 'milog'
                      ? 'MiLog connection'
                      : pages[page][0]}
                </h1>
                {page === 'home' && (
                  <div className="today">
                    <CalendarDays size={14} />
                    {date(Date.now(), {
                      weekday: 'long',
                      month: 'long',
                      year: 'numeric',
                      day: 'numeric',
                    })}
                  </div>
                )}
              </div>
              <div className="flex gap-2.5 flex-wrap">
                {page === 'home' && (
                  <a className="btn" href="#welcome">
                    Customer website <ArrowUpRight />
                  </a>
                )}
                {page === 'inbox' && action('intake', 'Add email manually', MailPlus)}
                {page === 'tasks' && action('newTask', 'New task', Plus)}
                {page === 'ships' && manager && (
                  <>
                    {action('import', 'Import CSV', Upload, false)}
                    {action('newShip', 'Add shipment', Plus)}
                  </>
                )}
                {page === 'milog' && manager && (
                  <button
                    className="btn primary"
                    disabled={busy}
                    onClick={() =>
                      act('milog/sync', {}, (r) => 'MiLog returned ' + r.count + ' requests')
                    }
                  >
                    <RefreshCw className={busy ? 'spin' : ''} />
                    Sync now
                  </button>
                )}
              </div>
            </div>
            {page === 'home' ? (
              <>
                <DeskStats />
                <Dashboard />
              </>
            ) : ['enquiries', 'quotes', 'customers', 'followup', 'exceptions'].includes(page) ? (
              <Desk key={page} />
            ) : (
              <Pages key={page} />
            )}
          </div>
        </main>
      </div>
      {modal && <Dialog key={modal.type + '-' + modal.id} {...modal} />}
      {toast && (
        <div role="status" className={'toast ' + (toast.bad ? 'bad' : '')}>
          <button aria-label="Dismiss" onClick={() => notify(null)}>
            {toast.bad ? <X /> : <Check />}
          </button>
          {toast.text}
        </div>
      )}
    </Ctx.Provider>
  )
}
createRoot(document.getElementById('root')).render(<Site />)

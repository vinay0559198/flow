import React, { useEffect, useState, useId } from 'react'
import { ArrowLeft, ArrowRight, Check, Copy, Eye, EyeOff, UserPlus } from 'lucide-react'
import { Logo } from './Portal'
import { useApp } from './shared'
import './access.css'

function Password({ name = 'password', label = 'Password', fresh = false }) {
  const id = useId()
  const [shown, reveal] = useState(false)
  return (
    <div className="secret-input">
      <label htmlFor={id}>{label}</label>
      <div>
        <input
          id={id}
          name={name}
          type={shown ? 'text' : 'password'}
          autoComplete={fresh ? 'new-password' : 'current-password'}
          placeholder={fresh ? 'At least 12 characters' : 'Enter your password'}
          minLength={fresh ? 12 : 1}
          maxLength={300}
          required
        />
        <button
          type="button"
          aria-label={(shown ? 'Hide ' : 'Show ') + label.toLowerCase()}
          aria-pressed={shown}
          onClick={() => reveal(!shown)}
        >
          {shown ? <EyeOff size={18} /> : <Eye size={18} />}
        </button>
      </div>
    </div>
  )
}
function NewPassword() {
  return (
    <>
      <Password label="New password" fresh />
      <Password name="repeat" label="Confirm password" fresh />
    </>
  )
}
function input(form) {
  const { repeat, ...values } = Object.fromEntries(new FormData(form))
  if (repeat !== undefined && values.password !== repeat)
    throw Error('The passwords don’t match. Please re-enter them.')
  return values
}

const modes = {
  login: ['Sign in to Flow', 'Use the username and password you chose for this workspace.', 'Sign in'],
  setup: [
    'Create your workspace',
    'Set up the first account on this computer. You can invite employees after signing in.',
    'Create workspace',
  ],
  invite: [
    'Create your account',
    'Ask the workspace owner for an invite code. Choose your own username and password.',
    'Create account',
  ],
  reset: [
    'Reset your password',
    'Ask the workspace owner for a reset code. It works once and expires after 15 minutes.',
    'Save and sign in',
  ],
}

export function Login({ api, done }) {
  const [mode, select] = useState(null)
  const [error, fail] = useState('')
  const [busy, lock] = useState(false)
  useEffect(() => {
    let mounted = true
    api('access')
      .then(({ setup }) => {
        if (mounted) select(setup ? 'setup' : 'login')
      })
      .catch((e) => {
        if (mounted) fail(e.message)
      })
    return () => {
      mounted = false
    }
  }, [])
  const [title, help, action] = modes[mode] || ['Opening Flow…', '', '']
  const change = (next) => {
    fail('')
    select(next)
  }
  async function submit(e) {
    e.preventDefault()
    lock(true)
    fail('')
    try {
      const fields = input(e.currentTarget)
      await api(
        mode === 'login' ? 'login' : 'access',
        mode === 'login' ? fields : { ...fields, kind: mode },
      )
      await done()
    } catch (e) {
      fail(e.message)
    } finally {
      lock(false)
    }
  }
  return (
    <div className="portal sign-page">
      <div className="wrap">
        <Logo />
        <form key={mode} onSubmit={submit} className="signin-box access-form">
          <a href="#welcome" className="back">
            <ArrowLeft size={16} />
            Home
          </a>
          <h1>{title}</h1>
          {help && <p>{help}</p>}
          <fieldset disabled={busy}>
            {mode === 'setup' && (
              <div className="access-info">
                Copy the setup code from your installation terminal. Run <code>npm run account</code> in
                the Flow folder for a fresh code.
              </div>
            )}
            {mode === 'reset' && (
              <details className="access-info">
                <summary>I own this workspace</summary>
                On a Mac, open <code>Flow-login.command</code> in the Flow folder. Or run{' '}
                <code>npm run account</code> there. Enter the username and reset code it shows.
              </details>
            )}
            {mode && mode !== 'login' && (
              <label>
                {mode === 'invite' ? 'Invite' : mode === 'setup' ? 'Setup' : 'Reset'} code
                <input
                  autoComplete="one-time-code"
                  spellCheck={false}
                  name="code"
                  placeholder="Paste your one-time code"
                  required
                  maxLength={60}
                />
              </label>
            )}
            {(mode === 'setup' || mode === 'invite') && (
              <label>
                Full name
                <input name="name" placeholder="Your name" required maxLength={80} autoComplete="name" />
              </label>
            )}
            {mode && (
              <label>
                Username
                <input
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  name="login"
                  required
                  placeholder={
                    mode === 'setup' || mode === 'invite'
                      ? 'Choose a username, e.g. alex'
                      : 'Enter your username'
                  }
                  maxLength={64}
                />
              </label>
            )}
            {mode === 'login' ? <Password /> : mode && <NewPassword />}
            {mode === 'login' && (
              <button type="button" className="auth-link recovery" onClick={() => change('reset')}>
                Forgot password?
              </button>
            )}
            {error && (
              <p className="p-error" role="alert">
                {error}
              </p>
            )}
            {mode ? (
              <button className="flow-cta" disabled={busy}>
                {busy ? 'Please wait…' : action}
                <ArrowRight size={17} />
              </button>
            ) : (
              error && (
                <button className="flow-cta" type="button" onClick={() => location.reload()}>
                  Try again
                </button>
              )
            )}
            {mode === 'login' && (
              <div className="switch-account">
                New employee?{' '}
                <button type="button" className="auth-link" onClick={() => change('invite')}>
                  Create account
                </button>
              </div>
            )}
            {(mode === 'invite' || mode === 'reset') && (
              <div className="switch-account">
                <button type="button" className="auth-link" onClick={() => change('login')}>
                  Back to sign in
                </button>
              </div>
            )}
          </fieldset>
        </form>
      </div>
    </div>
  )
}

export function ChangePassword() {
  const { api, flash, show, d } = useApp()
  const [busy, lock] = useState(false)
  const [error, fail] = useState('')
  async function submit(e) {
    e.preventDefault()
    lock(true)
    try {
      await api('account/password', input(e.currentTarget))
      show(null)
      flash('Password changed. Other sessions have been signed out.')
    } catch (e) {
      fail(e.message)
    } finally {
      lock(false)
    }
  }
  return (
    <form onSubmit={submit}>
      <fieldset disabled={busy} className="stack">
        <label>
          Username
          <input name="username" value={d.me.login} readOnly autoComplete="username" disabled />
        </label>
        <Password name="current" label="Current password" />
        <NewPassword />
        {error && (
          <p className="notice danger" role="alert">
            {error}
          </p>
        )}
        <button className="btn primary">{busy ? 'Saving…' : 'Save password'}</button>
      </fieldset>
    </form>
  )
}

export function Team() {
  const { api } = useApp()
  const [team, set] = useState()
  const [issued, display] = useState(null)
  const [busy, lock] = useState(false)
  const [error, fail] = useState('')
  const [copied, copy] = useState(false)
  useEffect(() => {
    api('team')
      .then(set)
      .catch((e) => fail(e.message))
  }, [])
  async function perform(action, body) {
    lock(true)
    fail('')
    copy(false)
    try {
      const item = await api('team/' + action, body)
      if (item.code) display(item)
      else if (issued?.id === body.id) display(null)
      set(await api('team'))
      return true
    } catch (e) {
      fail(e.message)
    } finally {
      lock(false)
    }
  }
  async function copyCode() {
    try {
      await navigator.clipboard.writeText(issued.code)
      copy(true)
    } catch {
      fail('Select and copy the code above.')
    }
  }
  return (
    <fieldset disabled={busy} className="stack access-team">
      <div>
        <h3>Invite an employee</h3>
        <p className="sub">
          Employees can read the team inbox, approve quotations and send approved PDFs. Give one private
          code to each person.
        </p>
      </div>
      <form
        className="invite-row"
        onSubmit={async (e) => {
          e.preventDefault()
          const form = e.currentTarget
          if (await perform('invite', input(form))) form.reset()
        }}
      >
        <label>
          Employee name
          <input name="label" placeholder="e.g. Alex Lee" maxLength={80} required />
        </label>
        <button className="btn primary">
          <UserPlus />
          Create invite
        </button>
      </form>
      {issued && (
        <div className="access-result" role="status">
          <strong>
            {issued.kind === 'invite' ? 'Invite' : 'Reset'} code for {issued.label}
          </strong>
          <div className="person-row">
            <code>{issued.code}</code>
            <button type="button" className="link" onClick={copyCode}>
              {copied ? <Check /> : <Copy />}
              {copied ? 'Copied' : 'Copy code'}
            </button>
          </div>
          <p>
            Shown once. Expires {new Date(issued.expires).toLocaleString()}. Ask them to open Flow on
            this computer and choose{' '}
            <b>Sign in → {issued.kind === 'invite' ? 'Create account' : 'Forgot password?'}</b>.
          </p>
          <button type="button" className="link" onClick={() => display(null)}>
            Hide code
          </button>
        </div>
      )}
      {error && (
        <p className="notice danger" role="alert">
          {error}
        </p>
      )}
      {team?.codes.length > 0 && (
        <section>
          <h3>Active codes</h3>
          {team.codes.map((item) => (
            <div className="person-row" key={item.id}>
              <div>
                <strong>{item.label}</strong>
                <p className="sub">
                  {item.kind === 'invite' ? 'Invite' : 'Reset'} · Expires{' '}
                  {new Date(item.expires).toLocaleString()}
                </p>
              </div>
              <button type="button" className="link" onClick={() => perform('revoke', { id: item.id })}>
                Revoke
              </button>
            </div>
          ))}
        </section>
      )}
      {team && (
        <section>
          <h3>Team members</h3>
          {team.members.map((u) => (
            <div className="person-row" key={u.id}>
              <div>
                <strong>{u.name}</strong>
                <p className="sub">
                  {u.login} · {u.role === 'Manager' ? 'Owner' : 'Employee'}
                </p>
              </div>
              {u.role === 'Operator' && (
                <button type="button" className="link" onClick={() => perform('reset', { id: u.id })}>
                  Create reset code
                </button>
              )}
            </div>
          ))}
        </section>
      )}
    </fieldset>
  )
}

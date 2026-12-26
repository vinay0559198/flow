import React, { useState } from 'react'
import { ArrowRight, ExternalLink, Link2 } from 'lucide-react'
import { useApp, MiLogStatus, Empty } from './shared'

function receipt(d, e) {
  const value = e.milog_submission
  if (!value?.external_id) return value
  const hit =
    d.milog?.success &&
    d.requests.find(
      (r) =>
        r.external_id === value.external_id &&
        (!r.email || r.email === e.email) &&
        r.synced_at === d.milog.checked_at,
    )
  return { ...value, registered_at: hit?.synced_at }
}
function reason(d, e) {
  if (e.state === 'CLOSED') return 'Enquiry closed'
  if (!d.milogWrites.enabled) return 'Connect a MiLog write key to submit.'
  if (!e.milog_verified)
    return 'Waiting for a verified Gmail delivery. See “Issues to check” for delivery problems.'
  if (!e.details.origin || !e.details.destination || !e.details.mode)
    return 'Enter the origin, destination and transport mode first.'
  return ''
}

export function EnquiryList() {
  const { d, go } = useApp()
  const rows = d.enquiries.filter((e) => e.source === 'Gmail')
  return (
    <section className="card">
      <header>
        <h2>Gmail enquiries</h2>
        <span className="sub">{rows.length} total</span>
      </header>
      {!rows.length && <Empty>Send a new FLOW-QUOTE email to the connected inbox to see it here.</Empty>}
      {rows.map((e) => {
        const link = receipt(d, e)
        return (
          <div className="record flex-wrap" key={e.id}>
            <div className="grow min-w-0">
              <strong>
                {e.reference} · {e.details.origin || 'Origin missing'} →{' '}
                {e.details.destination || 'Destination missing'}
              </strong>
              {link ? (
                <MiLogStatus link={link} />
              ) : (
                <p className="sub">{reason(d, e) || 'In Flow only · Ready for owner review'}</p>
              )}
            </div>
            <button className="btn" onClick={() => go('enquiries', e.id)}>
              Open enquiry <ArrowRight />
            </button>
          </div>
        )
      })}
    </section>
  )
}

export function MiLogEnquiry({ e }) {
  const { d, mode, manager, busy, act } = useApp()
  const [open, setOpen] = useState(false)
  if (mode !== 'live' || e.source !== 'Gmail') return null
  const link = receipt(d, e)
  const blocked = reason(d, e)
  const locked = link && link.state !== 'REJECTED'
  const city = (s) => s?.split(',')[0].trim().toLowerCase()
  const rule = Object.values(d.milogWrites.routes).find(
    (r) =>
      city(r.origin) === city(e.details.origin) && city(r.destination) === city(e.details.destination),
  )
  function submit(event) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    act(
      'enquiries/' + e.id + '/milog',
      {
        reference: e.reference,
        revision: e.revision,
        from: fields.get('from'),
        to: fields.get('to'),
        test: fields.has('test'),
        confirm: true,
      },
      (r) =>
        r.existing
          ? 'Existing MiLog receipt found'
          : 'MiLog receipt saved. Check the register for confirmation.',
      () => setOpen(false),
    )
  }
  return (
    <section className="card panel-desk stack">
      <div className="desk-line">
        <h2 className="flex items-center gap-2">
          <Link2 size={18} />
          MiLog
        </h2>
        {locked ? (
          <a className="link" href="https://portal.milog.org/crm" target="_blank" rel="noreferrer">
            Check CRM <ExternalLink size={15} />
          </a>
        ) : (
          manager &&
          !blocked &&
          !open && (
            <button className="btn" onClick={() => setOpen(true)}>
              Review for MiLog <ArrowRight />
            </button>
          )
        )}
      </div>
      {link && <MiLogStatus link={link} />}
      {locked && (
        <p className="sub">
          {link.test ? 'Test record · ' : ''}Submitted from revision {link.revision}. Later edits stay in
          Flow.
        </p>
      )}
      {!locked && !open && (
        <p className="sub">
          {blocked || 'Only the owner can submit this enquiry to MiLog. Sending a PDF is separate.'}
        </p>
      )}
      {!locked && !blocked && manager && open && (
        <form className="stack" onSubmit={submit}>
          <p>
            <strong>{e.contact}</strong> · {e.email}
            <br />
            {e.reference} · {e.details.origin} → {e.details.destination} · {e.details.mode}
          </p>
          <div className="desk-grid">
            {['from', 'to'].map((k) => (
              <label className="field" key={k}>
                {k === 'from' ? 'Origin country' : 'Destination country'}
                <input
                  required
                  name={k}
                  pattern="[a-zA-Z]{2}"
                  maxLength={2}
                  className="uppercase"
                  defaultValue={rule?.[k] || ''}
                  placeholder={k === 'from' ? 'e.g. IN' : 'e.g. AE'}
                  title="Two-letter country code"
                />
              </label>
            ))}
          </div>
          <label className="flex gap-2 items-center">
            <input type="checkbox" name="test" defaultChecked /> Label as a test
          </label>
          <p className="notice">
            This can create a real CRM record, even for a test. Flow shares the contact, reference, route
            and mode shown above. It excludes prices, documents and email text. No booking or email will
            be sent.
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="submit" className="btn primary" disabled={busy}>
              Confirm submission
            </button>
            <button type="button" className="btn" disabled={busy} onClick={() => setOpen(false)}>
              Cancel
            </button>
          </div>
        </form>
      )}
    </section>
  )
}

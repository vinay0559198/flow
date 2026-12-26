import React, { useState, useEffect, useRef } from 'react'
import {
  ArrowUpRight,
  ArrowRight,
  ArrowLeft,
  Box,
  ChevronDown,
  Check,
  Ship,
  Plane,
  Truck,
  TrainFront,
  Mail,
  Menu,
  X,
  ScanLine,
  PackageSearch,
  Loader2,
} from 'lucide-react'
import './portal.css'
const modes = [
  ['Ocean', Ship, 'Container loads and shared space for overseas shipments.'],
  ['Air', Plane, 'Priority transport for urgent and high-value cargo.'],
  ['Road', Truck, 'Flexible pickup and delivery by truck, from door to door.'],
  ['Rail', TrainFront, 'Long-distance inland transport for larger loads.'],
]
const faqs = [
  [
    'How do I request a freight quote?',
    'Choose Get a quote and tell us what you’re shipping, where it starts and where it needs to go. Include a pickup date, weight and package dimensions if you have them. Keep the enquiry number shown after submission.',
  ],
  [
    'Where can I find my shipment reference?',
    'Your shipment reference is on your booking confirmation. Enter it with the email used for the booking. An enquiry number identifies a quote request and cannot be used to track cargo.',
  ],
  [
    'How current is my tracking information?',
    'Tracking shows the last update recorded by the operations team. The arrival date is an estimate. A location appears only when one has been reported.',
  ],
  [
    'Do I need an account?',
    'Anyone can request a quote and track a booking with its reference and email. Sign in to access your team’s operations workspace.',
  ],
]
async function submit(path, fields) {
  const response = await fetch('/api/public/' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(fields),
  })
  const data = await response.json()
  if (!response.ok) throw Error(data.error || 'Please check the details and try again.')
  return data
}
function Logo() {
  return (
    <a
      className="flow-logo"
      href="#welcome"
      aria-label="Flow home"
      onClick={() => window.scrollTo(0, 0)}
    >
      <img alt="" src="/brand.svg" />
      Flow
    </a>
  )
}
export function Login({ login }) {
  const [err, set] = useState(''),
    [busy, lock] = useState(false)
  return (
    <div className="portal sign-page">
      <div className="wrap">
        <Logo />
        <form
          className="signin-box"
          onSubmit={async (e) => {
            e.preventDefault()
            set('')
            lock(true)
            try {
              await login(Object.fromEntries(new FormData(e.currentTarget)))
            } catch (error) {
              set(error.message)
            } finally {
              lock(false)
            }
          }}
        >
          <a href="#welcome" className="back">
            <ArrowLeft size={17} /> Home
          </a>
          <h1>Sign in to Flow</h1>
          <p>
            Use your team account to read enquiries and send quotations. Customers can use the home page
            without signing in.
          </p>
          <label>
            Username
            <input name="login" autoComplete="username" required placeholder="Enter your username" />
          </label>
          <label>
            Password
            <input
              type="password"
              name="password"
              autoComplete="current-password"
              required
              placeholder="Enter your password"
            />
          </label>
          {err && (
            <p className="p-error" role="alert">
              {err}
            </p>
          )}
          <button className="flow-cta" disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in'} <ArrowRight size={18} />
          </button>
          <a className="back" href="#welcome">
            Request a quote or track without signing in
          </a>
        </form>
      </div>
    </div>
  )
}
function Enquiry({ mode, close }) {
  const dialog = useRef(),
    [key] = useState(() => crypto.randomUUID()),
    [sent, result] = useState(null),
    [error, warn] = useState(''),
    [busy, set] = useState(false)
  useEffect(() => {
    dialog.current.showModal()
    const old = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = old
    }
  }, [])
  async function send(e) {
    e.preventDefault()
    set(true)
    warn('')
    try {
      result(await submit('enquiry', { key, ...Object.fromEntries(new FormData(e.currentTarget)) }))
    } catch (err) {
      warn(err.message)
    } finally {
      set(false)
    }
  }
  return (
    <dialog ref={dialog} aria-labelledby="quote-title" className="enquiry-box" onCancel={close}>
      <button className="p-close" type="button" onClick={close} aria-label="Close">
        <X size={21} />
      </button>
      {sent ? (
        <div className="p-success" role="status">
          <span className="p-icon">
            <Check />
          </span>
          <h2 id="quote-title">Request received</h2>
          <p>
            Our team will review your request. Save this enquiry number. You will get a separate tracking
            reference if you book.
          </p>
          <strong>{sent.reference || 'Already received'}</strong>
          <button onClick={close} className="flow-cta">
            Done <Check size={18} />
          </button>
        </div>
      ) : (
        <form onSubmit={send}>
          <h2 id="quote-title">Get a freight quote</h2>
          <p>Fill in these six fields to ask for a price. You can add more details below.</p>
          <div className="form-grid">
            <label>
              Your name
              <input
                name="contact"
                autoComplete="name"
                maxLength={120}
                placeholder="Your name"
                required
              />
            </label>
            <label>
              Email address
              <input
                type="email"
                name="email"
                autoComplete="email"
                placeholder="you@company.com"
                required
              />
            </label>
            <label>
              From
              <input name="origin" required maxLength={120} placeholder="City or port of pickup" />
            </label>
            <label>
              To
              <input
                name="destination"
                required
                maxLength={120}
                placeholder="City or port of delivery"
              />
            </label>
            <label>
              How should it travel?
              <select name="mode" required defaultValue={mode}>
                <option value="" disabled>
                  Select a service
                </option>
                {modes.map(([name]) => (
                  <option key={name} value={name}>
                    {name} freight
                  </option>
                ))}
              </select>
            </label>
            <label>
              What are you shipping?
              <input name="cargo" required maxLength={120} placeholder="Goods and package count" />
            </label>
          </div>
          <details className="optional-fields">
            <summary>Add weight, size, pickup date or other details (optional)</summary>
            <div className="form-grid">
              {' '}
              <label>
                Pickup date
                <input type="date" name="pickup" min={new Date().toISOString().slice(0, 10)} />
              </label>
              <label>
                Company
                <input
                  name="company"
                  autoComplete="organization"
                  maxLength={120}
                  placeholder="Company name"
                />
              </label>
              <label>
                Phone
                <input
                  type="tel"
                  name="phone"
                  autoComplete="tel"
                  maxLength={40}
                  placeholder="Include country code"
                />
              </label>
              <label>
                Total weight
                <input name="weight" maxLength={90} placeholder="e.g. 500 kg" />
              </label>
              <label>
                Dimensions
                <input name="dimensions" maxLength={120} placeholder="L × W × H with units" />
              </label>
              <label>
                Shipping documents
                <input name="documents" maxLength={175} placeholder="Invoice, packing list, pending…" />
              </label>
            </div>
            <label>
              Additional details
              <textarea
                name="notes"
                rows="2"
                placeholder="Handling needs or timing constraints"
                maxLength={2500}
              />
            </label>
          </details>
          {error && (
            <p className="p-error" role="alert">
              {error}
            </p>
          )}
          <button className="flow-cta" disabled={busy}>
            {busy ? 'Submitting…' : 'Request a quote'} <ArrowRight size={18} />
          </button>
        </form>
      )}
    </dialog>
  )
}
const day = (v) =>
  v
    ? new Date(v).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
    : 'Pending'
function Tracking() {
  const [error, warn] = useState(''),
    [shipment, show] = useState(),
    [busy, set] = useState(false)
  async function search(e) {
    e.preventDefault()
    warn('')
    show()
    set(true)
    try {
      show(await submit('track', Object.fromEntries(new FormData(e.currentTarget))))
    } catch (err) {
      warn(err.message)
    } finally {
      set(false)
    }
  }
  return (
    <div className="wrap tracker" id="tracking">
      <form
        onSubmit={search}
        onChange={() => {
          warn('')
          show()
        }}
      >
        <h2>
          <span className="p-icon">
            <PackageSearch size={26} />
          </span>
          Track shipment
        </h2>
        <label>
          <Box size={19} />
          <input
            aria-label="Shipment reference"
            placeholder="Booking reference"
            name="reference"
            id="ref"
            maxLength={60}
            required
          />
        </label>
        <label>
          <Mail size={19} />
          <input
            aria-label="Booking email address"
            placeholder="Booking email address"
            name="email"
            type="email"
            required
          />
        </label>
        <button className="flow-cta" disabled={busy}>
          {busy ? (
            <Loader2 className="spin" />
          ) : (
            <>
              Track <ArrowRight size={18} />
            </>
          )}
        </button>
      </form>
      {error && (
        <p className="p-error" role="alert">
          {error}
        </p>
      )}
      {shipment && (
        <div className="track-result" role="status">
          <div>
            <small>
              {shipment.reference} · {shipment.mode}
            </small>
            <strong>
              {shipment.origin} → {shipment.destination}
            </strong>
          </div>
          <div>
            <small>Updated {day(shipment.updated_at)}</small>
            <strong>{shipment.status}</strong>
          </div>
          <div>
            <small>
              Last reported location {shipment.location_at && '· ' + day(shipment.location_at)}
            </small>
            <strong>{shipment.last_location || 'Awaiting location update'}</strong>
          </div>
          <div>
            <small>Estimated arrival</small>
            <strong>{shipment.status === 'Delivered' ? 'Delivered' : day(shipment.eta)}</strong>
          </div>
        </div>
      )}
    </div>
  )
}
export default function Portal() {
  const [quote, open] = useState(null),
    [menu, toggle] = useState(false)
  function scroll(id) {
    toggle(false)
    document
      .getElementById(id)
      ?.scrollIntoView({ behavior: 'smooth', block: id === 'tracking' ? 'center' : 'start' })
    if (id === 'tracking') document.getElementById('ref').focus({ preventScroll: true })
  }
  return (
    <div className="portal">
      <section className="mast" id="start">
        <div className="flow-head wrap">
          <Logo />
          <div className={'flow-links ' + (menu ? 'expanded' : '')} role="navigation">
            {[
              ['Home', 'start'],
              ['Services', 'services'],
              ['Tracking', 'tracking'],
              ['FAQ', 'questions'],
            ].map(([name, id]) => (
              <button key={id} onClick={() => scroll(id)}>
                {name}
              </button>
            ))}
          </div>
          <a href="#home" className="p-sign">
            Sign in <ArrowUpRight size={18} />
          </a>
          <button
            aria-expanded={menu}
            aria-label="Menu"
            className="p-menu"
            onClick={() => toggle(!menu)}
          >
            {menu ? <X /> : <Menu />}
          </button>
        </div>
        <div className="wrap mast-content">
          <div className="p-kicker">Global freight forwarding</div>
          <h1>
            Ship and track
            <br />
            your freight<span>.</span>
          </h1>
          <p>
            Need a price? Get a quote. Already booked? Track your shipment with your reference and email.
          </p>
          <div className="p-actions">
            <button className="flow-cta" onClick={() => open('')}>
              Get a quote <ArrowUpRight size={20} />
            </button>
            <button className="p-secondary" onClick={() => scroll('tracking')}>
              <ScanLine size={20} />
              Track shipment
            </button>
          </div>
        </div>
      </section>
      <Tracking />
      <section id="services" className="wrap mode-section">
        <div className="p-kicker">Our services</div>
        <h2>Ways to ship</h2>
        <div className="service-grid">
          {modes.map(([name, Icon, desc]) => (
            <button
              key={name}
              onClick={() => open(name)}
              aria-label={'Get a quote for ' + name.toLowerCase() + ' freight'}
            >
              <span>
                <Icon size={33} />
                <ArrowUpRight size={21} />
              </span>
              <strong>{name} freight</strong>
              <p>{desc}</p>
            </button>
          ))}
        </div>
      </section>
      <section className="wrap p-faq" id="questions">
        <div>
          <div className="p-kicker">FAQ</div>
          <h2>Common questions</h2>
        </div>
        <div>
          {faqs.map(([q, a]) => (
            <details key={q}>
              <summary>
                {q}
                <ChevronDown size={18} />
              </summary>
              <p>{a}</p>
            </details>
          ))}
        </div>
      </section>
      <div className="p-foot">
        <div className="wrap">
          <Logo />
          <button onClick={() => open('')}>
            Get a quote <ArrowUpRight size={17} />
          </button>
          <a href="#home">Sign in</a>
        </div>
      </div>
      {quote !== null && <Enquiry mode={quote} close={() => open(null)} />}
    </div>
  )
}
